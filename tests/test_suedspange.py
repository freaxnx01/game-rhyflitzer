"""#42: Südspange — cutting, underpass under the DSM tracks, signs, HUD. Slow (Playwright): run in the foreground."""
import json
import math
import sys
from pathlib import Path

import pytest
from playwright.sync_api import TimeoutError as PlaywrightTimeout
from playwright.sync_api import sync_playwright

from test_street_labels import ARGS, WORLD, needs_world

sys.path.insert(0, str(Path(__file__).parents[1] / "pipeline"))
import world_extra_roads  # noqa: E402

STANDIN = [[1330.0, 576.0], [1240.0, 574.0], [1092.0, 573.0]]       # t: 0, 90.0, 238.0
GRADE = {"pts": STANDIN, "hw": 9.5, "ctl": [[0, 0], [90.0, 6.5], [238.0, 0]]}


def open_page(p, server, world=None):
    """The real terrain, not the flat fallback: the grade is sized on the uncut mesh, so wait for the .mmh first."""
    b = p.chromium.launch(args=ARGS); page = b.new_page(viewport={"width": 640, "height": 360})
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    if world is not None:
        body = json.dumps(world, ensure_ascii=False)
        page.route("**/data/world_hochrhein.json", lambda r: r.fulfill(status=200, content_type="application/json", body=body))
    page.goto(f"{server}/index.html")
    page.wait_for_selector("#mmhstatus.real", timeout=240000)
    page.wait_for_function("() => window.__mm && window.__mm.hud && document.querySelector('#worldstatus')?.textContent", timeout=240000)
    page.errors = errors
    return b, page


def standin_world():
    w = json.loads(WORLD.read_text(encoding="utf-8"))
    w["roads"] = [r for r in w["roads"] if r["id"] > -42000]           # works before and after the rebuild
    w["roads"].append({"id": -42001, "n": "Südspange", "cls": "tertiary", "w": 8.0, "mark": "centre", "bridge": False,
                       "layer": 0, "pts": STANDIN})
    w["grades"] = [GRADE]
    w["rail"], w["railBridges"] = world_extra_roads.deck_rail(w["grades"], w["rail"], w.get("railBridges", []))
    return w


@needs_world
def test_standin_underpass(server):
    with sync_playwright() as p:
        br, page = open_page(p, server, world=standin_world())
        page.wait_for_function("() => window.__mm.crossings && window.__mm.gradeAt", timeout=240000)
        at = page.evaluate("() => window.__mm.gradeAt(1240, 574)")
        xs = page.evaluate("() => window.__mm.crossings()")
        through = page.evaluate("() => window.__mm.sim(1300, 575.3, Math.PI, 12, 10)")
        grass = page.evaluate("() => window.__mm.grassOverRoad(100, 'Südspange')")
        errors = page.errors
        br.close()
    assert errors == [], errors
    assert abs(at["mesh"] - at["terrain"] - 6.5) < 0.3, at                       # the cut under the tracks
    assert at["profile"] is not None and abs(at["terrain"] - at["profile"]) < 0.3, at
    here = [c for c in xs if c["road"] == "Südspange"]
    print(json.dumps({"at": at, "here": here, "through": through, "grass": grass}, indent=1))
    assert len(here) >= 5, xs                                                     # five DSM spurs, all decks now
    assert all(c["clearance"] >= 4.45 and c["railGap"] < 0.3 for c in here), here
    assert through["x"] < 1150 and through["speed"] > 5 and not through["bridge"], through
    assert grass["done"] > 0 and grass["bad"] == 0, grass


SIGNS = {"tBo": {"x": 1300.0, "z": 582.0, "kind": "baustelle", "h": None, "rot": 3.1},
         "tFo": {"x": 1200.0, "z": 581.0, "kind": "fahrverbot", "h": None, "rot": 0.0}}


@needs_world
def test_standin_signs(server):
    w = standin_world()
    w["anchors"]["landmarks"] = {k: v for k, v in w["anchors"]["landmarks"].items() if v["kind"] not in ("baustelle", "fahrverbot")}
    w["anchors"]["landmarks"].update(SIGNS)
    with sync_playwright() as p:
        br, page = open_page(p, server, world=w)
        page.wait_for_function("() => window.__mm.roadSigns", timeout=240000)
        signs = page.evaluate("() => window.__mm.roadSigns()")
        on_road = page.evaluate("() => { window.__mm.place(1300, 582); return window.__mm.roadDist(); }")
        errors = page.errors
        br.close()
    assert errors == [], errors
    assert sorted(s["kind"] for s in signs) == ["baustelle", "fahrverbot"], signs
    assert on_road > 0, on_road                                          # beside the road, not on it


def real_world():
    w = json.loads(WORLD.read_text(encoding="utf-8")) if WORLD.exists() else {}
    return w if any(r["id"] == -42001 for r in w.get("roads", [])) else None


needs_suedspange = pytest.mark.skipif(real_world() is None, reason="world predates #42: rebuild it (plan Task 9)")


def midpoint(w, rid):
    a, b = max(((a, b) for r in w["roads"] if r["id"] == rid for a, b in zip(r["pts"], r["pts"][1:])), key=lambda s: math.dist(*s))
    return (a[0] + b[0]) / 2, (a[1] + b[1]) / 2


