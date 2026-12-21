"""#2074: the video studio plays a written scene on its own and records it with the game sound.
Slow (Playwright): run in the foreground."""
import math
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

WORLD = Path(__file__).parents[1] / "data" / "world_hochrhein.json"
MMH_ROUTE = "**/data/terrain_hochrhein.mmh"
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
needs_world = pytest.mark.skipif(not WORLD.exists(), reason="run pipeline/osm.py build first")

# the example scene's steps, in the order scenes/sisseln-plattform.json writes them
EXAMPLE_STEPS = ["start", "wait", "record", "driveTo", "camera", "wait", "exit", "hover", "walkTo", "hover", "lookAround", "hover", "wait", "record"]
HOVER_POINT = (314.3, 423.9)


def open_page(p, server, block_world=False):
    b = p.chromium.launch(args=ARGS)
    page = b.new_context(viewport={"width": 1280, "height": 720}, locale="en-US", accept_downloads=True).new_page()
    page.route(MMH_ROUTE, lambda r: r.fulfill(status=404, body=""))
    if block_world:
        page.route("**/data/world_hochrhein.json", lambda r: r.fulfill(status=404, body=""))
    page.goto(f"{server}/index.html")
    page.wait_for_function("() => window.__mm && window.__mm.sim && document.querySelector('#worldstatus')?.textContent", timeout=240000)
    page.click("#startbtn", timeout=180000)   # the studio only plays with the start overlay hidden
    return b, page


def state(page):
    return page.evaluate("() => __mm.studio.state()")


@needs_world
def test_example_scene_preview_plays_to_the_end(server):
    with sync_playwright() as p:
        b, page = open_page(p, server)
        page.evaluate("() => __mm.stepped(true)")
        started = page.evaluate("() => __mm.studio.play('sisseln-plattform', { record: false })")
        assert started["ok"] is True, started
        page.evaluate("() => { for (let i = 0; i < 5; i++) __mm.tick(1 / 30); }")
        running = state(page)
        done = page.evaluate("() => __mm.studio.sim(420)")
        foot = page.evaluate("() => __mm.foot()")
        rec = page.evaluate("() => __mm.recordState()")
        b.close()
    assert running["on"] is True, running
    assert running["i"] >= 1, running                                   # the start step finished inside frame()
    assert done["on"] is False and done["last"] == "done", done
    assert [e["type"] for e in done["log"]] == EXAMPLE_STEPS, done["log"]
    assert foot["on"] is True and foot["hover"] is False, foot          # out of the car, back on the ground
    assert foot["y"] - foot["ground"] < 0.1, foot
    assert math.hypot(foot["x"] - HOVER_POINT[0], foot["z"] - HOVER_POINT[1]) < 3, foot
    assert rec["state"] == "idle", rec                                  # Preview never records


@needs_world
def test_camera_key_does_not_abort_and_esc_does(server):
    with sync_playwright() as p:
        b, page = open_page(p, server)
        page.evaluate("() => __mm.stepped(true)")
        assert page.evaluate("() => __mm.studio.play('sisseln-plattform', { record: false })")["ok"] is True
        page.evaluate("() => __mm.studio.sim(10)")
        before = page.evaluate("() => __mm.camView")
        page.keyboard.press("KeyC")
        page.keyboard.down("KeyB")
        page.wait_for_timeout(200)
        page.keyboard.up("KeyB")
        driving = state(page) | {"auto": page.evaluate("() => __mm.auto().on"), "camView": page.evaluate("() => __mm.camView")}
        page.keyboard.press("KeyW")
        still_driving = page.evaluate("() => __mm.auto().on")
        page.keyboard.press("Escape")
        after = state(page)
        page_state = page.evaluate("() => ({ pause: document.getElementById('pause').hidden, hud: document.body.classList.contains('hud-off'), stop: document.getElementById('studiostop').hidden })")
        b.close()
    assert driving["on"] is True and driving["type"] == "driveTo", driving
    assert driving["auto"] is True, driving                             # C and B are not take-over keys
    assert driving["camView"] != before, (driving, before)
    assert still_driving is True                                        # W is swallowed, it does not take the wheel
    assert after["on"] is False and after["last"] == "aborted", after
    assert page_state == {"pause": True, "hud": False, "stop": True}, page_state


def test_record_mode_starts_and_stops_the_recorder(server):
    with sync_playwright() as p:
        b, page = open_page(p, server, block_world=True)
        page.evaluate("() => __mm.stepped(true)")
        here = page.evaluate("() => __mm.foot()")
        script = {"id": "t", "title": {"de": "t", "en": "t"},
                  "steps": [{"type": "start", "x": here["x"], "z": here["z"]}, {"type": "record", "on": True},
                            {"type": "wait", "secs": 1}, {"type": "record", "on": False}]}
        assert page.evaluate("(s) => __mm.studio.play(s, { record: true })", script)["ok"] is True
        for _ in range(10):
            page.evaluate("() => __mm.studio.sim(0.05)")
            if state(page)["type"] == "wait":
                break
        recording = page.evaluate("() => __mm.recordState()")
        with page.expect_download(timeout=120000) as download:
            for _ in range(60):                                         # real time between the ticks, so the recorder gets canvas frames
                page.evaluate("() => __mm.tick(1 / 30)")
                page.wait_for_timeout(40)
                if not state(page)["on"]:
                    break
        with open(download.value.path(), "rb") as f:
            size = len(f.read())
        page.wait_for_function("() => __mm.recordState().state === 'idle'", timeout=30000)
        after = state(page)
        b.close()
    assert recording["state"] == "recording", recording
    assert after["last"] == "done", after
    assert size > 1000, size                                            # the video the scene recorded itself


def test_pause_menu_opens_the_studio_dialog(server):
    with sync_playwright() as p:
        b, page = open_page(p, server, block_world=True)
        page.keyboard.press("Escape")
        page.click("#pausestudio")
        page.wait_for_selector("#studiolist input", timeout=30000)
        page.locator("#studiopreview").click(trial=True, timeout=15000)   # really over the canvas and clickable, not just in the DOM
        opened = page.evaluate("() => ({ studio: document.getElementById('studio').hidden, pause: document.getElementById('pause').hidden, scenes: document.querySelectorAll('#studiolist input').length })")
        page.keyboard.press("Escape")
        closed = page.evaluate("() => ({ studio: document.getElementById('studio').hidden, pause: document.getElementById('pause').hidden })")
        b.close()
    assert opened["studio"] is False and opened["pause"] is True, opened
    assert opened["scenes"] >= 1, opened
    assert closed == {"studio": True, "pause": False}, closed
