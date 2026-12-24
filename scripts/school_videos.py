#!/usr/bin/env python3
"""#2554: the six fallback videos of the class visit at Schule Sisseln, rendered on the GPU browser.

    python scripts/school_videos.py                     # all six, 1920x1080 at 30 fps, into ~/Videos/rhyflitzer/schule
    python scripts/school_videos.py --only 4-infotafel    # one video (repeatable)
    python scripts/school_videos.py --preview            # a quick 10 fps pass into <out-dir>/vorschau

Each video is one part of the lesson (marketing/school/videos.json, the shot list): German (de-CH), silent,
H.264 yuv420p, 20-60 s, playable offline from the notebook or a USB stick. The game runs in stepped mode
(__mm.tick), so the videos are smooth even on the slow GPU browser. Every finished file is checked with
ffprobe; a file that fails the check, or a render that dies, never carries the final name. One page at a
time (#2458): every video opens and closes its own context. PW_CDP_ENDPOINT picks the GPU browser; without
it the script exits (#2381). ffmpeg and ffprobe must be on the PATH. The videos never land in the repo.
"""
from __future__ import annotations

import argparse
import json
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))   # campath_video.py, scene_videos.py
sys.path.insert(0, str(ROOT / "tests"))     # gpu_browser.py, hermetic_api.py

import campath_video  # noqa: E402
import scene_videos  # noqa: E402

SHOT_LIST = ROOT / "marketing" / "school" / "videos.json"
DEFAULT_OUT_DIR = scene_videos.DEFAULT_OUT_DIR / "schule"
WIDTH, HEIGHT = 1920, 1080
PREVIEW_FPS = 10
PREVIEW_DIR = "vorschau"
QUERY = "season=green&advent=0&gfx=full&region=hochrhein"   # A6: the picture never depends on the render date
FOV = 62                    # the game's own camera framing, the map overlay must use the same
MAP_GROUND_Y = 20           # the OSM features are drawn flat at this height

# the timed events of the shot list, as page JavaScript: one expression per action kind, its argument after it
JS_WIRE = "(on) => window.__mm.setWire(on)"
JS_OPEN_COMPUTER = "() => window.__mm.infoComputerOpen()"
JS_CLICK = "(sel) => document.querySelector(sel).click()"
JS_TYPE = "(a) => { document.querySelector(a[0]).value = a[1]; }"
JS_FADE_MAP = "(o) => { const el = document.querySelector('#schoolmap'); if (el) el.style.opacity = o; }"
FADE_STEP_S = 0.05          # one opacity step per this much video time, never a CSS transition (real time)


def load_videos(path: Path) -> list[dict]:
    """The shot list, each video's `path` resolved against the manifest's own directory."""
    manifest = json.loads(Path(path).read_text(encoding="utf-8"))
    return [{**video, **({"path": (Path(path).parent / video["path"]).resolve()} if video.get("path") else {})}
            for video in manifest["videos"]]


def expand_events(events: list[dict]) -> list[tuple[float, str, object]]:
    """The events as (video time, page JavaScript, argument), sorted. `type` becomes one step per character,
    `fadeMap` one opacity step per FADE_STEP_S. ValueError names anything the renderer cannot play."""
    actions: list[tuple[float, str, object]] = []
    for event in events:
        kind, t = event.get("do"), event.get("t")
        if not isinstance(t, (int, float)) or isinstance(t, bool) or t < 0:
            raise ValueError(f"every event needs a time t >= 0, got {t!r}")
        if kind == "wire":
            actions.append((t, JS_WIRE, bool(event["on"])))
        elif kind == "openComputer":
            actions.append((t, JS_OPEN_COMPUTER, None))
        elif kind == "click":
            actions.append((t, JS_CLICK, event["sel"]))
        elif kind == "type":
            text, secs = str(event["text"]), event.get("secs", 0)
            for k, char in enumerate(text):
                actions.append((t + k * secs / max(len(text), 1), JS_TYPE, [event["sel"], text[:k + 1]]))
        elif kind == "fadeMap":
            secs = event.get("secs", 0)
            for k in range(1, round(secs / FADE_STEP_S) + 1):
                actions.append((t + k * FADE_STEP_S, JS_FADE_MAP, 1 - k * FADE_STEP_S / secs if secs else 0))
        else:
            raise ValueError(f"unknown event action {kind!r}")
    return sorted(actions, key=lambda action: action[0])


