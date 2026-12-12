"""#758: the charter hook -- a special Postauto run (Sonderfahrt) along the Südspange to the Plattform
Sisslerfeld, with the F3 chase cam on it. Slow (Playwright): run in the foreground.

Driven in stepped mode (#875) like scripts/postauto_video.py, at the ?pasp= factor the renderer does not use:
in real time the fleet clock would race a headless renderer that draws about one frame a second, while the bus
only advances the clamped frame dt -- it would still be in Sisseln when its trip's window closes. One step then
carries STEP x PASP seconds of the run, so the whole 2.36 km fits into a few hundred frames.
"""
import math
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).parents[1]
TT = ROOT / "data" / "timetable_hochrhein.json"
CHARTER = (ROOT / "marketing" / "youtube" / "postauto-suedspange.json").read_text(encoding="utf-8")
PLATTFORM = (304.8, 427.1)   # the landmark anchor the run ends at (data/world_hochrhein.json)
needs_data = pytest.mark.skipif(not TT.exists(), reason="run the #682 timetable cut first")
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]

STEP = 0.1     # seconds per step: the most __mm.tick takes (simclock.js MAX_STEP_S)
PASP = 30      # the fleet clock's factor, so one step is 3 s of the bus's run
BATCH = 10     # steps per round trip to the page
SPAWN_STEPS = 300    # until the bus stands at the DSM stop with its model loaded (90 s of fleet time)
ARRIVE_STEPS = 400   # until it stands at the Plattform (1200 s of fleet time for a 2.36 km run)


def open_at(p, server, patime, pasp=None):
    b = p.chromium.launch(args=ARGS)
    page = b.new_page(viewport={"width": 960, "height": 540}, locale="en-US")
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    query = f"patime={patime}" + (f"&pasp={pasp}" if pasp else "")
    page.goto(f"{server}/index.html?{query}")
    page.wait_for_function("() => window.__mm && window.__mm.sim && window.__mm.postauto && window.__mm.postauto().ready", timeout=240000)
    return b, page, errors


def step_until(page, condition, max_steps):
    """Step the frozen game until the JS condition holds. Returns the steps it took, or None when it never did."""
    for stepped in range(0, max_steps + BATCH, BATCH):
        if page.evaluate(f"() => !!({condition})"):
            return stepped
        page.evaluate("([n, dt]) => { for (let i = 0; i < n; i++) __mm.tick(dt); }", [BATCH, STEP])
    return None


@needs_data
def test_charter_runs_to_the_plattform_with_the_follow_cam(server):
    with sync_playwright() as p:
        b, page, errors = open_at(p, server, "10:00", pasp=PASP)
        page.click("#startbtn")
        page.wait_for_function("() => document.getElementById('overlay').hidden")
        # inert until it is called: the timetable alone is on the road, and nothing is followed
        before = page.evaluate("() => ({ ...__mm.postauto(), charter: __mm.charter.state() })")
        assert [x for x in before["buses"] if str(x["route"]).startswith("charter-")] == []   # a real route id is a number
        assert before["follow"] is None and before["charter"]["present"] is False
        bad = page.evaluate("() => __mm.charter.start('{nope')")
        assert bad["ok"] is False and bad["error"]
        page.evaluate("() => __mm.stepped(true)")
        r = page.evaluate("(t) => __mm.charter.start(t)", CHARTER)
        assert r["ok"] and r["key"].startswith("charter-suedspange:") and 2000 < r["len"] < 2800 and r["hold"] == 6
        r2 = page.evaluate("(t) => __mm.charter.start(t)", CHARTER)   # a second start replaces the first
        assert r2["ok"]
        assert step_until(page, "__mm.charter.state().present && __mm.charter.state().model === 'ready'", SPAWN_STEPS) is not None
        keys = page.evaluate("() => __mm.postauto().buses.map(x => x.key).filter(k => k.startsWith('charter-'))")
        assert keys == [r2["key"]]
        assert page.evaluate("() => __mm.charter.follow()") is True
        assert step_until(page, "__mm.charter.state().arrived", ARRIVE_STEPS) is not None
        st = page.evaluate("() => __mm.charter.state()")
        bus = page.evaluate("(k) => __mm.postauto().buses.find(x => x.key === k)", st["key"])
        assert st["follow"] == st["key"]
        assert math.hypot(bus["x"] - PLATTFORM[0], bus["z"] - PLATTFORM[1]) < 70   # at the Plattform
        assert bus["line"] == "133" and bus["to"] == "Plattform Sisslerfeld"
        # the chase cam rides behind that bus (#707), not behind the parked car
        cam = page.evaluate("() => ({ pos: __mm.debug().pos, d: __mm.cam().d })")
        assert math.hypot(cam["pos"]["x"] + cam["d"][0] - bus["x"], cam["pos"]["z"] + cam["d"][2] - bus["z"]) < 30
        page.evaluate("() => __mm.stepped(false)")
        assert not errors
        b.close()
