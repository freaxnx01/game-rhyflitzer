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
import shutil
import subprocess
import sys
import time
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


def film_filter(n: int, durations: list[float], fade: float, dip: float, size: tuple[int, int] = FILM_SIZE_DEFAULT, fps: int = 60) -> str:
    """ffmpeg filter_complex: n inputs (one per scene part), each faded in/out, concatenated with a dip-long black
    gap between consecutive parts (A5). n=1 fades the one part and concatenates nothing."""
    w, h = size
    faded = [f"[{i}:v]fade=t=in:st=0:d={fade},fade=t=out:st={durations[i] - fade}:d={fade}[v{i}]" for i in range(n)]
    gaps = [f"color=c=black:s={w}x{h}:r={fps}:d={dip}[gap{i}]" for i in range(n - 1)]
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


def select_scenes(scenes: list[dict], only: list[str] | None) -> list[dict]:
    """The scenes to render, in tour order (scene_videos.select_scenes' own rule: --only never reorders them).
    ValueError names every unknown id, with the full known list."""
    if not only:
        return list(scenes)
    known = {s["id"] for s in scenes}
    unknown = [wanted for wanted in only if wanted not in known]
    if unknown:
        raise ValueError(f"unknown scene id(s): {', '.join(unknown)}; known: {', '.join(sorted(known))}")
    wanted = set(only)
    return [s for s in scenes if s["id"] in wanted]


MAX_PLACE_TICKS = 300   # attractStep places a scene within one dip; 300 ticks at even 10 fps is 30 s of game time


def boot_page(page, base_url: str) -> None:
    """Open the game, wait for the tour and the loading stills to be out of the way, then hide the menu (CSS only --
    never the `hidden` attribute, attractWanted would stop the tour, A4) and freeze the real-time loop."""
    import shots
    page.goto(f"{base_url}/index.html")
    page.wait_for_function(shots.READY, timeout=shots.T)
    page.wait_for_function("() => window.__mm.attract().on", timeout=120000)
    page.wait_for_function("() => !['holding', 'fading'].includes(window.__mm.stills().state)", timeout=120000)
    page.add_style_tag(content="#overlay{visibility:hidden}")
    page.evaluate("() => window.__mm.stepped(true)")


def goto_scene(page, scene_id: str, fps: int) -> str:
    """Jumps the tour to scene_id and ticks until it is placed and playing. 'play' | 'failed' | 'skipped' | 'timeout'."""
    page.evaluate("(id) => window.__mm.attractGo(id)", scene_id)
    for _ in range(MAX_PLACE_TICKS):
        state = page.evaluate("(dt) => { window.__mm.tick(dt); return window.__mm.attract(); }", 1 / fps)
        if scene_id in state["failed"]:
            return "failed"
        if scene_id in state["skipped"]:
            return "skipped"
        if state["scene"] == scene_id and state["phase"] == "play":
            return "play"
    return "timeout"


def discard_ticks(page, seconds: float, fps: int) -> None:
    for _ in range(round(seconds * fps)):
        page.evaluate("(dt) => window.__mm.tick(dt)", 1 / fps)


def capture_scene(page, fps: int, ffmpeg, scene_id: str) -> int:
    """Ticks and grabs while the scene plays or fades out; stops at the first dip without capturing it. Progress
    every 30 frames, as campath_video.capture does."""
    frames, started = 0, time.monotonic()
    while True:
        result = page.evaluate("(dt) => ({ img: window.__mm.tick(dt, { grab: 'png' }), state: window.__mm.attract() })", 1 / fps)
        if result["state"]["phase"] not in ("play", "out"):
            return frames
        ffmpeg.stdin.write(campath_video.png_bytes(result["img"]))
        frames += 1
        if frames % 30 == 0:
            rate = frames / (time.monotonic() - started)
            print(f"  {scene_id}: frame {frames}, {rate:.2f} frames/s", flush=True)


def render_scene(page, scene: dict, fps: int, warmup: float, out: Path, crf: int, preset: str) -> int:
    """One scene's clip, warming up a non-modern layer first (A11) so its first captured frame shows no pop-in.
    Returns the frame count; raises RuntimeError naming the scene on a skipped/failed/stuck placement or a dead ffmpeg."""
    if scene["layer"] != "modern":
        status = goto_scene(page, scene["id"], fps)
        if status != "play":
            raise RuntimeError(f"{scene['id']}: the warm-up pass did not reach play ({status})")
        discard_ticks(page, warmup, fps)
    status = goto_scene(page, scene["id"], fps)
    if status != "play":
        raise RuntimeError(f"{scene['id']}: did not reach play ({status})")
    ffmpeg = subprocess.Popen(campath_video.ffmpeg_cmd(str(out), fps, crf, preset), stdin=subprocess.PIPE)
    try:
        frames = capture_scene(page, fps, ffmpeg, scene["id"])
        ffmpeg.stdin.close()
    except BrokenPipeError:
        raise RuntimeError(f"{scene['id']}: ffmpeg closed the pipe early (exit {ffmpeg.wait()}); no clip was written")
    except Exception as err:
        ffmpeg.kill()
        ffmpeg.wait()
        raise RuntimeError(f"{scene['id']}: capture failed ({err}); ffmpeg was stopped, no clip was written") from err
    if ffmpeg.wait() != 0:
        raise RuntimeError(f"{scene['id']}: ffmpeg failed with exit code {ffmpeg.returncode}; no clip was written")
    print(f"{scene['id']}: {frames} frames -> {out.name}", flush=True)
    return frames


