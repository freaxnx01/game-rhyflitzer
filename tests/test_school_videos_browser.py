"""#2554: the class visit fallback videos in a real browser -- the page grab shows the game *and* the HTML,
every selector of the shot list exists, the map overlay covers the page and fades, and the two driven videos
(the tablet drive and the menu) run through the real controls to their last frame. Slow (Playwright): runs
on the GPU runners of the PR's Tests workflow; a pipeline agent never launches a browser (AGENT-NOTES.md)."""
import argparse
import base64
import math
import sys
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

from test_world_fingerprint import needs_world

sys.path.insert(0, str(Path(__file__).parents[1] / "scripts"))
import school_videos as sv  # noqa: E402
import hermetic_api  # noqa: E402

VP = {"width": 640, "height": 360}
FPS = 10
ARGS = argparse.Namespace(fps=FPS, crf=18)
WORLD = sv.ROOT / "data" / "world_hochrhein.json"
MMH = sv.ROOT / "data" / "terrain_hochrhein.mmh"
needs_terrain = pytest.mark.skipif(not (WORLD.exists() and MMH.exists()),
                                   reason="run pipeline/osm.py build and terrain.py first")
# the mean brightness of a PNG's top left 100x100 px, decoded in the page itself (no image library needed)
MEAN = """async (dataUrl) => {
  const img = new Image(); img.src = dataUrl; await img.decode();
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
  const g = c.getContext('2d'); g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, 100, 100).data;
  let sum = 0; for (let i = 0; i < d.length; i += 4) sum += (d[i] + d[i + 1] + d[i + 2]) / 3;
  return sum / (d.length / 4); }"""
# one driven frame's world: the real stick and pedal input (after touch.js's dead zone) and the car's pose
STATE = ("() => { const t = window.__mm.touch(), f = window.__mm.foot();"
         " return { x: t.x, g: t.g, b: t.b, px: f.x, pz: f.z }; }")
# the two finger dots at the end of a drive: the stick dot sits on the stick's centre, the gas dot is gone
DOTS = """() => { const d = document.getElementById('schooldot-stick').getBoundingClientRect(),
    g = document.getElementById('schooldot-gas'), s = document.querySelector('#tStick').getBoundingClientRect();
    return { dx: d.left + d.width / 2 - (s.left + s.width / 2), dy: d.top + d.height / 2 - (s.top + s.height / 2),
             gasHidden: g.hidden }; }"""


def video_by_id(vid):
    return next(v for v in sv.load_videos(sv.SHOT_LIST) if v["id"] == vid)


def open_page(p, server, has_touch=False):
    """One page in the video look. has_touch without is_mobile (tests/test_touch_controls.py) makes the
    pointer coarse, which touch_frames demands; index.html has no <meta name=viewport> that a mobile layout needs."""
    b = p.chromium.launch()
    context = b.new_context(viewport=VP, has_touch=has_touch, locale="de-CH")
    hermetic_api.route_gallery(context)
    page = context.new_page()
    errors: list[str] = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    return b, page, errors


def brightness(page, png: bytes) -> float:
    return page.evaluate(MEAN, "data:image/png;base64," + base64.b64encode(png).decode("ascii"))


@needs_world
def test_page_grab_shows_the_game_and_the_html(server):
    """The infotafel video grabs the whole page: the 3D village must be behind the info computer's HTML,
    not a black canvas (the review focus of #2554's plan)."""
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        frames = sv.path_frames(page, server, video_by_id("4-infotafel"), ARGS)
        next(frames)                                        # the path loads and plays; frame 0, no dialog yet
        page.evaluate("() => window.__mm.infoComputerOpen()")
        with_dialog = next(frames)                          # the info computer over the game
        page.evaluate("() => { document.querySelector('#gl').style.visibility = 'hidden'; }")
        without_canvas = next(frames)                       # the same HTML over the empty page background
        page.evaluate("() => { document.querySelector('#gl').style.visibility = ''; }")
        dialog_up = page.is_visible("#sisselnos")
        lit = brightness(page, with_dialog)
        unlit = brightness(page, without_canvas)
        b.close()
    assert errors == []
    assert dialog_up
    assert lit > 10, f"the top left corner is only {lit:.1f} bright: the game did not draw"
    assert abs(lit - unlit) > 2, f"the grab is the same with the canvas hidden ({lit:.1f} vs {unlit:.1f}): only the HTML shows"


@needs_world
def test_every_selector_of_the_shot_list_exists(server):
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        sv.open_game(page, server)
        page.evaluate("() => window.__mm.infoComputerOpen()")
        sels = sorted({e["sel"] for v in sv.load_videos(sv.SHOT_LIST) for e in v.get("events") or [] if "sel" in e})
        counts = page.evaluate("(sels) => sels.map((s) => document.querySelectorAll(s).length)", sels)
        b.close()
    assert errors == []
    assert sels, "the shot list names no selectors at all"
    for sel, count in zip(sels, counts):
        assert count == 1, f"{sel} matches {count} elements of the page, not exactly one"


