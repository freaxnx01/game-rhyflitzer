"""#649: the Fridolinskapelle Sisseln as a swissBUILDINGS3D landmark (first of the programme #652).
Slow (Playwright): run in the foreground. The landmark needs the measured terrain, so the .mmh is NOT routed away."""
import json
import math
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

WORLD = Path(__file__).parents[1] / "data" / "world_hochrhein.json"
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
needs_world = pytest.mark.skipif(not WORLD.exists(), reason="run pipeline/osm.py build first")
CHAPEL = "fridolinskapelle-sisseln"   # assets/landmarks/index.json key
OSM_RECT_CENTRE = (1744.18, -424.69)   # rect centre of way 171822707, the OSM building the model replaces


def _world():
    return json.loads(WORLD.read_text(encoding="utf-8"))


def _seg_dist(x, z, a, b):
    dx, dz = b[0] - a[0], b[1] - a[1]; l2 = dx * dx + dz * dz
    t = 0 if not l2 else max(0.0, min(1.0, ((x - a[0]) * dx + (z - a[1]) * dz) / l2))
    return math.hypot(x - a[0] - dx * t, z - a[1] - dz * t)


def _ring_dist(ring, x, z):
    return min(_seg_dist(x, z, ring[i], ring[(i + 1) % len(ring)]) for i in range(len(ring)))


def _inside(ring, x, z):
    c = False
    for i in range(len(ring)):
        (x0, z0), (x1, z1) = ring[i], ring[(i + 1) % len(ring)]
        if (z0 > z) != (z1 > z) and x < x0 + (z - z0) * (x1 - x0) / (z1 - z0):
            c = not c
    return c


def open_world(p, server):
    b = p.chromium.launch(args=ARGS); page = b.new_page(viewport={"width": 480, "height": 270})
    page.goto(f"{server}/index.html")
    page.wait_for_function("() => window.__mm && window.__mm.sim && document.querySelector('#worldstatus')?.textContent", timeout=240000)
    assert page.evaluate("() => window.__mm.layout") == "osm"
    return b, page


@needs_world
def test_chapel_model_stands_on_its_footprint_and_terrain(server):
    """The model sits over its OSM footprint (box centre within 3 m of the rect centre of way 171822707), tops out
    19-23 m above the ground there (the turret, 21 m) and does not float above the terrain."""
    with sync_playwright() as p:
        b, page = open_world(p, server)
        try:
            page.wait_for_function(
                f"() => (window.__mm.counts.chLandmarks?.placed || []).includes('{CHAPEL}')", timeout=120000)
            box = page.evaluate(f"() => window.__mm.landmarkBox('{CHAPEL}')")
            cx = (box["min"][0] + box["max"][0]) / 2
            cz = (box["min"][2] + box["max"][2]) / 2
            ground = page.evaluate(f"() => window.__mm.ground({cx}, {cz})")
        finally:
            b.close()
    assert math.hypot(cx - OSM_RECT_CENTRE[0], cz - OSM_RECT_CENTRE[1]) < 3, (cx, cz)
    top = box["max"][1]
    assert 19 <= top - ground <= 23, (top, ground)
    assert box["min"][1] <= ground + 0.5, box["min"][1]


@needs_world
def test_flat_osm_box_is_replaced(server):
    """The flat OSM boxes (the chapel, Bruder Klaus and the five ways of the Sisseln school quarter in the world file, #2508) draw nothing (the models stand in their place) and keep their colliders as their rings."""
    with sync_playwright() as p:
        b, page = open_world(p, server)
        try:
            replaced = page.evaluate("() => window.__mm.counts.chLandmarks.replaced")
        finally:
            b.close()
    assert sorted(replaced) == sorted([171822707, 407386050, 171822808, 171822721, 282842878, 171822870, 282842923])   # way 199616274 (the Schulhaus wing) is not in the world file, so only REPLACES names it


