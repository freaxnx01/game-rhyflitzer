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
CHURCH_PATH = ROOT / "poc/webgpu-zuerich/data/church-index.json"
STATE = "() => window.__poc.fountainHunt.state()"
ZH_KEYS = "() => Object.keys(window.localStorage).filter((k) => k.startsWith('zh-fountains') || k.startsWith('zh-churches'))"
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
    assert page.locator("#fountain-btn").text_content() == f"⛲ 0 / {state['total']}  ⛪ 0 / 68"   # #2763: both counters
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


def churches():
    return {row[0]: row for row in json.loads(CHURCH_PATH.read_text())["churches"]}


def put_car(page, x, z, th=0):
    page.evaluate("(pose) => window.__poc.setPose(pose)", {"x": x, "z": z, "th": th})
    wait_frames(page, 3)


def test_churches_chipAndPanelCountBoth_oneSwitch(fountain_page):
    """#2763: C switches fountains and churches together; chip and panel show both counters."""
    page = fountain_page
    if not page.evaluate(STATE)["on"]:
        switch_on(page)
    state = page.evaluate(STATE)
    assert state["churches"]["total"] == len(churches()) == 68
    assert page.locator("#fountain-btn").text_content() == f"⛲ {state['found']} / {state['total']}  ⛪ 0 / 68"
    assert page.text_content("#fountain-churches") == "0 / 68"
    assert "⛪" in page.text_content("#fountain-churches-label")
    assert "⛪" in page.text_content("#fountain-list")


def box_distance(row, position):
    """Metres from the car's real position to a landmark church's box (its footprint: those have no outline)."""
    _, _, _, _, _, x0, z0, x1, z1, _ = row
    return math.hypot(max(x0 - position["x"], 0, position["x"] - x1), max(z0 - position["z"], 0, position["z"] - z1))


def test_churches_grossmuenster_foundOnceWithinTwentyFiveMetres_keptAfterReload(fountain_page):
    """The car is pushed by buildings, so the distance is measured from where it really stands (__poc.state().position)."""
    page = fountain_page
    if not page.evaluate(STATE)["on"]:
        switch_on(page)
    row = churches()["grossmuenster"]
    assert row[9] == 0   # a landmark church: its model box is the outline
    _, _, cx, cz, _, x0, z0, x1, z1, _ = row
    seen = []
    for dx, dz in [(1, 0), (-1, 0), (0, 1), (0, -1)]:
        for metres in (60, 40, 30, 22, 12):
            put_car(page, (x1 if dx > 0 else x0 if dx < 0 else cx) + dx * metres, (z1 if dz > 0 else z0 if dz < 0 else cz) + dz * metres)
            distance = box_distance(row, page.evaluate("() => window.__poc.state().position"))
            found = page.evaluate(STATE)["churches"]["found"] == 1
            seen.append((round(distance, 1), found))
            assert found == (distance <= 25) or abs(distance - 25) < 1.5, seen
            if found:
                break
        if found:
            break
    assert found, f"never came within 25 m: {seen}"
    assert any(not f and d > 25 for d, f in seen), f"no sample outside 25 m: {seen}"
    assert page.text_content("#fountain-toast") == "⛪ Grossmünster"
    put_car(page, cx, cz)
    assert page.evaluate(STATE)["churches"]["found"] == 1, "a church counts once"
    assert json.loads(page.evaluate("() => localStorage.getItem('zh-churches')")) == ["grossmuenster"]
    page.reload()
    page.wait_for_function(READY, timeout=READY_TIMEOUT)
    page.wait_for_function("() => window.__poc.fountainHunt.state().on === true", timeout=60000)
    assert page.evaluate(STATE)["churches"]["found"] == 1


def test_churches_rotatedChurch_measuredFromItsOutline(fountain_page):
    """A church with a footprint: found 20 m from the outline, even where that is 30+ m from its box corner."""
    page = fountain_page
    if not page.evaluate(STATE)["on"]:
        switch_on(page)
    rows = [row for row in churches().values() if row[9]]
    ring = rows[0][9]
    before = page.evaluate(STATE)["churches"]["found"]
    # the midpoint of the first edge, pushed 15 m outwards from the church's centre
    mx, mz = (ring[0] + ring[2]) / 2, (ring[1] + ring[3]) / 2
    norm = max(1e-9, ((mx - rows[0][2]) ** 2 + (mz - rows[0][3]) ** 2) ** 0.5)
    put_car(page, mx + 15 * (mx - rows[0][2]) / norm, mz + 15 * (mz - rows[0][3]) / norm)
    assert page.evaluate(STATE)["churches"]["found"] == before + 1


def test_churches_flying_findsNothing(fountain_page):
    page = fountain_page
    if not page.evaluate(STATE)["on"]:
        switch_on(page)
    before = page.evaluate(STATE)["churches"]["found"]
    row = [r for r in churches().values() if r[0] not in json.loads(page.evaluate("() => localStorage.getItem('zh-churches')") or "[]")][0]
    page.keyboard.press("KeyF")
    put_car(page, row[2], row[3])
    assert page.evaluate(STATE)["churches"]["found"] == before
    page.keyboard.press("KeyF")
    page.evaluate("() => window.__poc.reset()")
    assert page.evaluate(ZH_KEYS) == []
