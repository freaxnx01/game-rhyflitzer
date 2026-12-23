# Faster Intro film rendering Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `scripts/attract_video.py` grabs JPEG frames instead of PNG and prints where the render time goes.

**Architecture:** `campath_video.py` learns a second frame format behind a default argument, so its own output does not change. `attract_video.py` uses JPEG by default, does the grab in its own page function (which also times render and grab), and prints one timing line per scene and one for the run.

**Tech Stack:** Python 3 (standard library), Playwright, ffmpeg (libx264), pytest. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-23-attract-video-speed-design.md`

## Global Constraints

- `game.js` is not changed. `__mm.tick(dt)` without `grab` already renders one frame and returns null.
- `campath_video.py` and `scene_videos.py` keep producing exactly today's ffmpeg commands: PNG stays their default.
- Unchanged in `attract_video.py`: `--fps` default 60, CRF 18 / 12, presets `slow` / `veryfast`, scene order, output names.
- JPEG quality is `0.95`. The JPEG path converts the colour range with exactly `scale=in_range=full:out_range=limited`.
- Existing tests stay green without being edited.
- **No GPU here:** do not open a browser, do not launch Chromium, do not run `test_attract_video_browser.py`. Every test in this plan is pure Python and needs neither browser nor ffmpeg. Do not claim a speed-up in the PR: say that it is unmeasured and point to "Maintainer check after merge".
- No `CHANGELOG.md` entry: nothing changes for the player.

## Review Focus

- The canvas returns an empty grab (`data:,`, a lost context): a clear `ValueError`, never an empty frame in the video (Task 1).
- `--grab png` on a 1952 scene: the same command as today, no range conversion (Task 1).
- The dip frame that ends a scene: neither written nor counted, in frames or in seconds (Task 2).
- Clock jitter makes the page time exceed the round trip: transfer is 0, never negative (Task 2).
- A scene with 0 frames: the timing line prints, no division by zero (Task 2).

---

### Task 1: JPEG frames into ffmpeg

**Files:** `scripts/campath_video.py`, `scripts/attract_video.py`, `tests/test_campath_video.py`, `tests/test_attract_video.py`

**Interfaces:**
- Produces, in `campath_video.py`:
  - `GRAB_MIME = {"png": "image/png", "jpeg": "image/jpeg"}`
  - `GRAB_CODEC = {"png": "png", "jpeg": "mjpeg"}`
  - `JPEG_RANGE = "scale=in_range=full:out_range=limited"`
  - `ffmpeg_cmd(out: str, fps: int, crf: int, preset: str = "slow", grab: str = "png") -> list[str]`
  - `image_bytes(data_url: str, grab: str) -> bytes`
- Produces, in `attract_video.py`:
  - `mono_filter(grab: str = "png") -> str`
  - `scene_ffmpeg_cmd(out: str, fps: int, crf: int, preset: str, mask: Path | None, grab: str = "png") -> list[str]`
  - `args.grab` (`"jpeg"` or `"png"`, default `"jpeg"`)

- [ ] **Step 1: Write the failing tests**

Append to `tests/test_campath_video.py`:

```python
def test_ffmpeg_cmd_reads_jpeg_and_converts_its_full_range():
    """#2579: Chrome's JPEGs are full-range YUV; H.264 players expect limited range."""
    cmd = cv.ffmpeg_cmd("out.mp4", 60, 18, grab="jpeg")
    assert cmd[cmd.index("-c:v") + 1] == "mjpeg"
    assert cmd.index("-c:v") < cmd.index("-i")
    assert cmd[cmd.index("-vf") + 1] == "scale=in_range=full:out_range=limited"
    assert cmd.index("-vf") > cmd.index("-i")
    assert cmd[cmd.index("-pix_fmt") + 1] == "yuv420p"
    assert cmd[-1] == "out.mp4"


def test_ffmpeg_cmd_png_stays_the_default_and_has_no_filter():
    assert cv.ffmpeg_cmd("out.mp4", 60, 18) == cv.ffmpeg_cmd("out.mp4", 60, 18, grab="png")
    assert "-vf" not in cv.ffmpeg_cmd("out.mp4", 60, 18)


