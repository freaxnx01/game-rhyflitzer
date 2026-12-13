"""#1141: the Hauptstrasse Stein/Münchwilen knot. The rail decks over the road (fixed by #1151) and the road's own bridge
over the Laufenburg line (w49207822), which keeps its swissTLM3D height while its bank roads ramp up to it."""
import math
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).parents[1]
WORLD = ROOT / "data" / "world_hochrhein.json"
MMH = ROOT / "data" / "terrain_hochrhein.mmh"
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
needs_world = pytest.mark.skipif(not (WORLD.exists() and MMH.exists()), reason="run pipeline/osm.py build and terrain.py first")

BRIDGE = 49207822                      # Hauptstrasse over the Laufenburg line
TLM_ENDS = (29.37, 29.31)              # swissTLM3D deck height at the west / east end
WEST_BANK = [(-288.0, 1045.0), (-304.0, 1041.0), (-322.0, 1037.0), (-338.0, 1036.0)]   # w36801043, from the deck end outwards
EAST_BANK = [(-262.0, 1056.0), (-240.0, 1067.0), (-178.0, 1120.0)]                     # w49207823, then w653943243
RAIL_DECKS = (-212.0, 1090.0)          # the two rail decks over the Hauptstrasse
UNDER = (-281.1, 1048.5)               # the Laufenburg line under w49207822
MAX_GRADE, STEP, REACH = 0.08, 2.0, 24.0


def walk(pts, step, reach):
    """Points every `step` m along the polyline `pts`, from its first point up to `reach` m."""
    out, s = [], 0.0
    while s <= reach + 1e-6:
        left = s
        for (x0, z0), (x1, z1) in zip(pts, pts[1:]):
            seg = math.hypot(x1 - x0, z1 - z0)
            if left <= seg:
                out.append((x0 + (x1 - x0) * left / seg, z0 + (z1 - z0) * left / seg))
                break
            left -= seg
        s += step
    return out


@pytest.fixture(scope="module")
def knot(server):
    with sync_playwright() as p:
        b = p.chromium.launch(args=ARGS); page = b.new_page(viewport={"width": 480, "height": 270})
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(f"{server}/index.html")
        page.wait_for_selector("#mmhstatus.real", timeout=240000)
        page.wait_for_function("() => window.__mm && window.__mm.crossings && window.__mm.place", timeout=240000)
        page.click("#startbtn", timeout=180000)
        deck = page.evaluate(f"() => window.__mm.tlmDecks().find(d => d.id === {BRIDGE})")
        banks = {}
        for name, pts in (("west", WEST_BANK), ("east", EAST_BANK)):
            banks[name] = [page.evaluate(f"() => window.__mm.ground({x}, {z}, 1e4)") for x, z in walk(pts, STEP, REACH)]
        out = {
            "deck": deck, "banks": banks,
            "rail_decks": page.evaluate(f"() => window.__mm.crossings().filter(c => Math.hypot(c.x - ({RAIL_DECKS[0]}), c.z - {RAIL_DECKS[1]}) < 15)"),
            "over_rail": page.evaluate(f"() => window.__mm.ground({UNDER[0]}, {UNDER[1]}, 1e4)"),
            "rail": page.evaluate(f"() => window.__mm.rayHits({UNDER[0]}, {UNDER[1]}).rail"),
        }
        b.close()
    assert errors == [], errors
    return out


@needs_world
def test_bridge_over_the_laufenburg_line_keeps_its_tlm_height(knot):
    d = knot["deck"]
    assert d is not None, "w49207822 is no TLM deck"
    assert abs(d["h0"] - TLM_ENDS[0]) <= 0.1 and abs(d["h1"] - TLM_ENDS[1]) <= 0.1, (d["h0"], d["h1"])


@needs_world
def test_bank_roads_ramp_to_the_deck(knot):
    d = knot["deck"]
    for name, end in (("west", d["h0"]), ("east", d["h1"])):
        ys = knot["banks"][name]
        assert abs(ys[0] - end) <= 0.1, (name, ys[0], end)
        grades = [abs(b - a) / STEP for a, b in zip(ys, ys[1:])]
        print(name, [round(y, 2) for y in ys], "max grade", round(max(grades), 3))
        assert max(grades) <= MAX_GRADE, (name, [round(y, 2) for y in ys])


@needs_world
def test_rail_decks_over_the_hauptstrasse_keep_headroom(knot):
    xs = knot["rail_decks"]
    assert len(xs) == 2, xs
    for c in xs:
        road = c["deck"] - 1.2 - c["clearance"]
        assert c["clearance"] >= 4.45, c
        assert c["tlmRoad"] is not None and abs(road - c["tlmRoad"]) <= 0.5, (road, c["tlmRoad"])


@needs_world
def test_laufenburg_line_clears_the_bridge(knot):
    assert knot["rail"] is not None, "no rail under w49207822"
    assert knot["over_rail"] - knot["rail"] >= 4.0, (knot["over_rail"], knot["rail"])
