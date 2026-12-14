"""#1420: west of Stein-Säckingen station the twin rail decks over the Hauptstrasse got a pointed ridge on their approach
rails and a cliff in the ground east of the decks. One page load (the raycasts are slow under SwiftShader): every 2 m
along both tracks, the deck ends, the ground between the tracks and the two road crossings under the decks."""
import math
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).parents[1]
WORLD = ROOT / "data" / "world_hochrhein.json"
MMH = ROOT / "data" / "terrain_hochrhein.mmh"
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
needs_world = pytest.mark.skipif(not (WORLD.exists() and MMH.exists()), reason="run pipeline/osm.py build and terrain.py first")
SITE = (-212, 1090)      # the middle of the twin decks
# both tracks, station to west: the east approaches (L.rail 109/110), the decks, the west approaches (L.rail 16/20)
SOUTH = [[-156.2, 1098.3], [-176.9, 1093.6], [-198.0, 1090.1], [-212.2, 1088.3], [-230.1, 1086.6], [-251.1, 1085.4], [-266.5, 1085.3]]
NORTH = [[-157.3, 1102.0], [-177.3, 1097.6], [-195.4, 1094.2], [-210.8, 1092.2], [-227.0, 1090.7], [-252.0, 1089.3], [-266.1, 1089.3]]
HOLLOW = (27.91, 27.92)   # TLM: the Hauptstrasse under the decks (tlmUnder of the two decks)


def along(pts, step=2.0):
    """[x, z] every `step` m along the polyline, both ends included."""
    out, walked, nxt = [tuple(pts[0])], 0.0, step
    for (x0, z0), (x1, z1) in zip(pts, pts[1:]):
        seg = math.hypot(x1 - x0, z1 - z0)
        while nxt <= walked + seg + 1e-9:
            t = (nxt - walked) / seg
            out.append((x0 + (x1 - x0) * t, z0 + (z1 - z0) * t))
            nxt += step
        walked += seg
    out.append(tuple(pts[-1]))
    return out


def nearest(pts, x, z):
    """(distance, arc length) of the polyline's closest point -- world.js nearestOnPolyline."""
    best_d, best_t, acc = math.inf, 0.0, 0.0
    for (ax, az), (bx, bz) in zip(pts, pts[1:]):
        dx, dz = bx - ax, bz - az
        l2 = dx * dx + dz * dz
        u = max(0.0, min(1.0, ((x - ax) * dx + (z - az) * dz) / l2)) if l2 else 0.0
        d = math.hypot(x - ax - dx * u, z - az - dz * u)
        if d < best_d:
            best_d, best_t = d, acc + u * math.sqrt(l2)
        acc += math.sqrt(l2)
    return best_d, best_t


def profile_y(prof, t):
    """world.js profileY: linear between the samples, clamped at both ends."""
    if t <= prof[0][0]:
        return prof[0][1]
    for (t0, y0), (t1, y1) in zip(prof, prof[1:]):
        if t <= t1:
            return y0 + (y1 - y0) * (t - t0) / ((t1 - t0) or 1.0)
    return prof[-1][1]


def deck_axis(pts, k):
    """The unit axis out of end k (0: the first point), along the deck's first/last segment."""
    e, q = (pts[0], pts[1]) if k == 0 else (pts[-1], pts[-2])
    l = math.hypot(e[0] - q[0], e[1] - q[1])
    return (e[0] - q[0]) / l, (e[1] - q[1]) / l


def deck_surface_under(decks, x, z):
    """The deck's linear profile at the sample's station, where it lies within 3 m of the deck; else -inf."""
    best = -math.inf
    for d in decks:
        dist, t = nearest(d["pts"], x, z)
        if dist <= 3.0:
            best = max(best, profile_y(d["prof"], t))
    return best


SAMPLE = """(lines) => lines.map((l) => l.map(([x, z]) =>
  ({ x, z, rail: window.__mm.rayHits(x, z).rail, terr: window.__mm.terrainAt(x, z) })))"""
MIDLINE = """() => { const out = []; for (let x = -178; x >= -200; x -= 1)
  out.push([x, window.__mm.terrainAt(x, 1095.6 + (x + 177.1) * 0.179)]); return out; }"""