def test_image_bytes_decodes_the_asked_type_only():
    raw = b"\xff\xd8\xff\xe0xyz"
    url = "data:image/jpeg;base64," + base64.b64encode(raw).decode()
    assert cv.image_bytes(url, "jpeg") == raw
    with pytest.raises(ValueError):
        cv.image_bytes(url, "png")


def test_image_bytes_rejects_an_empty_grab():
    """A canvas that cannot be read returns 'data:,'."""
    for bad in ("data:,", "data:image/jpeg;base64,", None):
        with pytest.raises(ValueError):
            cv.image_bytes(bad, "jpeg")
```

Append to `tests/test_attract_video.py`:

```python
def test_parse_args_grab_defaults_to_jpeg():
    assert av.parse_args([]).grab == "jpeg"
    assert av.parse_args(["--grab", "png"]).grab == "png"
    with pytest.raises(SystemExit):
        av.parse_args(["--grab", "webp"])


def test_scene_ffmpeg_cmd_jpeg_plain_and_mono():
    plain = av.scene_ffmpeg_cmd("o.mp4", 10, 18, "slow", None, grab="jpeg")
    assert plain == av.campath_video.ffmpeg_cmd("o.mp4", 10, 18, "slow", grab="jpeg")
    mono = av.scene_ffmpeg_cmd("o.mp4", 10, 18, "slow", Path("/x/m.png"), grab="jpeg")
    assert mono[mono.index("-c:v") + 1] == "mjpeg"
    assert mono[mono.index("-filter_complex") + 1] == av.mono_filter("jpeg")


def test_mono_filter_converts_the_range_before_the_grey_only_for_jpeg():
    assert av.mono_filter("jpeg").startswith("[0:v]scale=in_range=full:out_range=limited,format=yuv444p,hue=s=0")
    assert av.mono_filter("png") == av.mono_filter()
    assert "in_range" not in av.mono_filter()


def test_scene_ffmpeg_cmd_mono_png_still_reads_png():
    mono = av.scene_ffmpeg_cmd("o.mp4", 10, 18, "slow", Path("/x/m.png"), grab="png")
    assert mono[mono.index("-c:v") + 1] == "png"
```

- [ ] **Step 2: Run them, expect failure**

Run: `python -m pytest tests/test_campath_video.py tests/test_attract_video.py -q`
Expected: the new tests FAIL (unexpected keyword `grab`, no attribute `image_bytes`, no `args.grab`); all others pass.

- [ ] **Step 3: Implement in `scripts/campath_video.py`**

Add the three constants and `image_bytes`, and extend `ffmpeg_cmd` as in Interfaces. For `jpeg`, `-vf JPEG_RANGE` goes between the input and the output codec. `image_bytes` raises `ValueError` for a wrong prefix, a non-string, or an empty payload. `png_bytes(data_url)` becomes `return image_bytes(data_url, "png")` and keeps its error text `not a PNG data URL: ...` (build the type name from `grab.upper()`).

- [ ] **Step 4: Implement in `scripts/attract_video.py`**

- `mono_filter` and `scene_ffmpeg_cmd` as in Interfaces. For `jpeg`, `campath_video.JPEG_RANGE + ","` goes directly after `[0:v]`. The mono command's first `-c:v` takes `campath_video.GRAB_CODEC[grab]`.
- `--grab`, `choices=tuple(campath_video.GRAB_MIME)`, `default="jpeg"`, help: `frame format from the browser: jpeg is much less data per frame, png is lossless (default jpeg)`.
- Give `render_scene` and `capture_scene` a `grab: str` parameter, passed down from `args.grab` in `render_film` and `render_reels`. `capture_scene` calls `tick(dt, { grab })` with that value and decodes with `campath_video.image_bytes(result["img"], grab)`.

- [ ] **Step 5: Run the tests, expect success**

Run: `python -m pytest tests/test_campath_video.py tests/test_attract_video.py tests/test_scene_videos.py -q`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add scripts/campath_video.py scripts/attract_video.py tests/test_campath_video.py tests/test_attract_video.py
git commit -m "perf(video): grab JPEG frames for the Intro film and reels"
```

