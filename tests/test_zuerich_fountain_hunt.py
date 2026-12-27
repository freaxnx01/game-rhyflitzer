"""#2686: the Brunnen-Sammler fountain hunt -- C (or a tap on the chip) switches it on and off (default off, remembered),
driving a car's centre within 5 m of a fountain's finds it, and nothing is found while flying, during a patrol or during a
scripted `__poc.drive` run. Runs on both backends.

Slow (Playwright): run in the foreground. With PW_CDP_ENDPOINT set, tests/conftest.py makes `chromium.launch` connect
to the GPU browser (#304); without it a local SwiftShader launch is blocked, and the WebGPU page is skipped (poc_backends refuses a fallback adapter).
"""
import json
import math
import os
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

import poc_backends

ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
READY = "() => window.__poc?.ready === true"
READY_TIMEOUT = 180000
SETTLE_MS = 2500
ROOT = Path(__file__).resolve().parents[1]
INDEX_PATH = ROOT / "poc/webgpu-zuerich/data/fountain-index.json"
STATE = "() => window.__poc.fountainHunt.state()"
ZH_KEYS = "() => Object.keys(window.localStorage).filter((k) => k.startsWith('zh-fountains'))"
LOCAL_GPU_CHECKS = "PW_GPU_LOCAL_CHECKS"


@pytest.fixture(scope="module", params=poc_backends.BACKENDS)
def fountain_page(request, server):
    backend = request.param
    if backend == "webgpu" and not os.environ.get("PW_CDP_ENDPOINT"):
        pytest.skip("the WebGPU path needs the GPU browser (set PW_CDP_ENDPOINT)")
    if backend == "webgpu" and os.environ.get(LOCAL_GPU_CHECKS) != "1":
        pytest.skip(f"the WebGPU path is a hardware-bound check: runs only with {LOCAL_GPU_CHECKS}=1 (local GPU browser), not on CI runners")
    with sync_playwright() as p:
        browser = p.chromium.launch(args=ARGS)
        context = browser.new_context(viewport={"width": 1024, "height": 640})
        if backend == "webgpu":
            poc_backends.route_repo(context, ROOT)
        page = context.new_page()
        page.backend = backend
        page.goto(poc_backends.page_url(backend, server))
        page.wait_for_function(READY, timeout=READY_TIMEOUT)
        problem = poc_backends.ready_problem(page, backend, os.environ)
        if problem:
            pytest.fail(problem, pytrace=False)
        page.wait_for_timeout(SETTLE_MS)   # let the start tiles, the first frames and hunt.restore() settle
        yield page
        context.close()
        browser.close()


def wait_frames(page, count, timeout=60000):
    frames = page.evaluate("window.__poc.frames")
    page.wait_for_function(f"(n) => window.__poc.frames > n + {count}", arg=frames, timeout=timeout)


def switch_on(page):
    """C, then the wait for the mode: the first press loads fountain-index.json before the mode goes on."""
    page.keyboard.press("KeyC")
    page.wait_for_function("() => window.__poc.fountainHunt.state().on === true", timeout=60000)


def test_fountains_defaultOff_keyToggles(fountain_page):
    page = fountain_page
    assert page.evaluate(STATE)["on"] is False
    assert page.evaluate(ZH_KEYS) == []
    switch_on(page)
    state = page.evaluate(STATE)
    assert state["total"] == len(json.loads(INDEX_PATH.read_text())["fountains"])
    assert page.locator("#fountain-btn").text_content().endswith(f"/ {state['total']}")
    assert page.is_visible("#fountain-panel")
    page.keyboard.press("KeyC")   # leave the mode as the test found it
    assert page.evaluate(STATE)["on"] is False


def test_fountains_beamNextToOne_isFound(fountain_page):
    page = fountain_page
    if not page.evaluate(STATE)["on"]:
        switch_on(page)
    car = page.evaluate("() => window.__poc.state().position")
    rows = json.loads(INDEX_PATH.read_text())["fountains"]
    rows.sort(key=lambda row: math.hypot(row[1] - car["x"], row[2] - car["z"]))
    found = False
    for number, x, z, *_ in rows[:5]:
        page.evaluate("(pose) => window.__poc.setPose(pose)", {"x": x + 3.5, "z": z, "th": 0})
        wait_frames(page, 3)
        if page.evaluate(STATE)["found"] >= 1:
            found = True
            break
    assert found, "none of the 5 nearest fountains was found"
    assert page.text_content("#fountain-toast") != ""
    zh_keys = page.evaluate(ZH_KEYS)
    assert "zh-fountains" in zh_keys
    page.evaluate("() => window.__poc.reset()")
    assert page.evaluate(STATE)["found"] == 0
    assert page.evaluate(ZH_KEYS) == []


def test_fountains_flying_findsNothing(fountain_page):
    page = fountain_page
    if not page.evaluate(STATE)["on"]:
        page.evaluate("() => window.__poc.fountainHunt.toggle()")
    before = page.evaluate(STATE)["found"]
    row = json.loads(INDEX_PATH.read_text())["fountains"][0]
    page.keyboard.press("KeyF")   # flying
    page.evaluate("(pose) => window.__poc.setPose(pose)", {"x": row[1], "z": row[2], "th": 0})
    wait_frames(page, 3)
    assert page.evaluate(STATE)["found"] == before
    page.keyboard.press("KeyF")   # leave the mode as the test found it
    page.evaluate("() => window.__poc.reset()")
