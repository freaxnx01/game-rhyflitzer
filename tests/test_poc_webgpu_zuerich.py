"""WebGPU Zürich PoC page (poc/webgpu-zuerich/, #1485): the gate, the render path, the facade and spot keys.

Slow (Playwright): run in the foreground. Unlike the New York PoC the whole slice builds in a few seconds, so the
WebGL2 path (?webgl=1) runs under SwiftShader here instead of needing the GPU browser.
"""
import os
import time
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
READY = "() => { const m = document.getElementById('no-webgpu'); return (m && !m.hidden) || window.__poc?.ready === true; }"
# SwiftShader draws about one frame a second at this resolution, so anything that waits for frames waits in seconds.
READY_TIMEOUT = 180000
SETTLE_MS = 2500
TIMES = ["golden", "midday", "twilight", "midnight"]  # TIME_ORDER in poc/webgpu-zuerich/js/poc-look.js


@pytest.fixture
def poc_page(server):
    with sync_playwright() as p:
        browser = p.chromium.launch(args=ARGS)
        page = browser.new_context(viewport={"width": 1024, "height": 640}).new_page()
        page.poc_url = f"{server}/poc/webgpu-zuerich/"
        yield page
        browser.close()


def watch_console_errors(page):
    errors = []
    page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    return errors


def open_gate_page(page):
    """No WebGPU adapter is assumed away explicitly, so the gate path is deterministic everywhere."""
    page.add_init_script("delete Navigator.prototype.gpu; delete navigator.gpu;")
    page.goto(page.poc_url)
    page.wait_for_selector("#no-webgpu", state="visible", timeout=30000)


def open_rendered_page(page):
    page.goto(page.poc_url + "?webgl=1")
    page.wait_for_function(READY, timeout=READY_TIMEOUT)
    assert page.is_hidden("#no-webgpu")
    return page.evaluate("window.__poc.state()")


def test_no_webgpu_shows_message(poc_page):
    open_gate_page(poc_page)
    assert poc_page.locator("#canvas-container canvas").count() == 0


def test_no_webgpu_path_has_no_console_errors(poc_page):
    errors = watch_console_errors(poc_page)
    open_gate_page(poc_page)
    assert errors == []


def test_webgl_init_path_has_no_console_errors(poc_page):
    errors = watch_console_errors(poc_page)
    open_rendered_page(poc_page)
    assert poc_page.locator("#canvas-container canvas").count() == 1
    assert errors == []


def test_world_is_built(poc_page):
    state = open_rendered_page(poc_page)
    assert state["buildings"] >= 1000, state
    assert state["roads"] >= 300, state
    assert state["car"] == "bulldog", state
    assert isinstance(state["gwrMatchRate"], (int, float)) and 0 <= state["gwrMatchRate"] <= 1, state
    assert state["gwrMatchRate"] > 0.5, state


def test_look_keys_switch_time_and_wetness(poc_page):
    errors = watch_console_errors(poc_page)
    open_rendered_page(poc_page)
    poc_page.keyboard.press("KeyT")
    assert poc_page.evaluate("window.__poc.state().time") == "midday"
    poc_page.keyboard.press("KeyR")
    state = poc_page.evaluate("window.__poc.state()")
    assert state["wet"] is True and state["roadWetness"] == 0.9
    # a time change keeps the wet roads wet
    poc_page.keyboard.press("KeyT")
    state = poc_page.evaluate("window.__poc.state()")
    assert state["time"] == "twilight" and state["wet"] is True and state["roadWetness"] == 0.9
    assert errors == []


@pytest.mark.parametrize("key", ["KeyW", "Space"])
def test_drive_keys_move_the_car(poc_page, key):
    # Wait for the car to arrive, not for a stretch of wall time: the loop clamps dt to 0.05 s and SwiftShader draws
    # about a frame a second, so a fixed wait only ever simulates a fraction of the driving.
    errors = watch_console_errors(poc_page)
    start = open_rendered_page(poc_page)["position"]
    poc_page.evaluate("(p) => { window.__drivenFrom = p; }", start)
    poc_page.keyboard.down(key)
    poc_page.wait_for_function(
        "() => { const p = window.__poc.state().position, s = window.__drivenFrom;"
        " return Math.hypot(p.x - s.x, p.z - s.z) > 5; }",
        timeout=300000)
    state = poc_page.evaluate("window.__poc.state()")
    poc_page.keyboard.up(key)
    assert state["speed"] > 0 and state["speedKmh"] > 0, state
    assert errors == []