def due(actions: list[tuple[float, str, object]], start: float, end: float) -> list[tuple[float, str, object]]:
    """The actions whose time falls into [start, end) -- one frame's window, so each runs exactly once."""
    return [action for action in actions if start <= action[0] < end]


def probe_errors(info: dict, size: tuple[int, int] = (WIDTH, HEIGHT)) -> list[str]:
    """ffprobe's verdict on a rendered file: [] when it is a valid class-visit video."""
    streams = [s for s in info.get("streams", []) if s.get("codec_type") == "video"]
    if not streams:
        return ["no video stream"]
    errors = []
    stream = streams[0]
    if stream.get("codec_name") != "h264":
        errors.append(f"codec {stream.get('codec_name')} is not H.264")
    if stream.get("pix_fmt") != "yuv420p":
        errors.append(f"pixel format {stream.get('pix_fmt')} is not yuv420p")
    if (stream.get("width"), stream.get("height")) != size:
        errors.append(f"picture {stream.get('width')}x{stream.get('height')} is not {size[0]}x{size[1]}")
    try:
        duration = float(info["format"]["duration"])
    except (KeyError, TypeError, ValueError):
        errors.append("no duration")
    else:
        if not 20 <= duration <= 60:
            errors.append(f"{duration:g} s long, the class visit videos are 20-60 s")
    return errors


def probe_file(out: Path) -> list[str]:
    """ffprobe on a real file, then probe_errors."""
    result = subprocess.run(["ffprobe", "-v", "error", "-show_streams", "-show_format", "-of", "json", str(out)],
                            capture_output=True)
    if result.returncode != 0:
        return [f"ffprobe failed: {result.stderr.decode(errors='replace').strip()[-200:]}"]
    return probe_errors(json.loads(result.stdout))


def encode(frames, out: Path, fps: int, crf: int) -> None:
    """Pipe the PNG frames into ffmpeg. The file is a .part until ffmpeg exits 0, so a render that dies
    never leaves a file that looks finished; on any error the part is deleted and ffmpeg killed."""
    out = Path(out)
    part = out.with_suffix(".part.mp4")
    ffmpeg = subprocess.Popen(campath_video.ffmpeg_cmd(str(part), fps, crf), stdin=subprocess.PIPE)
    try:
        for chunk in frames:
            ffmpeg.stdin.write(chunk)
        ffmpeg.stdin.close()
    except BrokenPipeError:
        ffmpeg.kill()
        ffmpeg.wait()
        part.unlink(missing_ok=True)
        raise RuntimeError(f"ffmpeg closed the pipe early (exit {ffmpeg.returncode}); no video was written")
    except BaseException:
        ffmpeg.kill()
        ffmpeg.wait()
        part.unlink(missing_ok=True)
        raise
    if ffmpeg.wait() != 0:
        part.unlink(missing_ok=True)
        raise RuntimeError(f"ffmpeg failed with exit code {ffmpeg.returncode}; no video was written")
    part.replace(out)


class Recorder:
    """Steps the game and hands out one PNG per frame. The due actions of each frame's time window run
    first (once each), then one __mm.tick advances the game by exactly 1/fps s."""

    def __init__(self, page, fps: int, grab: str, actions: list[tuple[float, str, object]]):
        self.page, self.fps, self.grab, self.actions = page, fps, grab, actions
        self.index = 0

    def frame(self) -> bytes:
        start, end = self.index / self.fps, (self.index + 1) / self.fps
        self.index += 1
        for _, js, arg in due(self.actions, start, end):
            self.page.evaluate(js, arg)
        if self.grab == "canvas":
            return campath_video.png_bytes(self.page.evaluate("(dt) => __mm.tick(dt, { grab: 'png' })", 1 / self.fps))
        self.page.evaluate("(dt) => __mm.tick(dt)", 1 / self.fps)
        return self.page.screenshot(type="png", timeout=120000)


