"""#1327: no road-end disc at an A3 road-deck end hangs below that deck (grey slabs floated on the hill near Stein).
Slow (Playwright): run in the foreground."""
import math
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).parents[1]
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
pytestmark = pytest.mark.skipif(not (ROOT / "data" / "world_hochrhein.json").exists(), reason="no world file")
ENDS = [(4988494, (947.7, 983.5)), (4988494, (1029.1, 1002.3)), (4988504, (1056.2, 998.8)), (4988504, (984.7, 978.8))]

OTHER = {(947.7, 983.5): (1029.1, 1002.3), (1029.1, 1002.3): (947.7, 983.5), (1056.2, 998.8): (984.7, 978.8), (984.7, 978.8): (1056.2, 998.8)}


def test_no_road_disc_hangs_below_the_a3_deck_ends(server):
    with sync_playwright() as p:
        b = p.chromium.launch(args=ARGS); page = b.new_page()
        errors = []; page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(f"{server}/index.html")
        page.wait_for_selector("#mmhstatus.real", timeout=600000)
        page.wait_for_function("() => window.__mm && window.__mm.deckEndDiscDrops && window.__mm.profiled", timeout=600000)
        rows = page.evaluate("() => window.__mm.deckEndDiscDrops()")
        steps = page.evaluate("""(ends) => ends.map(([a, z, ox, oz]) => { const L = Math.hypot(ox - a, oz - z), ux = (ox - a) / L, uz = (oz - z) / L;
          const h = [-3, -2, -1, -0.5, 0, 0.5, 1, 2, 3].map((s) => window.__mm.ground(a + ux * s, z + uz * s, 1e4));
          return Math.max(...h.slice(1).map((v, i) => Math.abs(v - h[i]))); })""", [[x, z, *OTHER[(x, z)]] for _, (x, z) in ENDS]); b.close()
    assert errors == [], errors
    for (wid, (x, z)), step in zip(ENDS, steps):
        assert step <= 0.3, (wid, (x, z), step)   # skipping the disc leaves no step or gap in the surface where the bank road meets the deck
        r = next(r for r in rows if r["id"] == wid and math.hypot(r["end"][0] - x, r["end"][1] - z) < 0.5)
        print("\n#1327 deck", wid, (x, z), "disc vertices under the deck", r["n"], "max drop", round(r["drop"], 2))
        assert r["drop"] <= 0.5, r   # was ~6 m on main: half the disc reaches back under the deck and drops to the slope
