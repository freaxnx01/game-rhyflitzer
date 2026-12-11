#!/usr/bin/env python3
"""#536: renders the YouTube marketing scenes (marketing/youtube/scenes.json) one after another.

    python scripts/scene_videos.py                                  # all four scenes, 1920x1080 at 60 fps
    python scripts/scene_videos.py --only hideout                   # one scene (repeatable)
    python scripts/scene_videos.py --size 640x360 --fps 10          # a quick preview, not for upload
    python scripts/scene_videos.py --out-dir /mnt/video/rhyflitzer  # somewhere else outside the repo

Each scene is a #900 camera path rendered by scripts/campath_video.py (#875): silent, no HUD, smooth
60 fps even on the slow GPU browser. The videos go to ~/Videos/rhyflitzer by default and never into the
repo (the raw material is not committed, #536). Music and the upload are maintainer steps -- see
marketing/youtube/README.md. PW_CDP_ENDPOINT picks the GPU browser; ffmpeg must be on the PATH.
"""
from __future__ import annotations

import argparse
import datetime
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))   # campath_video.py: the renderer of one path

import campath_video  # noqa: E402

MANIFEST = ROOT / "marketing" / "youtube" / "scenes.json"
DEFAULT_OUT_DIR = Path.home() / "Videos" / "rhyflitzer"


def load_manifest(path: Path) -> list[dict]:
    """The manifest's scenes, each scene's `path` resolved against the manifest's own directory."""
    manifest = json.loads(path.read_text(encoding="utf-8"))
    return [{**scene, "path": (path.parent / scene["path"]).resolve()} for scene in manifest["scenes"]]


def select_scenes(scenes: list[dict], only: list[str] | None) -> list[dict]:
    """The scenes to render, in manifest order. ValueError names every unknown id."""
    if not only:
        return list(scenes)
    unknown = [wanted for wanted in only if wanted not in {scene["id"] for scene in scenes}]
    if unknown:
        raise ValueError(f"unknown scene id(s): {', '.join(unknown)}")
    return [scene for scene in scenes if scene["id"] in set(only)]


def inside_repo(path: Path, root: Path = ROOT) -> bool:
    """True when the resolved path lies in the repo -- where no rendered video may land."""
    resolved = path.expanduser().resolve()
    return resolved == root.resolve() or root.resolve() in resolved.parents


def out_name(scene_id: str, day: datetime.date) -> str:
    return f"rhyflitzer-{scene_id}-{day:%Y%m%d}.mp4"


def render_args(scene: dict, out: Path, args) -> list[str]:
    """The argv for campath_video.main: the scene's path, its output file and the capture options."""
    argv = ["--path", str(scene["path"]), "--out", str(out), "--fps", str(args.fps), "--crf", str(args.crf),
            "--size", f"{args.size[0]}x{args.size[1]}"]
    if args.no_terrain:
        argv.append("--no-terrain")
    return argv


def render_all(scenes: list[dict], out_dir: Path, args, render=campath_video.main) -> int:
    """Render the scenes in order; the first failure stops the batch and returns its exit code."""
    day = datetime.date.today()
    for number, scene in enumerate(scenes, start=1):
        out = out_dir / out_name(scene["id"], day)
        print(f"[{number}/{len(scenes)}] scene {scene['id']} -> {out}", flush=True)
        code = render(render_args(scene, out, args))
        if code != 0:
            print(f"scene {scene['id']} failed with exit code {code}; the remaining scenes were not rendered",
                  file=sys.stderr)
            return code
    return 0


def parse_args(argv):
    ap = argparse.ArgumentParser(description="Render the #536 YouTube scenes through scripts/campath_video.py.")
    ap.add_argument("--manifest", type=Path, default=MANIFEST, help=f"the scene manifest (default {MANIFEST})")
    ap.add_argument("--out-dir", type=Path, default=DEFAULT_OUT_DIR,
                    help=f"where the videos go, outside the repo (default {DEFAULT_OUT_DIR})")
    ap.add_argument("--only", action="append", default=None, metavar="ID", help="render just this scene (repeatable)")
    ap.add_argument("--fps", type=int, default=60, help="frames per second of the video (default 60)")
    ap.add_argument("--crf", type=int, default=18, help="ffmpeg CRF quality, lower is better (default 18)")
    ap.add_argument("--size", type=campath_video.parse_size, default=(1920, 1080),
                    help="canvas size WxH (default 1920x1080; smaller is faster)")
    ap.add_argument("--no-terrain", action="store_true", help="block the measured terrain (faster, flatter)")
    return ap.parse_args(argv)


def main(argv=None) -> int:
    args = parse_args(argv)
    if inside_repo(args.out_dir):
        return campath_video.fail(f"--out-dir must lie outside the repo, {args.out_dir.expanduser().resolve()} does "
                                  "not: the rendered videos are raw material and are never committed (#536)")
    try:
        scenes = load_manifest(args.manifest)
    except (OSError, KeyError, TypeError, json.JSONDecodeError) as e:
        return campath_video.fail(f"cannot read the scenes of {args.manifest}: {e}")
    try:
        scenes = select_scenes(scenes, args.only)
    except ValueError as e:
        return campath_video.fail(f"{e}; the manifest has {', '.join(s['id'] for s in scenes)}")
    out_dir = args.out_dir.expanduser()
    out_dir.mkdir(parents=True, exist_ok=True)
    return render_all(scenes, out_dir, args)


if __name__ == "__main__":
    sys.exit(main())