EXPECTED_NAMES = {-42001: "Südspange", -42003: "Südspange", -42004: "Geuerenstrasse", -42005: "Zufahrt Freiverlad"}


@needs_suedspange
def test_real_route_names_ground_and_underpass(server):
    """The ground is sampled the way the car meets it, from just above the previous sample every 2 m: from the sky it
    would land on the rail decks over the underpass."""
    w = real_world()
    pts = [r["pts"] for r in w["roads"] if r["id"] in (-42001, -42003, -42004, -42005)]
    with sync_playwright() as p:
        br, page = open_page(p, server)
        page.wait_for_function("() => window.__mm.crossings && window.__mm.gradeAt && window.__mm.roadSigns", timeout=240000)
        names = {}
        for rid, want in EXPECTED_NAMES.items():
            x, z = midpoint(w, rid)
            page.evaluate(f"() => window.__mm.place({x}, {z})")
            try:                                                           # the HUD catches up a few frames later
                page.wait_for_function(f"() => window.__mm.hud().road === {json.dumps(want)}", timeout=60000)
            except PlaywrightTimeout:
                pass
            names[rid] = page.evaluate("() => window.__mm.hud().road")
        steps = page.evaluate("""(lines) => { let worst = 0; for (const pts of lines) { let prev = null;
            for (let i = 0; i < pts.length - 1; i++) { const [ax, az] = pts[i], [bx, bz] = pts[i + 1], n = Math.ceil(Math.hypot(bx - ax, bz - az) / 2);
              for (let k = 0; k <= n; k++) { const x = ax + (bx - ax) * k / n, z = az + (bz - az) * k / n, g = window.__mm.ground(x, z, prev === null ? 1e4 : prev + 1);
                if (prev !== null) worst = Math.max(worst, Math.abs(g - prev)); prev = g; } } } return worst; }""", pts)
        at = page.evaluate("() => window.__mm.gradeAt(1240, 574)")
        xs = page.evaluate("() => window.__mm.crossings()")
        through = page.evaluate("() => window.__mm.sim(1300, 575.9, Math.PI + 0.026, 12, 10)")
        grass = page.evaluate("() => window.__mm.grassOverRoad(100, 'Südspange')")
        signs = page.evaluate("() => window.__mm.roadSigns()")
        errors = page.errors
        br.close()
    here = [c for c in xs if c["road"] == "Südspange"]
    print(json.dumps({"names": names, "steps": steps, "at": at, "here": here, "through": through, "grass": grass, "signs": signs}, indent=1))
    assert errors == [], errors
    assert names == EXPECTED_NAMES, names
    assert steps < 0.6, steps
    assert abs(at["mesh"] - at["terrain"] - 6.5) < 0.3, at
    assert len(here) >= 5 and all(c["clearance"] >= 4.45 and c["railGap"] < 0.3 for c in here), here
    assert through["x"] < 1150 and through["speed"] > 5 and not through["bridge"], through
    assert grass["done"] > 0 and grass["bad"] == 0, grass
    assert sorted(s["kind"] for s in signs) == ["baustelle", "baustelle", "fahrverbot", "fahrverbot"], signs


@needs_suedspange
def test_grass_probe_reads_the_time_layer(server):
    """#1253: the Südspange is a modern road, drawn in the time layer. The probe finds it whatever layer is shown: the
    main menu's tour can switch to 1952 while a test probes. The unfiltered run takes the smoke test's own sample
    (test_grass_and_fields_stay_below_the_road, red on main as #1292), so the PR also shows what the widened mesh set
    does over the full map, not only over the Südspange."""
    with sync_playwright() as p:
        br, page = open_page(p, server)
        page.wait_for_function("() => window.__mm.sim && window.__mm.era && window.__mm.grassOverRoad", timeout=240000)
        page.click("#startbtn", timeout=180000)
        today = page.evaluate("() => window.__mm.grassOverRoad(100, 'Südspange')")
        full = page.evaluate("() => window.__mm.grassOverRoad(10)")   # before the era toggle: today's world, like the smoke test
        page.keyboard.press("Control+y")
        page.wait_for_function("() => window.__mm.era().on", timeout=60000)
        past = page.evaluate("() => window.__mm.grassOverRoad(100, 'Südspange')")
        errors = page.errors
        br.close()
    print(full)
    assert errors == [], errors
    assert today["done"] >= 60 and today["bad"] == 0, today   # measured 66 of 66 on 2026-12-22, grass 3.5 cm or more below
    assert past["done"] == today["done"] and past["bad"] == 0, past
    # the smoke test's [osm] sample, measured with the widened set on 2026-12-22 (run 51197495369): 3,995 of 3,999 done,
    # 1,383 of the probes on modern roads the MESH-only set never reached, bad only at an unnamed non-modern road
    # (-2183, -537; 1.9 cm over) and Leimatt (-3747, 945; 1.0 cm over, the design doc's spot). That test is red on
    # main at 6 bad and 0.258 m worst (#1292), so the widened scan leaves it no redder -- whatever still fails it is
    # #1292's to clear. The fence fails only on a third spot or a worse one; clearing the two known ones keeps it green.
    assert full["done"] >= 2000 and full["bad"] <= 2 and full["worst"] < 0.03, full