E0, N0 = 2639781.3458206826, 1266787.080520644   # world origin, LV95
SCHOOL = {   # #2508: id -> (select point E, N of landmarks.yaml, tallest roof above the ground: measuredHeight +-2.5 m)
    "gemeindehaus-sisseln": (2641488.89, 1267212.26, 10.72), "schulhaus-sisseln": (2641423.04, 1267196.24, 13.18),
    "neues-schulhaus-sisseln": (2641429.09, 1267161.53, 8.88), "turnhalle-sisseln": (2641468.76, 1267181.01, 9.39),
    "kindergarten-sisseln": (2641496.39, 1267150.02, 5.64)}


@needs_world
def test_school_quarter_models_stand_on_their_footprints_and_terrain(server):
    """#2508: each model's box contains the yaml point of its OSM footprint (the Schulhaus box also spans its wing), on the terrain, and as tall as measured."""
    with sync_playwright() as p:
        b, page = open_world(p, server)
        try:
            page.wait_for_function(f"() => {list(SCHOOL)}.every(id => (window.__mm.counts.chLandmarks?.placed || []).includes(id))", timeout=120000)
            out = {}
            for lm in SCHOOL:
                box = page.evaluate(f"() => window.__mm.landmarkBox('{lm}')")
                cx, cz = (box["min"][0] + box["max"][0]) / 2, (box["min"][2] + box["max"][2]) / 2
                out[lm] = (cx, cz, box, page.evaluate(f"() => window.__mm.ground({cx}, {cz})"))
        finally:
            b.close()
    for lm, (cx, cz, box, ground) in out.items():
        e, n, height = SCHOOL[lm]
        px, pz = e - E0, -(n - N0)
        assert box["min"][0] - 3 <= px <= box["max"][0] + 3 and box["min"][2] - 3 <= pz <= box["max"][2] + 3, (lm, box, px, pz)
        assert abs(box["max"][1] - ground - height) < 2.5, (lm, box, ground)
        assert box["min"][1] <= ground + 0.5, (lm, box, ground)


FACADES = {   # #2558: id -> (siding, window kind, fewest and most windows, door kind, the door wall's outward normal roughly)
    "schulhaus-sisseln": (None, "sash", 80, 100, "glassdoor", (1, 0)),
    "neues-schulhaus-sisseln": ("battens", "square", 45, 62, "glassdoor", (0, -1)),
    "kindergarten-sisseln": ("battens", "square", 8, 13, "niche", (-1, 0)),
    "turnhalle-sisseln": (None, "band", 38, 56, "glassdoor", (-1, 0)),
    "gemeindehaus-sisseln": (None, "sash", 70, 95, "glassdoor", (0, 1))}


@needs_world
def test_school_quarter_has_windows_doors_and_wood_battens(server):
    """#2558: each building of the school quarter has its kind of windows and one door that stands on the ground on the right wall; the chapel and the churches stay bare."""
    with sync_playwright() as p:
        b, page = open_world(p, server)
        try:
            page.wait_for_function(f"() => {list(FACADES)}.every(id => (window.__mm.counts.chLandmarks?.placed || []).includes(id))", timeout=120000)
            built = {lm: page.evaluate(f"() => window.__mm.landmarkFacade('{lm}')") for lm in [*FACADES, CHAPEL]}
            ground = {lm: page.evaluate(f"() => window.__mm.ground({built[lm]['door']['x']}, {built[lm]['door']['z']})") for lm in FACADES if built[lm]}
        finally:
            b.close()
    assert built.pop(CHAPEL) is None
    for lm, (siding, window, fewest, most, door, (nx, nz)) in FACADES.items():
        f = built[lm]
        assert f, f"{lm} has no facade"
        assert f["siding"] == siding, (lm, f)
        assert set(f["kinds"]) == {window, door} and f["kinds"][door] == 1, (lm, f)
        assert fewest <= f["kinds"][window] <= most, (lm, f)
        assert f["door"]["nx"] * nx + f["door"]["nz"] * nz > 0.9, (lm, f)
        assert abs(f["door"]["y"] - ground[lm]) < 0.5, (lm, f, ground[lm])


CHURCHES = {"kirche-bruder-klaus-stein": (-1201.67, 696.04), "reformierte-kirche-stein": (-1177.97, 795.86)}   # rect centres
REFORMED_RECT = [-1177.97, 795.86, 34.75, 26.71, -2.7343]