def test_camera_key_cycles_the_view(poc_page):
    first = open_rendered_page(poc_page)["camera"]
    seen = [first]
    for _ in range(3):
        poc_page.keyboard.press("KeyV")
        seen.append(poc_page.evaluate("window.__poc.state().camera"))
    assert len(set(seen[:3])) == 3, seen
    assert seen[3] == first, seen
    assert poc_page.text_content("#hud-camera") == first


def test_hud_key_toggles_the_overlay(poc_page):
    open_rendered_page(poc_page)
    assert poc_page.evaluate("document.body.classList.contains('clean-view')") is False
    poc_page.keyboard.press("KeyH")
    assert poc_page.evaluate("document.body.classList.contains('clean-view')") is True


def test_facade_key_toggles_mode(poc_page):
    errors = watch_console_errors(poc_page)
    state = open_rendered_page(poc_page)
    if not state["photoCount"] > 0:
        pytest.skip("no facade photos loaded: the toggle is a no-op")
    assert state["facadeMode"] == "procedural"
    poc_page.keyboard.press("KeyF")
    assert poc_page.evaluate("window.__poc.facadeMode") == "photo"
    poc_page.keyboard.press("KeyF")
    assert poc_page.evaluate("window.__poc.facadeMode") == "procedural"
    assert errors == []


def test_spot_keys_move_the_car(poc_page):
    errors = watch_console_errors(poc_page)
    start = open_rendered_page(poc_page)["position"]
    assert poc_page.evaluate("window.__poc.spot") == "Limmatquai"
    poc_page.keyboard.press("Digit2")
    assert poc_page.evaluate("window.__poc.spot") == "Niederdorfstrasse"
    moved = poc_page.evaluate("window.__poc.state().position")
    assert abs(moved["x"] - start["x"]) + abs(moved["z"] - start["z"]) > 5, (start, moved)
    assert poc_page.evaluate("window.__poc.state().speed") == 0
    assert errors == []




def test_poc_shots(poc_page, tmp_path):
    """Look screenshots: 4 times of day dry and wet, and photo vs procedural on Limmatquai. GPU browser only; the PNGs
    are never committed."""
    if not os.environ.get("PW_CDP_ENDPOINT"):
        pytest.skip("needs the GPU browser (set PW_CDP_ENDPOINT); SwiftShader needs minutes per frame at 1080p")
    started = time.time()
    out_dir = Path(os.environ.get("POC_SHOTS_DIR") or tmp_path)
    out_dir.mkdir(parents=True, exist_ok=True)
    poc_page.set_viewport_size({"width": 1920, "height": 1080})
    open_rendered_page(poc_page)
    poc_page.wait_for_timeout(SETTLE_MS)

    shots = []
    for wet in (False, True):
        for time_id in TIMES:
            poc_page.evaluate("([t, w]) => { window.__poc.setTime(t); window.__poc.setWet(w); }", [time_id, wet])
            poc_page.wait_for_timeout(SETTLE_MS)
            shot = out_dir / f"zuerich-{time_id}-{'wet' if wet else 'dry'}.png"
            poc_page.screenshot(path=str(shot))
            shots.append(shot)
    poc_page.evaluate("() => { window.__poc.setTime('golden'); window.__poc.setWet(false); }")
    for mode in ("procedural", "photo"):
        poc_page.evaluate("(m) => window.__poc.setFacadeMode(m)", mode)
        poc_page.wait_for_timeout(SETTLE_MS)
        shot = out_dir / f"zuerich-limmatquai-{mode}.png"
        poc_page.screenshot(path=str(shot))
        shots.append(shot)

    assert len(shots) == 10
    for shot in shots:
        assert shot.stat().st_size > 0, shot
        assert shot.stat().st_mtime >= started - 1, f"{shot} was not written by this run"