### Task 2: Show where the time goes

**Files:** `scripts/attract_video.py`, `tests/test_attract_video.py`

**Interfaces:**
- Consumes: `campath_video.GRAB_MIME`, `campath_video.image_bytes`, `args.grab` (Task 1).
- Produces, in `attract_video.py`:
  - `JPEG_QUALITY = 0.95`
  - `@dataclass class Timing`: `frames: int = 0`, and in seconds, all `float = 0.0`: `place`, `render`, `grab`, `transfer`, `ffmpeg`
  - `timing_line(label: str, timing: Timing) -> str`
  - `total_timing(timings: list[Timing]) -> Timing` (field-wise sum)
  - `GRAB_JS: str`, a page function of `[dt, mime, quality]` returning `{ img, state, renderMs, grabMs }`
  - `capture_scene(page, fps: int, ffmpeg, scene_id: str, grab: str, timing: Timing) -> int`

- [ ] **Step 1: Write the failing tests**

Append to `tests/test_attract_video.py` (add `import base64` at the top):

```python
class FakePage:
    """Answers capture_scene's page.evaluate from a list of phases; every frame says 100 ms render, 20 ms grab."""

    def __init__(self, phases):
        self.phases = list(phases)
        self.calls = []

    def evaluate(self, script, arg=None):
        self.calls.append((script, arg))
        img = "data:image/jpeg;base64," + base64.b64encode(b"frame").decode()
        return {"img": img, "state": {"phase": self.phases.pop(0)}, "renderMs": 100.0, "grabMs": 20.0}


class FakeFfmpeg:
    def __init__(self):
        self.stdin = self
        self.written = []

    def write(self, data):
        self.written.append(data)


def test_capture_scene_times_the_written_frames_but_not_the_dip():
    page, ffmpeg, timing = FakePage(["play", "out", "dip"]), FakeFfmpeg(), av.Timing()
    assert av.capture_scene(page, 60, ffmpeg, "train", "jpeg", timing) == 2
    assert ffmpeg.written == [b"frame", b"frame"]
    assert timing.frames == 2
    assert timing.render == pytest.approx(0.2)
    assert timing.grab == pytest.approx(0.04)
    assert timing.transfer == 0   # the fake answers faster than the 120 ms it claims: clamped, never negative
    assert timing.ffmpeg >= 0


def test_capture_scene_asks_the_page_for_the_chosen_format():
    page = FakePage(["dip"])
    av.capture_scene(page, 60, FakeFfmpeg(), "train", "jpeg", av.Timing())
    assert page.calls == [(av.GRAB_JS, [1 / 60, "image/jpeg", 0.95])]


def test_grab_js_reads_the_canvas_in_the_task_that_drew_it():
    """No preserveDrawingBuffer: an await between tick and toDataURL would grab a blank canvas."""
    js = av.GRAB_JS
    assert js.index("__mm.tick(") < js.index("readPixels(") < js.index("toDataURL(")
    assert "await" not in js and "async" not in js


def test_timing_line_and_total():
    a = av.Timing(frames=100, place=4.0, render=10.0, grab=2.0, transfer=1.0, ffmpeg=3.0)
    assert av.timing_line("train", a) == ("train: 100 frames, 0.200 s/frame | place 4.0 s | render 10.0 s | "
                                          "grab 2.0 s | transfer 1.0 s | ffmpeg 3.0 s")
    assert av.total_timing([a, a]) == av.Timing(200, 8.0, 20.0, 4.0, 2.0, 6.0)


def test_timing_line_without_frames():
    assert av.timing_line("total", av.Timing()).startswith("total: 0 frames, 0.000 s/frame")
```

`s/frame` is everything on the line including `place`, divided by the frames: (4 + 10 + 2 + 1 + 3) / 100.

- [ ] **Step 2: Run them, expect failure**

Run: `python -m pytest tests/test_attract_video.py -q`
Expected: the new tests FAIL (no `Timing`, no `GRAB_JS`); the rest pass.

- [ ] **Step 3: Implement**

`GRAB_JS` (exact, the order matters):