def assemble_film(parts: list[Path], durations: list[float], out: Path, size: tuple[int, int], crf: int, fps: int) -> int:
    cmd = ["ffmpeg", "-y"]
    for part in parts:
        cmd += ["-i", str(part)]
    cmd += ["-filter_complex", film_filter(len(parts), durations, FADE, DIP, size, fps), "-map", "[outv]",
            "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", str(crf), "-preset", "slow", "-movflags", "+faststart", str(out)]
    result = subprocess.run(cmd)
    if result.returncode != 0:
        return campath_video.fail(f"ffmpeg failed assembling the film (exit {result.returncode}); {out} was not written")
    print(f"{out} done, {len(parts)} scenes", flush=True)
    return 0


def render_film(page, scenes: list[dict], args, out_dir: Path) -> int:
    """Each scene captured at crf 12/veryfast into out_dir/parts/, then concatenated once at the final crf/slow (A14)."""
    page.set_viewport_size({"width": args.film_size[0], "height": args.film_size[1]})
    discard_ticks(page, 2 / args.fps, args.fps)   # A13: let the resized canvas settle before the first real frame
    page.evaluate("() => window.__mm.attractCapture({ fov: 62 })")   # the camera's own framing, just the menu band cleared (A8)
    parts_dir = out_dir / "parts"
    parts_dir.mkdir(parents=True, exist_ok=True)
    parts: list[Path] = []
    durations: list[float] = []
    for scene in scenes:
        part = parts_dir / f"{scene['id']}.mp4"
        frames = render_scene(page, scene, args.fps, args.warmup, part, crf=12, preset="veryfast")
        parts.append(part)
        durations.append(frames / args.fps)
    film_name, _ = out_names(scenes[0]["id"], datetime.date.today())
    code = assemble_film(parts, durations, out_dir / film_name, args.film_size, args.crf, args.fps)
    if code == 0 and not args.keep_parts:
        shutil.rmtree(parts_dir, ignore_errors=True)
    return code


def render_reels(page, scenes: list[dict], framing: dict[str, dict], args, out_dir: Path) -> int:
    page.set_viewport_size({"width": args.reel_size[0], "height": args.reel_size[1]})
    discard_ticks(page, 2 / args.fps, args.fps)   # A13: let the resized canvas settle
    day = datetime.date.today()
    for scene in scenes:
        page.evaluate("(opts) => window.__mm.attractCapture(opts)", framing[scene["id"]])
        _, reel_name = out_names(scene["id"], day)
        render_scene(page, scene, args.fps, args.warmup, out_dir / reel_name, crf=args.crf, preset="slow")
    return 0


def run(args) -> int:
    import os
    import gpu_browser
    import hermetic_api
    import shots
    from playwright.sync_api import sync_playwright

    endpoint, warning = gpu_browser.resolve_endpoint(os.environ)
    if warning:
        print(warning, file=sys.stderr)
    httpd, base_url = shots.serve(endpoint)
    try:
        with sync_playwright() as p:
            browser = p.chromium.connect_over_cdp(endpoint) if endpoint else p.chromium.launch(args=shots.ARGS)
            try:
                width, height = args.film_size
                context = browser.new_context(viewport={"width": width, "height": height}, device_scale_factor=1, locale="en-US")
                hermetic_api.route_gallery(context)
                page = context.new_page()
                errors: list[str] = []
                page.on("pageerror", lambda e: errors.append(str(e)))
                boot_page(page, base_url)
                all_scenes = page.evaluate("() => window.__mm.attractOrder()")
                try:
                    scenes = select_scenes(all_scenes, args.only)
                except ValueError as e:
                    return campath_video.fail(str(e))
                out_dir = args.out_dir.expanduser()
                out_dir.mkdir(parents=True, exist_ok=True)
                framing, missing = load_reel_manifest(args.reels_manifest, [s["id"] for s in all_scenes])
                for scene_id in missing:
                    print(f"warning: {scene_id} has no entry in {args.reels_manifest}; using the default framing", file=sys.stderr)
                try:
                    if args.format in ("film", "both"):
                        code = render_film(page, scenes, args, out_dir)
                        if code != 0:
                            return code
                    if args.format in ("reels", "both"):
                        code = render_reels(page, scenes, framing, args, out_dir)
                        if code != 0:
                            return code
                except RuntimeError as e:
                    return campath_video.fail(str(e))
                finally:
                    try:
                        page.evaluate("() => { window.__mm.attractCapture(null); window.__mm.stepped(false); }")
                    except Exception:
                        pass
                if errors:
                    return campath_video.fail(f"page error during the capture: {errors[0]}")
                return 0
            finally:
                browser.close()
    finally:
        httpd.shutdown()


def main(argv=None) -> int:
    args = parse_args(argv)
    if inside_repo(args.out_dir):
        return campath_video.fail(f"--out-dir must lie outside the repo, {args.out_dir.expanduser().resolve()} does "
                                  "not: the rendered videos are raw material and are never committed")
    if shutil.which("ffmpeg") is None:
        return campath_video.fail("ffmpeg is not on the PATH (needed to encode H.264). Install it first, e.g. apt install ffmpeg.")
    return run(args)


if __name__ == "__main__":
    sys.exit(main())