@needs_world
def test_churches_of_stein_stand_on_their_footprints(server):
    """#715: both models sit over their OSM footprints (box centre within 6 m of the rect centre: the towers pull the box) and on the terrain."""
    with sync_playwright() as p:
        b, page = open_world(p, server)
        try:
            page.wait_for_function("() => ['kirche-bruder-klaus-stein', 'reformierte-kirche-stein'].every(id => (window.__mm.counts.chLandmarks?.placed || []).includes(id))", timeout=120000)
            out = {}
            for lm in CHURCHES:
                box = page.evaluate(f"() => window.__mm.landmarkBox('{lm}')")
                cx, cz = (box["min"][0] + box["max"][0]) / 2, (box["min"][2] + box["max"][2]) / 2
                out[lm] = (cx, cz, box, page.evaluate(f"() => window.__mm.ground({cx}, {cz})"))
        finally:
            b.close()
    for lm, (cx, cz, box, ground) in out.items():
        assert math.hypot(cx - CHURCHES[lm][0], cz - CHURCHES[lm][1]) < 6, (lm, cx, cz)
        assert 14 <= box["max"][1] - ground <= 22, (lm, box, ground)   # towers: 17.4 m (Bruder Klaus) and 16.2 m (reformed) measuredHeight
        assert box["min"][1] <= ground + 0.5, (lm, box, ground)


@needs_world
def test_car_stops_at_the_reformed_church(server):
    """#715: the reformed church has no OSM building in the world file; its own rect keeps it solid."""
    cx, cz, w, d, rot = REFORMED_RECT
    c, s = math.cos(rot), math.sin(rot)
    ring = [[cx + c * sx * w / 2 - s * sz * d / 2, cz + s * sx * w / 2 + c * sz * d / 2] for sx, sz in [(-1, -1), (1, -1), (1, 1), (-1, 1)]]
    start_x, start_z = cx - c * (w / 2 + 8), cz - s * (w / 2 + 8)   # 8 m outside the rect along its long axis, driving at it
    with sync_playwright() as p:
        b, page = open_world(p, server)
        try:
            r = page.evaluate(f"() => window.__mm.sim({start_x}, {start_z}, {rot}, 0, 4)")
        finally:
            b.close()
    assert r["speed"] < 1, r
    assert not _inside(ring, r["x"], r["z"]), r


def test_placeholder_church_is_gone():
    """#715: the hand-made 'Kirche Stein' at (-812.8, 406.4) is not built any more."""
    root = Path(__file__).parents[1]
    assert "steinChurch" not in json.loads((root / "pipeline" / "anchors.json").read_text(encoding="utf-8"))["landmarks"]
    source = "".join((root / f).read_text(encoding="utf-8") for f in ("index.html", "game.js"))
    assert "steinChurch" not in source


@needs_world
def test_car_stops_at_the_chapel(server):
    """The chapel stays solid as its ring (#36 pattern): driving west along the lane east of the chapel (nothing
    else within 12 m), the car stops outside the ring, its collision circle touching it (the tilted east wall
    deflects it a little along the wall, so which wall or corner it stops at is left open)."""
    ring = next(x for x in _world()["buildings"] if x["id"] == 171822707)["ring"]
    a, b2 = max(zip(ring, ring[1:] + ring[:1]), key=lambda e: max(e[0][0], e[1][0]))   # the east wall, greatest x
    z0 = (a[1] + b2[1]) / 2
    wall = a[0] + (b2[0] - a[0]) * (z0 - a[1]) / (b2[1] - a[1])
    with sync_playwright() as p:
        b, page = open_world(p, server)
        try:
            rad = page.evaluate("() => { const v = window.__mm.vehicle(); return v.collision.r * v.scale; }")
            r = page.evaluate(f"() => window.__mm.sim({wall + 7}, {z0}, Math.PI, 0, 4)")
        finally:
            b.close()
    assert r["speed"] < 1, r
    assert not _inside(ring, r["x"], r["z"]), r
    assert _ring_dist(ring, r["x"], r["z"]) <= rad + 0.5, (r, rad)   # stopped at the chapel, not anywhere in the lane