def open_game(page, base_url: str) -> None:
    """The game in the video look: green season, no Advent tree, full graphics, the Hochrhein."""
    import shots
    page.goto(f"{base_url}/index.html?{QUERY}")
    page.wait_for_function(shots.READY, timeout=shots.T)


def start_cruise(page) -> None:
    """Cruise mode with the measured terrain, the frame the camera paths fly over."""
    import shots
    page.click("#cruisebtn", timeout=shots.T)
    page.wait_for_function(shots.LOADED, arg=True, timeout=shots.T)


def show_map_overlay(page, path_text: str) -> None:
    """The OSM map over the school area before the first frame, through the same camera as the game."""
    page.evaluate("""async (text) => {
      const world = await (await fetch('/data/world_hochrhein.json')).json();
      const { parseCamPath, buildTrack, sampleTrack } = await import('/campath.js');
      const at = sampleTrack(buildTrack(parseCamPath(text).path), 0);
      const { showMap } = await import('/marketing/school/mapoverlay.js');
      showMap(world, { x: at.x, y: at.y, z: at.z, yaw: at.yaw, pitch: at.pitch,
                       fov: 62, width: window.innerWidth, height: window.innerHeight }, 20);
    }""", path_text)


def path_frames(page, base_url: str, video: dict, args):
    """The frames of a camera-path video: the path loaded and played, the events due per frame, the map
    overlay drawn when the video has one. A generator of PNG bytes."""
    open_game(page, base_url)
    start_cruise(page)
    page.keyboard.press("KeyV")   # the parked car is not part of the picture
    text = Path(video["path"]).read_text(encoding="utf-8")
    loaded = page.evaluate("(text) => __mm.campath.load(text)", text)
    if not (isinstance(loaded, dict) and loaded.get("ok")):
        raise RuntimeError(f"the game does not accept the camera path {video['path']}: {loaded}")
    page.evaluate("() => __mm.stepped(true)")
    if video.get("map"):
        show_map_overlay(page, text)
    page.evaluate("() => __mm.campath.play({ record: false })")
    duration = page.evaluate("() => __mm.campath.state().duration")
    total = campath_video.frame_count(duration, args.fps)
    recorder = Recorder(page, args.fps, video["grab"], expand_events(video.get("events") or []))

    def generate():
        for i in range(total):
            if i and i % 150 == 0:
                print(f"  {video['id']}: frame {i}/{total} ({i / total:.0%})", flush=True)
            yield recorder.frame()

    return generate()


def context_options(video: dict) -> dict:
    """The context of one video: the tablet drive alone is smaller with touch, everything else is 1920x1080."""
    if video["source"] == "touch":
        return {"viewport": {"width": 1280, "height": 720}, "device_scale_factor": 1.5, "has_touch": True,
                "is_mobile": False, "locale": "de-CH"}
    return {"viewport": {"width": WIDTH, "height": HEIGHT}, "device_scale_factor": 1, "locale": "de-CH"}


def frames_of(page, base_url: str, video: dict, args):
    """The frame generator of one video by its source."""
    if video["source"] == "path":
        return path_frames(page, base_url, video, args)
    raise ValueError(f"{video['id']}: unknown source {video['source']!r}")


def render_one(browser, base_url: str, video: dict, args, out_dir: Path) -> None:
    """One video: its own context (closed in finally), its frames, the encode, then the file check."""
    import hermetic_api
    context = browser.new_context(**context_options(video))
    hermetic_api.route_gallery(context)
    try:
        page = context.new_page()
        errors: list[str] = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        out = out_dir / f"{video['id']}.mp4"
        encode(frames_of(page, base_url, video, args), out, args.fps, args.crf)
        if errors:
            raise RuntimeError(f"page error during the capture: {errors[0]}")
        problems = probe_file(out)
        if problems:
            bad = out.with_suffix(".fehler.mp4")
            out.replace(bad)
            raise RuntimeError(f"{out.name} failed the check ({'; '.join(problems)}); kept as {bad.name}")
    finally:
        context.close()


