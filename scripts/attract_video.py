#!/usr/bin/env python3
"""#2460: the Intro (attract tour) scenes rendered as one YouTube film (1920x1080) and one vertical Reel per scene
(1080x1920, rendered natively, not cropped from the film).

    python scripts/attract_video.py                                   # film + every reel, 1920x1080 / 1080x1920, 60 fps
    python scripts/attract_video.py --format film                     # just the film
    python scripts/attract_video.py --format reels --only train       # one reel (repeatable)
    python scripts/attract_video.py --film-size 640x360 --reel-size 360x640 --fps 10   # a quick preview

Reuses scripts/campath_video.py (#875, stepped capture, ffmpeg) and scripts/scene_videos.py (#536, the out-dir
rule): no second recording system. The scene list and order come from the running game (__mm.attractOrder()), so a
scene appended to ATTRACT_SCENES is rendered without a script change. PW_CDP_ENDPOINT picks the GPU browser; ffmpeg
must be on the PATH. Output goes outside the repo (see scene_videos.inside_repo) -- the rendered videos are raw
material and are never committed.
"""
from __future__ import annotations

import argparse
import datetime
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))   # campath_video.py, scene_videos.py
sys.path.insert(0, str(ROOT / "tests"))     # gpu_browser.py, hermetic_api.py

import campath_video  # noqa: E402
import scene_videos  # noqa: E402

inside_repo = scene_videos.inside_repo
DEFAULT_OUT_DIR = scene_videos.DEFAULT_OUT_DIR / "attract"
REELS_MANIFEST = ROOT / "marketing" / "youtube" / "attract-reels.json"
FORMATS = ("film", "reels", "both")
FILM_SIZE_DEFAULT = (1920, 1080)
REEL_SIZE_DEFAULT = (1080, 1920)


def _attract_timing(name: str) -> float:
    """A value out of attract.js's ATTRACT_TIMING, so the film's fade/dip never drifts from the tour's own."""
    text = (ROOT / "attract.js").read_text(encoding="utf-8")
    match = re.search(rf"{name}:\s*([\d.]+)", text)
    if not match:
        raise ValueError(f"{name} not found in attract.js's ATTRACT_TIMING")
    return float(match[1])


FADE = _attract_timing("fadeOut")   # 0.6 s fade to/from black at each scene's edge
DIP = _attract_timing("minDip")     # 0.5 s of black between scenes


def out_names(scene_id: str, day: datetime.date) -> tuple[str, str]:
    """(film name, this scene's reel name), both stamped by day (A15)."""
    return f"rhyflitzer-intro-film-{day:%Y%m%d}.mp4", f"rhyflitzer-intro-{scene_id}-reel-{day:%Y%m%d}.mp4"


def film_filter(n: int, durations: list[float], fade: float, dip: float, size: tuple[int, int] = FILM_SIZE_DEFAULT) -> str:
    """ffmpeg filter_complex: n inputs (one per scene part), each faded in/out, concatenated with a dip-long black
    gap between consecutive parts (A5). n=1 fades the one part and concatenates nothing."""
    w, h = size
    faded = [f"[{i}:v]fade=t=in:st=0:d={fade},fade=t=out:st={durations[i] - fade}:d={fade}[v{i}]" for i in range(n)]
    gaps = [f"color=c=black:s={w}x{h}:d={dip}[gap{i}]" for i in range(n - 1)]
    labels = []
    for i in range(n):
        labels.append(f"[v{i}]")
        if i < n - 1:
            labels.append(f"[gap{i}]")
    concat = f"{''.join(labels)}concat=n={len(labels)}:v=1:a=0[outv]"
    return ";".join([*faded, *gaps, concat])


def load_reel_manifest(path: Path, scene_ids: list[str]) -> tuple[dict[str, dict], list[str]]:
    """(per-scene fov/shiftX, falling back to the manifest's default; the scene ids with no entry of their own)."""
    manifest = json.loads(path.read_text(encoding="utf-8"))
    default, scenes = manifest["default"], manifest.get("scenes", {})
    framing = {sid: {**default, **scenes.get(sid, {})} for sid in scene_ids}
    missing = [sid for sid in scene_ids if sid not in scenes]
    return framing, missing


def parse_size(text: str) -> tuple[int, int]:
    return campath_video.parse_size(text)


def parse_args(argv):
    ap = argparse.ArgumentParser(description="Render the Intro attract-tour scenes as a film and per-scene reels (#2460).")
    ap.add_argument("--out-dir", type=Path, default=DEFAULT_OUT_DIR,
                    help=f"where the videos go, outside the repo (default {DEFAULT_OUT_DIR})")
    ap.add_argument("--only", action="append", default=None, metavar="ID", help="render just this scene (repeatable)")
    ap.add_argument("--format", choices=FORMATS, default="both", help="film, reels, or both (default both)")
    ap.add_argument("--fps", type=int, default=60, help="frames per second (default 60)")
    ap.add_argument("--crf", type=int, default=18, help="ffmpeg CRF of the final encode, lower is better (default 18)")
    ap.add_argument("--film-size", type=parse_size, default=FILM_SIZE_DEFAULT, dest="film_size", help="film canvas WxH (default 1920x1080)")
    ap.add_argument("--reel-size", type=parse_size, default=REEL_SIZE_DEFAULT, dest="reel_size", help="reel canvas WxH (default 1080x1920)")
    ap.add_argument("--warmup", type=float, default=2.0, help="seconds a non-modern-layer scene is played and discarded before capture (default 2)")
    ap.add_argument("--reels-manifest", type=Path, default=REELS_MANIFEST, dest="reels_manifest", help=f"per-scene reel framing (default {REELS_MANIFEST})")
    ap.add_argument("--keep-parts", action="store_true", help="keep the per-scene intermediate film clips after the film is assembled")
    args = ap.parse_args(argv)
    if args.fps < campath_video.MIN_FPS:
        ap.error(f"--fps must be at least {campath_video.MIN_FPS}: one tick may not jump the game more than 0.1 s")
    if not (0 <= args.crf <= 51):
        ap.error("--crf must be within ffmpeg's 0-51")
    return args


def main(argv=None) -> int:
    args = parse_args(argv)
    if inside_repo(args.out_dir):
        return campath_video.fail(f"--out-dir must lie outside the repo, {args.out_dir.expanduser().resolve()} does "
                                  "not: the rendered videos are raw material and are never committed")
    import shutil
    if shutil.which("ffmpeg") is None:
        return campath_video.fail("ffmpeg is not on the PATH (needed to encode H.264). Install it first, e.g. apt install ffmpeg.")
    return run(args)


if __name__ == "__main__":
    sys.exit(main())