@needs_world
def test_map_overlay_covers_the_page_and_fades(server):
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        sv.open_game(page, server)
        sv.start_cruise(page)
        page.evaluate("() => window.__mm.stepped(true)")
        sv.show_map_overlay(page, video_by_id("3-karte-welt")["path"].read_text(encoding="utf-8"))
        box = page.evaluate("""() => { const r = document.querySelector('#schoolmap').getBoundingClientRect();
            return [r.left, r.top, r.right, r.bottom]; }""")
        before = page.evaluate("() => getComputedStyle(document.querySelector('#schoolmap')).opacity")
        recorder = sv.Recorder(page, FPS, "canvas", sv.expand_events(video_by_id("3-karte-welt")["events"]))
        for _ in range(round(14 * FPS)):                    # 14 s at FPS: past the 9 s + 4 s fade
            recorder.frame()
        after = page.evaluate("() => getComputedStyle(document.querySelector('#schoolmap')).opacity")
        b.close()
    assert errors == []
    assert box == [0, 0, VP["width"], VP["height"]], "the map does not cover the page"
    assert float(before) == 1.0, before
    assert float(after) == 0.0, after


def short_drive_route():
    """The shot route's straight leg into the corner, plus a point 5 m off the corner against the direction
    of the real turn: the reach circle catches the car while the stick is still hard over, so the drive
    provably ends mid-steer -- exactly the steering a stop must not inherit."""
    route = video_by_id("5-fahren")["route"]
    a, b, c = route[-4], route[-3], route[-2]
    back = math.hypot(b[0] - c[0], b[1] - c[1])
    return [a, b, [b[0] + 5 * (b[0] - c[0]) / back, b[1] + 5 * (b[1] - c[1]) / back]]


@needs_terrain
def test_touch_frames_drive_to_a_halt_with_the_stick_centred(server):
    """5-fahren's tablet drive on the real touch controls: the synthetic pointers go through the real DOM,
    the stick's dead zone and the pedals, the car follows the route, brakes and stands -- and from the
    first braked frame to the last standstill frame the real stick input is centred. A leftover steering
    value would show the car still turning while it halts on the school yard."""
    route = short_drive_route()
    with sync_playwright() as p:
        b, page, errors = open_page(p, server, has_touch=True)
        sv.open_game(page, server)
        recorder = sv.Recorder(page, FPS, video_by_id("5-fahren")["grab"], [])
        frames, states = [], []
        for png in sv.touch_frames(recorder, page, route, FPS):
            frames.append(png)
            states.append(page.evaluate(STATE))
        dots = page.evaluate(DOTS)
        b.close()
    braking = [i for i, s in enumerate(states) if s["b"] == 1]
    xs = [s["x"] for s in states]
    moved = math.hypot(states[-1]["px"] - states[0]["px"], states[-1]["pz"] - states[0]["pz"])
    last_step = math.hypot(states[-1]["px"] - states[-2]["px"], states[-1]["pz"] - states[-2]["pz"])
    assert errors == []
    assert frames and all(png.startswith(b"\x89PNG") for png in frames), "a frame came out not a PNG"
    assert len(frames) > sv.STANDSTILL_S * FPS, "the standstill frames are missing"
    assert braking, "the brake phase never ran"
    assert any(x != 0 for x in xs[:braking[0]]), "the drive never steered"
    assert all(s["x"] == 0 and s["g"] == 0 for s in states[braking[0]:]), \
        "the stop inherited the drive's steering: the stick was never centred"
    assert states[-1]["b"] == 0, "the brake is still held at the end"
    assert moved > 20, f"the car only moved {moved:.1f} m"
    assert last_step * FPS < sv.BRAKE_MPS, f"the car still rolls at {last_step * FPS:.2f} m/s"
    assert abs(dots["dx"]) < 1 and abs(dots["dy"]) < 1 and dots["gasHidden"], dots


@needs_world
def test_menu_frames_play_the_tour_and_begin_the_drive(server):
    """6-menue's menu video: the four tiles over the live intro tour, every frame of the shot list's
    seconds comes out, the click event at its time starts the drive, and the tour is off once the
    run is on."""
    video = video_by_id("6-menue")
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        sv.open_game(page, server)
        recorder = sv.Recorder(page, FPS, video["grab"], sv.expand_events(video["events"]))
        gen = sv.menu_frames(recorder, video["seconds"], FPS)
        frames = [next(gen)]                       # the waits run here: the tour must be on behind the tiles
        tour_at_start = page.evaluate("() => window.__mm.attract().on")
        frames += list(gen)
        after = page.evaluate("() => ({ on: window.__mm.attract().on,"
                              " overlay: document.querySelector('#overlay').hidden })")
        b.close()
    assert errors == []
    assert tour_at_start is True, "the intro tour never came on behind the menu"
    assert len(frames) == round(video["seconds"] * FPS)
    assert all(png.startswith(b"\x89PNG") for png in frames)
    assert after == {"on": False, "overlay": True}, f"the click did not start the drive: {after}"