def run(videos: list[dict], args) -> list[str]:
    """Render every video in shot-list order; returns the ids that failed. GPU browser only, one page at a time."""
    import os
    import gpu_browser
    import shots
    from playwright.sync_api import sync_playwright

    endpoint = gpu_browser.require_endpoint(os.environ)
    httpd, base_url = shots.serve(endpoint)
    out_dir = args.out_dir.expanduser()
    out_dir.mkdir(parents=True, exist_ok=True)
    failed: list[str] = []
    try:
        with sync_playwright() as p:
            browser = gpu_browser.connect(p.chromium, endpoint, os.environ)
            try:
                for number, video in enumerate(videos, start=1):
                    print(f"[{number}/{len(videos)}] {video['id']} -> {out_dir / (video['id'] + '.mp4')}", flush=True)
                    try:
                        render_one(browser, base_url, video, args, out_dir)
                        print(f"ok    {video['id']}", flush=True)
                    except Exception as error:   # one dead video must not stop the others
                        failed.append(video["id"])
                        print(f"FAIL  {video['id']}: {error}", file=sys.stderr, flush=True)
            finally:
                browser.close()
    finally:
        httpd.shutdown()
    return failed


def parse_args(argv):
    ap = argparse.ArgumentParser(description="Render the six class visit fallback videos (#2554).")
    ap.add_argument("--only", action="append", default=None, metavar="ID", help="render just this video (repeatable)")
    ap.add_argument("--out-dir", type=Path, default=DEFAULT_OUT_DIR,
                    help=f"where the videos go, outside the repo (default {DEFAULT_OUT_DIR})")
    ap.add_argument("--fps", type=int, default=30, help="frames per second of the video (default 30)")
    ap.add_argument("--crf", type=int, default=18, help="ffmpeg CRF quality, lower is better (default 18)")
    ap.add_argument("--preview", action="store_true", help=f"a quick {PREVIEW_FPS} fps pass into <out-dir>/{PREVIEW_DIR}")
    args = ap.parse_args(argv)
    if args.fps < campath_video.MIN_FPS:
        ap.error(f"--fps must be at least {campath_video.MIN_FPS}: one tick may not jump the game more than 0.1 s")
    if not (0 <= args.crf <= 51):
        ap.error("--crf must be within ffmpeg's 0-51")
    if args.preview:
        args.fps = PREVIEW_FPS
        args.out_dir = args.out_dir / PREVIEW_DIR
    return args


def main(argv=None) -> int:
    args = parse_args(argv)
    if scene_videos.inside_repo(args.out_dir):
        return campath_video.fail(f"--out-dir must lie outside the repo, {args.out_dir.expanduser().resolve()} does "
                                  "not: the rendered videos are raw material and are never committed")
    try:
        videos = load_videos(SHOT_LIST)
    except (OSError, KeyError, TypeError, ValueError, json.JSONDecodeError) as e:
        return campath_video.fail(f"cannot read the shot list {SHOT_LIST}: {e}")
    try:
        videos = scene_videos.select_scenes(videos, args.only)
    except ValueError as e:
        return campath_video.fail(f"{e}; the shot list has {', '.join(v['id'] for v in videos)}")
    if shutil.which("ffmpeg") is None or shutil.which("ffprobe") is None:
        return campath_video.fail("ffmpeg and ffprobe must be on the PATH (H.264 and the file check). "
                                  "Install them first, e.g. apt install ffmpeg.")
    failed = run(videos, args)
    if failed:
        print(f"\n{len(failed)} of {len(videos)} failed. Retake: python scripts/school_videos.py --only "
              f"{' '.join(failed)}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