def load(server):
    with sync_playwright() as p:
        b = p.chromium.launch(args=ARGS); page = b.new_page(viewport={"width": 480, "height": 270})
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(f"{server}/index.html")
        page.wait_for_selector("#mmhstatus.real", timeout=240000)
        page.wait_for_function("() => window.__mm && window.__mm.crossings && window.__mm.place", timeout=240000)
        page.click("#startbtn", timeout=180000)
        lines = page.evaluate(SAMPLE, [along(SOUTH), along(NORTH)])
        decks = [d for d in page.evaluate("() => window.__mm.tlmDecks()")
                 if d["kind"] == "rail" and min(math.hypot(q[0] - SITE[0], q[1] - SITE[1]) for q in d["pts"]) <= 30]
        ends = []   # per deck end: 0.3 m inside, the end itself, 0.3 m past it -- a ray on the exact end vertex can slip
        # between triangles (float32 positions), so the end alone is not a stable sample
        for di, d in enumerate(decks):
            for k in (0, 1):
                ux, uz = deck_axis(d["pts"], k)
                e = d["pts"][0] if k == 0 else d["pts"][-1]
                for off in (-0.3, 0.0, 0.3):
                    ends.append({"end": (di, k), "x": e[0] + ux * off, "z": e[1] + uz * off,
                                 "h": (d["h0"], d["h1"])[k], "rail": None})
        for e, rail in zip(ends, page.evaluate("(ps) => ps.map(([x, z]) => window.__mm.rayHits(x, z).rail)",
                                               [[e["x"], e["z"]] for e in ends])):
            e["rail"] = rail
        mid = page.evaluate(MIDLINE)
        crossings = [c for c in page.evaluate("() => window.__mm.crossings()")
                     if math.hypot(c["x"] - SITE[0], c["z"] - SITE[1]) <= 20]
        b.close()
    assert errors == [], errors
    return {"lines": lines, "decks": decks, "ends": ends, "mid": mid, "crossings": crossings}


@pytest.fixture(scope="module")
def world(server):
    return load(server)


@needs_world
def test_approach_rails_have_no_ridge(world):
    """Every drawn rail sample sits on the deck or the ground under it (broken: +2.7 m at -194.7/1090.7, +3.4 at -232.1/1086.5)."""
    bad = []
    for line in world["lines"]:
        for s in line:
            if s["rail"] is None:
                continue
            under = max(deck_surface_under(world["decks"], s["x"], s["z"]), s["terr"])
            if s["rail"] - under > 0.3:
                bad.append((round(s["x"], 1), round(s["z"], 1), round(s["rail"], 2), round(under, 2)))
    print("\n#1420 rail over its ground:", bad)
    assert bad == [], bad


@needs_world
def test_rails_meet_the_deck_ends(world):
    """The drawn rail ties into the deck surface at each of the four deck ends (broken: 35.2-35.5 over 33.7-34.05)."""
    bad = [(round(e["x"], 1), round(e["z"], 1), round(e["rail"], 2) if e["rail"] is not None else None, round(e["h"], 2))
           for e in world["ends"] if e["rail"] is not None and abs(e["rail"] - e["h"]) > 0.15]
    per_end = {e["end"] for e in world["ends"] if e["rail"] is not None}
    print("\n#1420 rail at the deck ends:", [(e["x"], e["z"], e["rail"], e["h"]) for e in world["ends"]])
    assert len(world["decks"]) == 2, world["decks"]      # the twin decks, nothing else within 30 m
    assert bad == [], bad
    assert len(per_end) == len(world["ends"]) // 3, sorted(per_end)   # every deck end draws its rail somewhere at itself


@needs_world
def test_no_ground_cliff_east_of_the_decks(world):
    """The ground between the tracks east of the decks changes by at most 1.0 m per metre (broken: 30.65 -> 34.05 at x -192/-193)."""
    print("\n#1420 mid-line terrain:", [(x, round(h, 2)) for x, h in world["mid"]])
    steps = [abs(b - a) for (_, a), (_, b) in zip(world["mid"], world["mid"][1:])]
    assert steps and max(steps) <= 1.0, max(steps)


@needs_world
def test_hauptstrasse_underpass_unchanged(world):
    """The road under the decks keeps its measured height and clearance -- the fix must not touch the trough."""
    assert len(world["crossings"]) == 2, world["crossings"]
    for c, want in zip(sorted(world["crossings"], key=lambda c: c["tlmRoad"]), HOLLOW):
        assert abs(c["tlmRoad"] - want) <= 0.05, c
        assert c["clearance"] >= 4.5, c
