"""#1272: the A3 crosses the Zürcherstrasse near Stein on two one-way decks (w4985551, w4988444) that swissTLM3D measures at
24.6-25.7 m, while the carriageways' profiles leave them 2-3 m lower. Pinned to those, every deck end bent down 2-3 m and the
two carriageways stood up to 3 m apart. Now the decks keep their measured height and the bank roads ramp up to them.
Slow (Playwright): run in the foreground."""
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).parents[1]
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
pytestmark = pytest.mark.skipif(not (ROOT / "data" / "world_hochrhein.json").exists(), reason="no world file")
# the two deck axes, extended past their ends onto the bank roads: [x, driven height] every 5 m on each
SIDES = """() => {
  const A = [[-656.7, 1076.1], [-580.6, 1055.5]], B = [[-677.6, 1069.1], [-605.8, 1050.5]], out = { a: [], b: [] };
  const at = (P, x) => { const t = (x - P[0][0]) / (P[1][0] - P[0][0]); return [x, P[0][1] + t * (P[1][1] - P[0][1])]; };
  for (let x = -700; x <= -570; x += 5) for (const [k, P] of [['a', A], ['b', B]]) { const [px, pz] = at(P, x); out[k].push([x, window.__mm.ground(px, pz, 40)]); }
  return out;
}"""


def test_a3_runs_smooth_and_level_over_the_zuercherstrasse(server):
    with sync_playwright() as p:
        b = p.chromium.launch(args=ARGS); page = b.new_page()
        errors = []; page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(f"{server}/index.html")
        page.wait_for_selector("#mmhstatus.real", timeout=600000)
        page.wait_for_function("() => window.__mm && window.__mm.ground && window.__mm.profiled", timeout=600000)
        s = page.evaluate(SIDES); b.close()
    assert errors == [], errors
    a, bb = [h for _, h in s["a"]], [h for _, h in s["b"]]
    apart = max(abs(x - y) for x, y in zip(a, bb))
    step = max(abs(q - p) for hs in (a, bb) for p, q in zip(hs, hs[1:]))
    print("\n#1272 carriageways apart", round(apart, 2), "largest 5 m step", round(step, 2))
    assert apart <= 0.6     # was 3.27 on main (a deck end bent down 3 m beside the other deck)
    assert step <= 0.6      # was 1.69 on main (the dips at the deck ends)
    assert min(a + bb) >= 23.5, min(a + bb)   # the measured deck is 24.6-25.7 m; its ends sat at 22-23 m


def test_debug_panel_jumps_to_every_crossing_spot(server):
    """The Ctrl+D 'Crossings' row lists the A3 bridge spots; each lands on a road at its deck, not on the road under it."""
    with sync_playwright() as p:
        b = p.chromium.launch(args=ARGS); page = b.new_page()
        errors = []; page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(f"{server}/index.html?debug")
        page.wait_for_selector("#mmhstatus.real", timeout=600000)
        page.wait_for_function("() => window.__mm && window.__mm.crossingSpots && window.__mm.profiled", timeout=600000)
        spots = page.evaluate("() => window.__mm.crossingSpots()")
        options = page.eval_on_selector_all("#debugspotsel option", "os => os.length")
        b.close()
    assert errors == [], errors
    assert len(spots) == 9 and options == 9, (len(spots), options)
    stein = {s["name"]: s for s in spots}
    assert all(abs(stein[k]["x"] - x) < 60 for k, x in (("dbgSpotA3SteinE", -696), ("dbgSpotA3SteinW", -567))), stein
