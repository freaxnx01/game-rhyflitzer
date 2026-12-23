# School Fallback Videos Implementation Plan (#2554)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One command renders six checked MP4 files, one for every part of the class visit at Schule Sisseln.

**Architecture:** `scripts/school_videos.py` reads a shot list, opens the game in stepped mode, runs timed events and pipes one PNG per frame into ffmpeg. A frame comes from the canvas (`__mm.tick`) or from the whole page (`page.screenshot`) when HTML must be visible. It reuses the helpers of `campath_video.py`, `scene_videos.py` and `shots.py`.

**Tech Stack:** Python 3 with Playwright over CDP, ffmpeg/ffprobe, vanilla ES modules, `node --test`, pytest.

**Spec:** `docs/superpowers/specs/2026-12-23-school-fallback-videos-design.md`

## Global Constraints

- Videos: 1920x1080, H.264, yuv420p, 20-60 s, silent, German (`locale="de-CH"`), default 30 fps.
- No rendered video in the repo. Default folder `~/Videos/rhyflitzer/schule`; refuse a folder inside the repo.
- Page query: `season=green&advent=0&gfx=full&region=hochrhein`.
- GPU browser only: `gpu_browser.require_endpoint`, `shots.serve`, `gpu_browser.connect`. Never `chromium.launch(` in `scripts/`.
- One page at a time (#2458): close each video's context before the next one opens.
- No change to `game.js`, `scenes/index.json`, `marketing/youtube/`, `version.js` or `.github/workflows/`. No new package. No CHANGELOG entry: nothing changes for players.
- Pipeline agents write the browser test but do not run it and do not render (AGENT-NOTES.md, "No SwiftShader"). Say so in the PR body.
- The code in this plan was not run when it was written; the camera path numbers were checked against terrain and buildings.
- PR body: `Refs #2554`, not `Closes`: the maintainer still renders the videos. List the "After merge" steps as open.

## Review Focus

- A page grab in stepped mode must show the game, not a black canvas behind the HTML. Pinned in Task 5.
- A render that dies half way must not leave a file that looks finished. Pinned in Task 3.
- An event at a time between two frames must run exactly once. Pinned in Task 3.
- The touch drive must end with an error when the car never arrives, not run forever. Pinned in Task 4.
- The map must line up with the game picture under it, or the crossfade jumps. Pinned in Task 2.

### Task 1: Shot list and camera paths

**Files:** `marketing/school/videos.json`, `marketing/school/paths/dorf.json`, `marketing/school/paths/dreiecke.json`, `marketing/school/paths/karte-welt.json`, `marketing/school/paths/infotafel.json`, `tests/school-videos.test.mjs`

**Interfaces:**
- Produces: `videos.json` = `{ videos: [{ id, title, source: 'path'|'touch'|'menu', grab: 'canvas'|'page', path?, map?, route?, seconds?, events? }] }`. Event = `{ t, do: 'wire'|'openComputer'|'click'|'type'|'fadeMap', on?, sel?, text?, secs? }`, `t` in seconds of video time.

- [ ] **Step 1: Write the failing tests** in `tests/school-videos.test.mjs`. Read files relative to `import.meta.url`; copy the bilinear `terrain(x, z)` helper from `tests/attract.test.mjs` (`attractTracks_LandscapeViews_EveryShotStaysHighAboveTheTerrain`).
  - `shotList_SixVideos_InLessonOrder`: ids equal `['1-dorf', '2-dreiecke', '3-karte-welt', '4-infotafel', '5-fahren', '6-menue']`, every `title` is non-empty.
  - `shotList_HtmlVideos_UsePageGrab`: videos 3, 4, 5 and 6 have `grab: 'page'`, 1 and 2 `'canvas'`.
  - For each `source: 'path'`: `parseCamPath` gives no error, region is `hochrhein`, `buildTrack(path).duration` is within 20-60, and every event has `0 <= t` and `t + (secs ?? 0) <= duration`.
  - For each path, sampled every 0.1 s: at least 1.5 m over `terrain`, and for every building ring of `data/world_hochrhein.json` the camera is at least 2.5 m away horizontally, or higher than the ring's highest ground + `h` + 3.
  - `infoboard_CloseUp_FacesTheWestBoard`: the last `infotafel` point is within 5 m of `INFO_BOARDS[0]` (`infoboard.js`) and on its west side (`x` smaller).
  - `touchRoute_EndsAtTheSchool`: the last route point is within 60 m of (1687, -393), and consecutive points are at most 60 m apart.
- [ ] **Step 2:** Run `node --test tests/school-videos.test.mjs`. Expected: FAIL, `videos.json` not found.
- [ ] **Step 3: Create `marketing/school/videos.json`:**

```json
{
  "videos": [
    { "id": "1-dorf", "title": "Das ist unser Dorf", "source": "path", "grab": "canvas", "path": "paths/dorf.json" },
    { "id": "2-dreiecke", "title": "Alles ist aus Dreiecken", "source": "path", "grab": "canvas", "path": "paths/dreiecke.json",
      "events": [
        { "t": 8, "do": "wire", "on": true }, { "t": 17, "do": "wire", "on": false },
        { "t": 23, "do": "wire", "on": true }, { "t": 32, "do": "wire", "on": false }
      ] },
    { "id": "3-karte-welt", "title": "Von der Karte zur Welt", "source": "path", "grab": "page", "path": "paths/karte-welt.json", "map": true,
      "events": [{ "t": 9, "do": "fadeMap", "secs": 4 }] },
    { "id": "4-infotafel", "title": "Ein Wunsch wird wahr: die Infotafel", "source": "path", "grab": "page", "path": "paths/infotafel.json",
      "events": [
        { "t": 4, "do": "openComputer" }, { "t": 5.5, "do": "click", "sel": "#icicon" },
        { "t": 7, "do": "type", "sel": "#icline0", "text": "Klasse 4 war hier", "secs": 4 },
        { "t": 13, "do": "click", "sel": "#ic-send" }, { "t": 16, "do": "click", "sel": "#ic-close" },
        { "t": 18, "do": "click", "sel": "#ic-send" }, { "t": 23.5, "do": "click", "sel": "#ic-send" }
      ] },
    { "id": "5-fahren", "title": "Selbst fahren auf dem Tablet", "source": "touch", "grab": "page",
      "route": [[1558.3, -261], [1589.2, -300], [1602, -314.7], [1617.5, -322.5], [1627.9, -323.4], [1642.6, -321.5], [1689.5, -305.5], [1723, -295.8], [1731.6, -338.8], [1738.6, -396.8]] },
    { "id": "6-menue", "title": "So startet das Spiel", "source": "menu", "grab": "page", "seconds": 28,
      "events": [{ "t": 21, "do": "click", "sel": "#cruisebtn" }] }
  ]
}
```

- [ ] **Step 4: Create the four paths.**

`marketing/school/paths/dorf.json`:

```json
{
  "format": "rhyflitzer-campath", "version": 1, "region": "hochrhein", "speed": 8, "ease": 1.5,
  "points": [
    {"x": 1601, "y": 18.92, "z": -314, "yaw": -15, "pitch": -5},
    {"x": 1643, "y": 23.47, "z": -321, "yaw": 8, "pitch": -6},
    {"x": 1690, "y": 28.8, "z": -304, "yaw": 8, "pitch": -8},
    {"x": 1717, "y": 31.02, "z": -299, "yaw": -25, "pitch": -9},
    {"x": 1727, "y": 30.84, "z": -311, "yaw": -75, "pitch": -9},
    {"x": 1731, "y": 30.47, "z": -330, "yaw": -95, "pitch": -8},
    {"x": 1732, "y": 29.21, "z": -350, "yaw": -105, "pitch": -7},
    {"x": 1735, "y": 27.68, "z": -385, "yaw": -120, "pitch": -3},
    {"x": 1734, "y": 31.35, "z": -402, "yaw": -115, "pitch": 0},
    {"x": 1728.6, "y": 32.29, "z": -420, "yaw": -125, "pitch": -6},
    {"x": 1719, "y": 33.38, "z": -436, "yaw": -190, "pitch": -8},
    {"x": 1695, "y": 32.72, "z": -440.5, "yaw": -210, "pitch": -8},
    {"x": 1668, "y": 33.75, "z": -444, "yaw": -235, "pitch": -10},
    {"x": 1650, "y": 37.6, "z": -462, "yaw": -300, "pitch": -22},
    {"x": 1652, "y": 46.42, "z": -474, "yaw": -300, "pitch": -26}
  ]
}
```

`marketing/school/paths/dreiecke.json`:

```json
{
  "format": "rhyflitzer-campath", "version": 1, "region": "hochrhein", "speed": 4, "ease": 1.5,
  "points": [
    {"x": 1792, "y": 34, "z": -446, "yaw": 167, "pitch": -3},
    {"x": 1784, "y": 36, "z": -460, "yaw": 152, "pitch": -5, "dt": 9},
    {"x": 1758, "y": 38, "z": -472, "yaw": 122, "pitch": -9, "dt": 9},
    {"x": 1712, "y": 38, "z": -474, "yaw": 122, "pitch": -14, "dt": 9},
    {"x": 1682, "y": 37, "z": -470, "yaw": 118, "pitch": -15, "dt": 9}
  ]
}
```

`marketing/school/paths/karte-welt.json`:

```json
{
  "format": "rhyflitzer-campath", "version": 1, "region": "hochrhein", "speed": 8, "ease": 1.5,
  "points": [
    {"x": 1690, "y": 220, "z": -360, "yaw": -90, "pitch": -80},
    {"x": 1690, "y": 220, "z": -360, "yaw": -90, "pitch": -80, "dt": 12},
    {"x": 1690, "y": 220, "z": -360, "yaw": -90, "pitch": -80, "dt": 3},
    {"x": 1690, "y": 160, "z": -290, "yaw": -90, "pitch": -55, "dt": 7},
    {"x": 1690, "y": 80, "z": -235, "yaw": -90, "pitch": -27, "dt": 8}
  ]
}
```

`marketing/school/paths/infotafel.json`:

```json
{
  "format": "rhyflitzer-campath", "version": 1, "region": "hochrhein", "speed": 1, "ease": 1.5,
  "points": [
    {"x": 1334.54, "y": 12.84, "z": -144.62, "yaw": 14, "pitch": 0},
    {"x": 1334.74, "y": 12.84, "z": -144.62, "yaw": 14, "pitch": 0, "dt": 17},
    {"x": 1340.04, "y": 12.84, "z": -146.4, "yaw": 0, "pitch": 0, "dt": 3.5},
    {"x": 1340.24, "y": 12.84, "z": -146.4, "yaw": 0, "pitch": 0, "dt": 7}
  ]
}
```

- [ ] **Step 5:** Run `node --test tests/school-videos.test.mjs`. Expected: PASS. Commit `feat(schule): shot list and camera paths for the class visit videos`.

### Task 2: Map overlay

**Files:** `marketing/school/mapoverlay.js`, `tests/school-videos.test.mjs`

**Interfaces:**
- Produces: `projectPoint(cam, x, y, z) -> { x, y } | null` (pixels, `null` behind the camera), with `cam = { x, y, z, yaw, pitch, fov, width, height }`, `yaw`/`pitch` in radians as `sampleTrack` returns them, `fov` = vertical degrees.
- Produces: `mapSvg(world, cam, groundY) -> string`, and `showMap(world, cam, groundY)`, which adds `<div id="schoolmap">` to `document.body` (fixed, inset 0, z-index 9999, `pointer-events:none`).

- [ ] **Step 1: Write the failing tests**, `cam = { x: 0, y: 200, z: 0, yaw: -Math.PI / 2, pitch: -80 * Math.PI / 180, fov: 62, width: 1920, height: 1080 }`:
  - `projectPoint_AimedPoint_IsTheCentre`: the ground point `z = -200 / Math.tan(80 * Math.PI / 180)`, `x = 0`, `y = 0` maps to (960, 540) within 0.01.
  - `projectPoint_East_IsRightAndNorth_IsUp`: `x = +50` gives a larger pixel x; `z` 50 smaller gives a smaller pixel y.
  - `projectPoint_BehindTheCamera_IsNull`: `(0, 400, 0)` gives `null`.
  - `mapSvg_World_HasRoadNamesAndCredit`: with the real world file and a camera at (1690, 220, -360) and `groundY` 20, the text contains `Schulhausstrasse`, `Hauptstrasse` and `© OpenStreetMap-Mitwirkende`.
- [ ] **Step 2:** Run the file. Expected: FAIL, module not found.
- [ ] **Step 3: Implement.** Camera basis: forward `(cos p cos y, sin p, cos p sin y)`, right `(-sin y, 0, cos y)`, up = right x forward. Scale = `(height / 2) / tan(fov / 2)`. `mapSvg` projects every ring and road vertex at `groundY`, skips features with no vertex within 450 m of the camera in x/z, and escapes `&`, `<` in names. Draw order and look, like the standard OSM map: background `#f2efe9`, fields `#eef0d5`, forests `#add19e`, water `#aad3df` (`water[].rings`), roads as a grey casing `#bbb` with a white line on top (width `w` metres times the scale at the centre), rail `#777` dashed, buildings `#d9d0c9` with a `#b8a99a` edge, one name per road name at the middle of its longest segment (18 px, white halo), credit bottom right on white at 20 px.
- [ ] **Step 4:** Run the file. Expected: PASS. Commit `feat(schule): OpenStreetMap overlay that lines up with the game camera`.

### Task 3: Renderer for path videos, with checks

**Files:** `scripts/school_videos.py`, `tests/test_school_videos.py`, `tests/test_scripts_gpu_browser.py`

**Interfaces:**
- Consumes: `campath_video.ffmpeg_cmd/png_bytes/frame_count/fail`, `scene_videos.inside_repo/select_scenes`, `shots.serve/READY/LOADED/T`.
- Produces: `load_videos(path) -> list[dict]`; `expand_events(events) -> list[tuple[float, str, object]]` = (time, JavaScript, argument), sorted; `due(actions, start, end)` = actions with `start <= t < end`; `probe_errors(info, size=(1920, 1080)) -> list[str]`; `Recorder(page, fps, grab, actions)` with `frame() -> bytes`; `encode(frames, out, fps, crf) -> None`; `run(videos, args) -> list[str]` (failed ids); `parse_args`, `main`.

- [ ] **Step 1: Write the failing tests** (pure, no browser):

```python
def test_expand_events_types_one_character_at_a_time():
    actions = sv.expand_events([{"t": 7, "do": "type", "sel": "#a", "text": "abcd", "secs": 4}])
    assert [round(t, 2) for t, _, _ in actions] == [7, 8, 9, 10]
    assert [arg for _, _, arg in actions] == [["#a", "a"], ["#a", "ab"], ["#a", "abc"], ["#a", "abcd"]]

def test_expand_events_rejects_an_unknown_action():
    with pytest.raises(ValueError, match="dance"):
        sv.expand_events([{"t": 1, "do": "dance"}])

def test_due_runs_every_action_exactly_once():
    actions = [(0.0, "a", None), (0.05, "b", None), (0.1, "c", None)]
    seen = [js for i in range(10) for _, js, _ in sv.due(actions, i / 30, (i + 1) / 30)]
    assert seen == ["a", "b", "c"]

GOOD = {"streams": [{"codec_type": "video", "codec_name": "h264", "pix_fmt": "yuv420p", "width": 1920, "height": 1080}], "format": {"duration": "31.5"}}

def test_probe_errors_accepts_a_good_file():
    assert sv.probe_errors(GOOD) == []

@pytest.mark.parametrize("duration", ["19.9", "60.1"])
def test_probe_errors_names_a_wrong_length(duration):
    assert "20-60 s" in sv.probe_errors({**GOOD, "format": {"duration": duration}})[0]

def test_encode_leaves_no_file_when_a_frame_fails(tmp_path):
    def frames():
        raise RuntimeError("page died")
        yield b""
    with pytest.raises(RuntimeError, match="page died"):
        sv.encode(frames(), tmp_path / "x.mp4", 30, 18)
    assert list(tmp_path.iterdir()) == []
```

  Skip the last test when `shutil.which("ffmpeg")` is `None`. Also test: a wrong codec and a wrong size are each named by `probe_errors`; `main(["--out-dir", str(sv.ROOT / "x")])` returns 2 with "outside the repo" on stderr; `main` with `--only nope` returns 2 and names `nope`. In `tests/test_scripts_gpu_browser.py` add to `STARTS`: `"school_videos": lambda script, out: script.run([], None),`.
- [ ] **Step 2:** Run `python -m pytest tests/test_school_videos.py tests/test_scripts_gpu_browser.py -q`. Expected: FAIL, no module `school_videos`.
- [ ] **Step 3: Implement.**
  - Options: `--only ID` (repeatable), `--out-dir`, `--fps` (default 30, minimum `campath_video.MIN_FPS`), `--crf` (default 18), `--preview` (keeps 1920x1080, 10 fps, folder `<out-dir>/vorschau`). `main` needs `ffmpeg` and `ffprobe` on the PATH, after the folder and `--only` checks.
  - `run` calls `gpu_browser.require_endpoint(os.environ)` before anything else, like `campath_video.run`. For each video: new context (1920x1080, scale 1, `de-CH`), `hermetic_api.route_gallery`, collect `pageerror`, render, close the context in `finally`, print one line, go on after a failure. A page error counts as a failure.
  - `open_game(page, base_url)`: go to `/index.html?season=green&advent=0&gfx=full&region=hochrhein`, wait for `shots.READY`. `start_cruise(page)`: click `#cruisebtn`, wait for `shots.LOADED` with `arg=True`.
  - `path` source: `start_cruise`, press `KeyV` (hides the parked car), `__mm.campath.load(text)` must return `ok`, `__mm.stepped(true)`, `__mm.campath.play({ record: false })`, then `frame_count(duration, fps)` frames.
  - With `map: true`: before the first frame call `showMap` in the page through `import('/marketing/school/mapoverlay.js')`, with the fetched `/data/world_hochrhein.json`, `groundY` 20, and `cam` from `sampleTrack(buildTrack(parseCamPath(text).path), 0)` (`import('/campath.js')`) plus `fov: 62`, width and height.
  - Actions: `wire` -> `__mm.setWire(on)`; `openComputer` -> `__mm.infoComputerOpen()`; `click` -> `document.querySelector(sel).click()`; `type` -> sets `value` to the text so far; `fadeMap` -> one opacity step every 0.05 s from 1 to 0 on `#schoolmap`, never a CSS transition (real time).
  - `Recorder.frame()`: run the due actions, then `canvas` returns `png_bytes` of `__mm.tick(1 / fps, { grab: 'png' })`; `page` calls `__mm.tick(1 / fps)` and returns `page.screenshot(type="png", timeout=120000)`.
  - `encode` writes `<name>.part.mp4`, deletes it on any error (and kills ffmpeg), and renames it to the final name only when ffmpeg exits 0. Then `ffprobe -v error -show_streams -show_format -of json`, and `probe_errors` decides. A file that fails the check is renamed to `<name>.fehler.mp4`.
- [ ] **Step 4:** Run the same pytest command. Expected: PASS. Commit `feat(schule): render and check the class visit videos`.

### Task 4: Touch drive and menu videos

**Files:** `scripts/school_videos.py`, `tests/test_school_videos.py`

**Interfaces:**
- Consumes: `Recorder`, `open_game`, `start_cruise` from Task 3.
- Produces: `steer(pose, route, i) -> tuple[int, float, bool]` = (next index, stick -1..1, gas), `pose = {"x", "z", "th", "speed"}`; constants `REACH_M = 8`, `TARGET_MPS = 8`, `MAX_DRIVE_S = 58`; `touch_frames(recorder, page, route, fps)` and `menu_frames(recorder, seconds, fps)`, both generators of PNG bytes.

- [ ] **Step 1: Write the failing tests:**

```python
ROUTE = [[0, 0], [100, 0]]

def test_steer_is_straight_on_the_line_and_gives_gas_when_slow():
    assert sv.steer({"x": 10, "z": 0, "th": 0, "speed": 3}, ROUTE, 1) == (1, 0, True)

def test_steer_turns_right_for_a_target_on_the_right():   # z grows to the south, th grows clockwise
    assert sv.steer({"x": 50, "z": -30, "th": 0, "speed": 3}, ROUTE, 1)[1] > 0

def test_steer_takes_the_short_way_round():
    assert abs(sv.steer({"x": 200, "z": 1, "th": 3.1, "speed": 3}, ROUTE, 1)[1]) < 0.2

def test_steer_releases_the_gas_above_the_target_speed():
    assert sv.steer({"x": 10, "z": 0, "th": 0, "speed": 9}, ROUTE, 1)[2] is False

def test_steer_moves_on_within_reach_and_ends_after_the_last_point():
    assert sv.steer({"x": 93, "z": 0, "th": 0, "speed": 8}, ROUTE, 1)[0] == 2
```

  Also `test_touch_frames_fail_when_the_car_never_arrives`: a fake recorder and a fake page whose pose never changes; collecting `touch_frames(..., fps=10)` raises `RuntimeError` matching "did not reach the school".
- [ ] **Step 2:** Run `python -m pytest tests/test_school_videos.py -q`. Expected: FAIL, no `steer`.
- [ ] **Step 3: Implement.**
  - `steer`: error angle = `atan2(dz, dx) - th`, wrapped to -pi..pi; stick = error x 1.5, clamped to -1..1; gas = `speed < TARGET_MPS`.
  - Touch context: viewport 1280x720, `device_scale_factor=1.5` (a 1920x1080 picture), `has_touch=True`, no `is_mobile` (see `open_phone` in `tests/test_touch_controls.py`). Fail when `matchMedia('(pointer: coarse)').matches` is false.
  - Start: `start_cruise`, `__mm.place(x, z, heading)` at route point 0 facing point 1, `__mm.stepped(true)`, 60 ticks thrown away so the camera settles.
  - Pose: `x`, `z`, `th` from `__mm.foot()` (it reports the car's pose while driving); speed from the distance to the previous frame times fps.
  - Fingers: dispatch `PointerEvent`s with the `PTR` script of `tests/test_touch_controls.py`: pointer 1 on `#tStick` (`dx` = stick x 56), pointer 2 down/up on `#tG`. Two round 56 px dots (white, 45 % opacity, `pointer-events:none`) follow them; the gas dot shows only while pressed.
  - Style: `#touch.faded>*{opacity:1!important}`.
  - After the last point: release the gas, hold `#tB` until the speed is under 0.3 m/s, then 2 s of standstill. More than `MAX_DRIVE_S` in total raises `RuntimeError("the car did not reach the school")`.
  - Menu: wait for the tour and the loading stills as `attract_video.boot_page` does, but leave `#overlay` visible; `__mm.stepped(true)`; `seconds * fps` frames.
- [ ] **Step 4:** Run the same command. Expected: PASS. Commit `feat(schule): touch drive and menu videos`.

### Task 5: Browser test and README

**Files:** `tests/test_school_videos_browser.py`, `marketing/school/README.md`

**Interfaces:**
- Consumes: everything from Tasks 1-4.

- [ ] **Step 1: Write the browser test** (640x360, `server` fixture, `p.chromium.launch()` as the other tests do, `needs_world` from `test_world_fingerprint`; not run in the pipeline):
  - `test_page_grab_shows_the_game_and_the_html`: `open_game`, `start_cruise`, `stepped(true)`, load and play `infotafel.json`, `__mm.infoComputerOpen()`, one `Recorder` frame with `grab="page"`. In the page, decode the PNG: the mean brightness of the top left 100x100 px is above 10, and it differs from the same area of a second grab taken with `#gl` set to `visibility:hidden`; `#sisselnos` is visible. No page errors.
  - `test_every_selector_of_the_shot_list_exists`: each `sel` in `videos.json` matches exactly one element of the page.
  - `test_map_overlay_covers_the_page_and_fades`: `showMap` for `karte-welt.json`, then all `fadeMap` actions; opacity starts at 1 and ends at 0.
- [ ] **Step 2:** Run `python -m py_compile tests/test_school_videos_browser.py`. Expected: no output. The PR's `Tests` run on the GPU runners is the evidence.
- [ ] **Step 3: Write `marketing/school/README.md`** in German with real umlauts, "Du" capitalised, short sentences. Sections: **Wozu** (three fallback stages from #2554, this folder is stage 3), **Die sechs Videos** (table: file, lesson part, what you see), **Voraussetzungen** (GPU browser, `ffmpeg`, `ffprobe`, one full-world page at a time), **Rendern** (`python scripts/school_videos.py --preview`, then without `--preview`, `--only 4-infotafel` for one), **Prüfen** (watch every file once with the network off; list what to look for per video), **Kopieren** (`cp ~/Videos/rhyflitzer/schule/[1-6]-*.mp4 <USB-Stick>/`, same for the notebook, then play one from the stick), **Ändern** (paths and route in `videos.json`, then `node --test tests/school-videos.test.mjs`).
- [ ] **Step 4:** Run `node --test tests/*.test.mjs` and `python -m pytest tests/test_school_videos.py tests/test_scripts_gpu_browser.py tests/test_scene_videos.py -q`. Expected: PASS. Commit `docs(schule): how to render and copy the class visit videos`.

## After merge (maintainer, not the pipeline)

1. Render the preview on the GPU browser and watch it. Camera, timing and route are numbers nobody has seen as a picture yet.
2. Adjust `videos.json` or the paths, then render the final files.
3. Copy them to the notebook and the USB stick and play them with the network off.
4. Close #2554.