```python
# One frame and its grab in one task: the canvas has no preserveDrawingBuffer. The 1 px readback waits for the GPU, so
# the draw is booked under render and not under grab.
GRAB_JS = """([dt, mime, quality]) => {
  const canvas = document.getElementById('gl'), gl = canvas.getContext('webgl2');
  const started = performance.now();
  window.__mm.tick(dt);
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  const drawn = performance.now();
  const img = canvas.toDataURL(mime, quality);
  return { img, state: window.__mm.attract(), renderMs: drawn - started, grabMs: performance.now() - drawn };
}"""
```

- `capture_scene` evaluates `GRAB_JS` with `[1 / fps, campath_video.GRAB_MIME[grab], JPEG_QUALITY]`. For each written frame it adds to `timing`: `render`, `grab`, `transfer = max(0, round trip - renderMs - grabMs)` and `ffmpeg` (seconds spent in `image_bytes` plus `stdin.write`). The frame that ends the scene adds nothing. Use `time.monotonic()`. The progress line every 30 frames stays.
- `render_scene` creates one `Timing`, books everything before the capture (warm-up pass and placement) under `place`, adds closing the pipe and waiting for ffmpeg to `ffmpeg`, prints `timing_line(scene["id"], timing)` after its existing "frames ->" line, and appends the timing to a `timings: list[Timing]` parameter. It still returns the frame count.
- `run` creates `timings`, passes it to `render_film` and `render_reels`, and prints `timing_line("total", total_timing(timings))` once at the end of a successful run.
- `assemble_film` prints its own duration in its existing "done" line: `{out} done, {n} scenes, assembled in {seconds:.1f} s`.

- [ ] **Step 4: Run the tests, expect success**

Run: `python -m pytest tests/test_attract_video.py tests/test_campath_video.py tests/test_scene_videos.py tests/test_scripts_gpu_browser.py -q`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add scripts/attract_video.py tests/test_attract_video.py
git commit -m "perf(video): print where the Intro film's render time goes"
```

### Task 3: Document it

**Files:** `marketing/youtube/README.md`, `scripts/attract_video.py`

- [ ] **Step 1: Add this paragraph to `marketing/youtube/README.md`**, directly after the one that starts with `` `--lang {de,en}` ``:

```markdown
`--grab {jpeg,png}` (Standard **jpeg**) legt fest, in welchem Format die Bilder aus dem
Browser kommen: JPEG (Qualität 0.95) braucht pro Bild viel weniger Daten, PNG ist
verlustfrei und dient zum Vergleich. Am Ende jeder Szene und des ganzen Laufs steht eine
Zeile mit den Zeiten: `place` (Szene aufbauen und vorlaufen lassen), `render` (Spielschritt
und Zeichnen), `grab` (Bild auslesen und komprimieren), `transfer` (Weg zum Skript) und
`ffmpeg`. Das Zusammensetzen des Films steht in der letzten Filmzeile (`assembled in`).
```

- [ ] **Step 2: Add this example line to the module docstring of `scripts/attract_video.py`**, after the `--format reels` line:

```text
    python scripts/attract_video.py --only train --grab png           # lossless frames, to compare with the default jpeg
```

- [ ] **Step 3: Run** `python scripts/attract_video.py --help`
Expected: exit 0, `--grab {png,jpeg}` is listed.

- [ ] **Step 4: Commit**

```bash
git add marketing/youtube/README.md scripts/attract_video.py
git commit -m "docs(video): describe --grab and the timing lines"
```

---

## Maintainer check after merge (needs the GPU browser, not part of the PR)

```bash
python scripts/attract_video.py --format film --only train --only duck-1952 --grab png  --out-dir /tmp/av-png
python scripts/attract_video.py --format film --only train --only duck-1952 --grab jpeg --out-dir /tmp/av-jpeg
python scripts/attract_video.py --format film
```

1. The two short films look the same: black level, colours, the black-and-white scene.
2. The full film's `total` line plus `assembled in` shows whether it is under 30 min.
3. If not, the largest share names the next step: `render` or `place` means parallel scenes on two GPU browsers, `transfer` means encoding next to the browser, `assembled in` means a faster final preset. Each is its own issue.
