#!/usr/bin/env python3
"""#536: render the YouTube scene videos (marketing/youtube/scenes.json) frame by frame, one after another.

    python scripts/scene_videos.py                              # every scene
    python scripts/scene_videos.py --only hideout               # one scene (repeatable)
    python scripts/scene_videos.py --size 640x360 --fps 10       # a quick preview render
    python scripts/scene_videos.py --out-dir ~/Videos/rhyflitzer

Each scene is rendered by scripts/campath_video.py (#875) into <out-dir>/rhyflitzer-<id>-<YYYYMMDD>.mp4,
so the raw videos land outside the repo (the issue says they are not committed). The batch stops at the
first failed scene and returns its exit code. PW_CDP_ENDPOINT (tests/gpu_browser.py) selects the GPU
browser; without it a local SwiftShader Chromium is used. ffmpeg must be on the PATH.
"""
from __future__ import annotations

import argparse
import datetime
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))   # campath_video.py: the renderer of a single path
sys.path.insert(0, str(ROOT / "tests"))     # gpu_browser.py, hermetic_api.py (via campath_video)

import campath_video  # noqa: E402

MANIFEST = ROOT / "marketing/youtube/scenes.json"
DEFAULT_OUT = Path("~/Videos/rhyflitzer").expanduser()


def fail(message: str, code: int = 2) -> int:
    print(message, file=sys.stderr)
    return code


def load_manifest(path: Path) -> list[dict]:
    """The manifest's scenes; each scene's `path` resolved against the manifest's directory."""
    raw = json.loads(Path(path).read_text(encoding="utf-8"))
    manifest_dir = Path(path).resolve().parent
    scenes = []
    for scene in raw["scenes"]:
        scene = dict(scene)
        scene["path"] = (manifest_dir / scene["path"]).resolve()
        scenes.append(scene)
    return scenes


def select_scenes(scenes: list[dict], only: list[str] | None) -> list[dict]:
    """The scenes with the `only` ids, in manifest order. ValueError naming every unknown id."""
    if not only:
        return list(scenes)
    known = {s["id"] for s in scenes}
    unknown = [i for i in only if i not in known]
    if unknown:
        raise ValueError(f"unknown scene id(s): {', '.join(unknown)}. Known: {', '.join(sorted(known))}")
    return [s for s in scenes if s["id"] in only]


def inside_repo(path: Path, root: Path = ROOT) -> bool:
    """True when path (resolved) lies inside the repo -- rendered videos never land there."""
    try:
        Path(path).resolve().relative_to(root.resolve())
    except ValueError:
        return False
    return True


def out_name(scene_id: str, day: datetime.date) -> str:
    """rhyflitzer-<id>-<YYYYMMDD>.mp4, stamped like the game's own export names."""
    return f"rhyflitzer-{scene_id}-{day:%Y%m%d}.mp4"


def render_args(scene: dict, out: Path, args) -> list[str]:
    """The argv campath_video.main renders this scene with."""
    width, height = args.size
    argv = ["--path", str(scene["path"]), "--out", str(out),
            "--fps", str(args.fps), "--crf", str(args.crf), "--size", f"{width}x{height}"]
    if args.no_terrain:
        argv.append("--no-terrain")
    return argv


def render_all(scenes: list[dict], out_dir: Path, args, render=campath_video.main) -> int:
    """Render every scene in order; stop at the first failure and return its exit code."""
    day = datetime.date.today()
    for scene in scenes:
        out = Path(out_dir) / out_name(scene["id"], day)
        print(f"{scene['id']}: rendering {scene['path'].name} -> {out}", flush=True)
        code = render(render_args(scene, out, args))
        if code:
            print(f"{scene['id']}: failed with exit code {code}; the remaining scenes were not rendered", file=sys.stderr, flush=True)
            return code
    return 0


def parse_args(argv):
    ap = argparse.ArgumentParser(description="Batch-render the YouTube scene videos (#536) through campath_video.py (#875).")
    ap.add_argument("--manifest", type=Path, default=MANIFEST, help=f"the scene manifest (default {MANIFEST})")
    ap.add_argument("--out-dir", type=Path, default=DEFAULT_OUT, help=f"output directory (default {DEFAULT_OUT}; outside the repo)")
    ap.add_argument("--only", action="append", metavar="ID", help="render only these scene ids (repeatable)")
    ap.add_argument("--fps", type=int, default=60, help="frames per second of the videos (default 60)")
    ap.add_argument("--crf", type=int, default=18, help="ffmpeg CRF quality, lower is better (default 18)")
    ap.add_argument("--size", type=campath_video.parse_size, default=(1920, 1080), help="canvas size WxH (default 1920x1080; smaller is faster)")
    ap.add_argument("--no-terrain", action="store_true", help="block the measured terrain (like shots.py)")
    return ap.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv if argv is not None else sys.argv[1:])
    args.out_dir = args.out_dir.expanduser()
    if inside_repo(args.out_dir):
        return fail(f"--out-dir {args.out_dir} is inside the repo; the rendered videos go outside the repo"
                    f" (the default is {DEFAULT_OUT})")
    try:
        selected = select_scenes(load_manifest(args.manifest), args.only)
    except (OSError, ValueError, KeyError) as e:
        return fail(f"cannot select the scenes: {e}")
    if not selected:
        return fail("no scenes to render")
    args.out_dir.mkdir(parents=True, exist_ok=True)
    return render_all(selected, args.out_dir, args)


if __name__ == "__main__":
    sys.exit(main())
