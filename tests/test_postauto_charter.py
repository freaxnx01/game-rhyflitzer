"""#758: the __mm.charter hook puts a special Postauto run (Sonderfahrt) on the road and follows it to the Plattform.
The drive is waited out in stepped mode (__mm.stepped + __mm.tick, #875): the fleet clock then runs on sim time and
stays in lockstep with the bus on any renderer. A passive wait would need the frames to keep up with a 30x wall
clock -- on a slow renderer the clock runs ahead, the trip's window closes and the bus is re-placed away before it
ever arrives. Slow (Playwright): run in the foreground."""
import math
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).parents[1]
TT = ROOT / "data" / "timetable_hochrhein.json"
CHARTER = (ROOT / "marketing" / "youtube" / "postauto-suedspange.json").read_text(encoding="utf-8")
needs_data = pytest.mark.skipif(not TT.exists(), reason="run the #682 timetable cut first")
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]


def open_at(p, server, patime, pasp=None):
    b = p.chromium.launch(args=ARGS)
    page = b.new_page(viewport={"width": 1280, "height": 720}, locale="en-US")
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    query = f"patime={patime}" + (f"&pasp={pasp}" if pasp else "")
    page.goto(f"{server}/index.html?{query}")
    page.wait_for_function("() => window.__mm && window.__mm.sim && window.__mm.postauto && window.__mm.postauto().ready", timeout=240000)
    return b, page, errors


# tick the stepped game until the JS predicate holds, exiting on the tick it turns true; False when the ticks ran out
def tick_until(page, pred, batches, per_batch=120):
    js = f"(n) => {{ for (let i = 0; i < n; i++) {{ __mm.tick(1 / 60); if ({pred}) return true; }} return false; }}"
    for _ in range(batches):
        if page.evaluate(js, per_batch):
            return True
    return False


@needs_data
def test_charter_runs_to_the_plattform_with_the_follow_cam(server):
    with sync_playwright() as p:
        b, page, errors = open_at(p, server, "10:00", pasp=30)
        page.click("#startbtn")
        page.wait_for_function("() => document.getElementById('overlay').hidden")
        bad = page.evaluate("() => __mm.charter.start('{nope')")
        assert bad["ok"] is False
        r = page.evaluate("(t) => __mm.charter.start(t)", CHARTER)
        assert r["ok"] and r["key"].startswith("charter-suedspange:") and 2000 < r["len"] < 2800 and r["hold"] == 6
        r2 = page.evaluate("(t) => __mm.charter.start(t)", CHARTER)   # a second start replaces the first
        page.evaluate("() => __mm.stepped(true)")
        try:
            assert tick_until(page, "(() => { const s = __mm.charter.state(); return s.present && s.model === 'ready'; })()", 2), "the charter bus never appeared"
            keys = page.evaluate("() => __mm.postauto().buses.map(x => x.key).filter(k => k.startsWith('charter-'))")
            assert keys == [r2["key"]]
            assert page.evaluate("() => __mm.charter.follow()") is True
            assert tick_until(page, "(() => __mm.charter.state().arrived)()", 5), "the charter bus never arrived"
            st = page.evaluate("() => __mm.charter.state()")
            bus = page.evaluate("(k) => __mm.postauto().buses.find(x => x.key === k)", st["key"])
        finally:
            page.evaluate("() => __mm.stepped(false)")
        assert st["follow"] == st["key"]
        assert math.hypot(bus["x"] - 304.8, bus["z"] - 427.1) < 70   # at the Plattform
        assert not errors
        b.close()
