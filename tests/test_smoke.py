import json
import math
import statistics
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

WORLD = Path(__file__).parents[1] / "data" / "world_hochrhein.json"
MMH_ROUTE = "**/data/terrain_hochrhein.mmh"   # blocked by default: tests that want measured terrain opt in
PCT = {"hand": 100, "osm": 10}   # #273: share of road points the road checks sample; the hand world is small, so all of it
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]


def load(server, block_world: bool):
    with sync_playwright() as p:
        b = p.chromium.launch(args=ARGS)
        page = b.new_page(viewport={"width": 640, "height": 360})
        page.route(MMH_ROUTE, lambda r: r.fulfill(status=404, body=""))
        page.route("**/api/gallery", lambda r: r.fulfill(status=404, body=""))   # the deployed API sends no CORS header to a localhost page (#170); stubbed like test_gallery.py -- the gallery is not under test here
        msgs = []
        page.on("pageerror", lambda e: msgs.append((str(e), "")))
        page.on("console", lambda m: msgs.append((m.text, m.location.get("url", ""))) if m.type in ("error", "warning") else None)
        if block_world:
            page.route("**/data/world_hochrhein.json", lambda r: r.fulfill(status=404, body=""))
        page.goto(f"{server}/index.html")
        page.wait_for_selector("#startbtn", timeout=180000)
        page.wait_for_function("() => window.__mm && document.querySelector('#worldstatus')?.textContent", timeout=180000)
        # only the plain fields the tests read: window.__mm.borderLines holds the border meshes, and through mesh.parent the
        # whole scene -- serialising all of __mm crashes the page in the OSM world
        info = page.evaluate("() => ({ mm: { layout: window.__mm.layout, counts: window.__mm.counts }, world: document.querySelector('#worldstatus')?.textContent })")
        b.close()
        # own-page errors only: a missing world or terrain file is an accepted 404 (docs/11; the terrain is blocked on purpose
        # here); third-party resources (the Star button's api.github.com call gets rate-limited to 403 after a few runs) are
        # not under test. Page errors carry no URL and stay.
        return info, [t for t, u in msgs if "world_hochrhein.json" not in u and "terrain_hochrhein.mmh" not in u and (not u or u.startswith(server))]


def test_hand_traced_fallback(server):
    info, msgs = load(server, block_world=True)
    assert info["mm"]["layout"] == "hand"
    assert "traced by hand" in info["world"]
    assert msgs == []


@pytest.mark.skipif(not WORLD.exists(), reason="run pipeline/osm.py build first")
def test_osm_layout(server):
    info, msgs = load(server, block_world=False)
    assert info["mm"]["layout"] == "osm"
    assert info["mm"]["counts"]["buildings"] > 1000
    assert "OpenStreetMap" in info["world"]
    assert msgs == []


@pytest.mark.skipif(not WORLD.exists(), reason="run pipeline/osm.py build first")
def test_physics_time_osm_vs_hand(server):
    def phys(block):
        with sync_playwright() as p:
            b = p.chromium.launch(args=ARGS); page = b.new_page(viewport={"width": 480, "height": 270})
            page.route(MMH_ROUTE, lambda r: r.fulfill(status=404, body=""))
            if block:
                page.route("**/data/world_hochrhein.json", lambda r: r.fulfill(status=404, body=""))
            page.goto(f"{server}/index.html"); page.wait_for_selector("#startbtn", timeout=180000)
            page.click("#startbtn", timeout=180000); page.keyboard.down("Space"); page.wait_for_timeout(15000)
            samples = []
            for _ in range(5):                                   # #880: one reading strays by ±0.25 ms, the median of five does not
                samples.append(page.evaluate("() => window.__mm.physMs")); page.wait_for_timeout(2000)
            b.close(); return statistics.median(samples)
    hand, osm = phys(True), phys(False)
    # #880: +1.0, not +0.5 -- the OSM world runs 4-5 PostAuto buses (~0.5 ms a frame, profiled 2026-11-11), the hand world none
    assert osm <= hand * 1.5 + 1.0, f"physMs hand={hand} osm={osm}"


MMH = Path(__file__).parents[1] / "data" / "terrain_hochrhein.mmh"


@pytest.mark.skipif(not (WORLD.exists() and MMH.exists()), reason="run pipeline/osm.py build and terrain.py first")
def test_osm_rhine_splash_and_overpass(server):
    """With the measured terrain: water is relative to the chunk level (Rhine above the Säckingen weir ~5.5 m) and an
    overpass is no ground for a car on the road underneath. The .mmh goes in through the start screen's file input."""
    with sync_playwright() as p:
        b = p.chromium.launch(args=ARGS); page = b.new_page(viewport={"width": 480, "height": 270})
        page.route(MMH_ROUTE, lambda r: r.fulfill(status=404, body=""))
        page.goto(f"{server}/index.html"); page.wait_for_selector("#startbtn", timeout=180000)
        # #661: #startbtn is static markup. A change event fired before index.html assigns the input's onchange (after the world
        # build) is lost: no reload, expect_navigation times out. Wait for the handler, not the button.
        page.wait_for_function("() => typeof document.querySelector('#mmhfile').onchange === 'function'", timeout=180000)
        with page.expect_navigation(timeout=180000):                                 # the page stores the terrain and reloads
            page.set_input_files("#mmhfile", str(MMH))
        page.wait_for_selector("#mmhstatus.real", timeout=180000)
        page.wait_for_function("() => window.__mm && window.__mm.place", timeout=180000)
        page.click("#startbtn", timeout=180000)
        page.evaluate("() => window.__mm.place(1000, -530)")                       # Sisseln Rhine, riverDist -92
        page.wait_for_function("() => window.__mm.car().splash > 0", timeout=60000)
        w = page.evaluate("() => window.__mm.car()")
        page.evaluate("() => window.__mm.place(-628, 1068)")                       # Zürcherstrasse under the A3, Stein
        page.wait_for_timeout(1500)
        u = page.evaluate("() => window.__mm.car()")
        deck = page.evaluate("() => window.__mm.ground(-628, 1068)")              # no height: placement rule, still the deck
        b.close()
    print("water", w, "under", u, "deck", deck)
    assert w["water"] is not None and w["water"] > 4 and w["splash"] > 0 and w["y"] <= w["water"] - 1.1   # sinks below a 5.5 m surface
    assert not u["bridge"] and u["water"] is None and -0.01 < u["ground"] - u["terrain"] < 1.0 and abs(u["y"] - u["ground"]) < 0.5   # on the road below (drawn surface), not on the deck
    assert deck > u["terrain"] + 1.5                                                                  # the deck really is above the car


def test_camera_cycles_with_c(server):
    with sync_playwright() as p:
        b = p.chromium.launch(args=ARGS)
        page = b.new_page(viewport={"width": 480, "height": 270})
        page.route(MMH_ROUTE, lambda r: r.fulfill(status=404, body=""))
        page.route("**/data/world_hochrhein.json", lambda r: r.fulfill(status=404, body=""))
        page.goto(f"{server}/index.html")
        page.wait_for_function("() => window.__mm && document.querySelector('#worldstatus')?.textContent", timeout=180000)
        page.keyboard.press("KeyC")
        assert page.evaluate("() => window.__mm.camView") == 0      # menu open: C does nothing
        page.click("#startbtn", timeout=180000)
        seen = []
        for _ in range(6):
            page.keyboard.press("KeyC")
            page.wait_for_timeout(300)
            seen.append(page.evaluate("() => [window.__mm.camView, document.querySelector('#toast').textContent]"))
        b.close()
    assert [v for v, _ in seen] == [1, 2, 3, 4, 5, 0]
    assert [t for _, t in seen] == ["Camera: Chase near", "Camera: Cockpit", "Camera: Bumper", "Camera: Drone", "Camera: Side", "Camera: Chase"]


@pytest.mark.parametrize("locale,text", [("de-CH", "Grüss mir die Fische!"), ("en-US", "Sleep with the fishes!")])
def test_fishes_text_while_car_lies_in_water(server, locale, text):
    with sync_playwright() as p:
        b = p.chromium.launch(args=ARGS)
        page = b.new_context(locale=locale, viewport={"width": 480, "height": 270}).new_page()
        page.route(MMH_ROUTE, lambda r: r.fulfill(status=404, body=""))
        page.route("**/data/world_hochrhein.json", lambda r: r.fulfill(status=404, body=""))
        page.goto(f"{server}/index.html")
        page.wait_for_function("() => window.__mm && document.querySelector('#worldstatus')?.textContent", timeout=180000)
        page.click("#startbtn", timeout=180000)
        page.evaluate("() => window.__mm.place(863.6, -647.7)")          # middle of the hand-traced Rhine
        page.wait_for_function("() => window.__mm.car().splash > 0.6", timeout=180000)
        shown = page.evaluate("() => [document.querySelector('#toast').textContent, window.__mm.car().splash]")
        b.close()
    assert shown[0] == text
    assert shown[1] < 2.8          # still lying in the water, not yet reset


@pytest.mark.skipif(not (WORLD.exists() and MMH.exists()), reason="run pipeline/osm.py build and terrain.py first")
def test_bundled_terrain_loads_without_upload(server):
    """GitHub Pages: the published .mmh next to the world file is used without the file input."""
    with sync_playwright() as p:
        b = p.chromium.launch(args=ARGS); page = b.new_page(viewport={"width": 480, "height": 270})
        page.goto(f"{server}/index.html")
        page.wait_for_selector("#mmhstatus.real", timeout=180000)
        status, blurb, clear_hidden = page.evaluate("() => [document.querySelector('#mmhstatus').textContent, document.querySelector('#blurb').textContent, document.querySelector('#mmhclear').hidden]")
        b.close()
    assert status.startswith("Terrain: measured ·") and "(your file)" not in status
    assert "OpenStreetMap" in blurb and "swisstopo" in blurb
    assert clear_hidden


@pytest.mark.skipif(not WORLD.exists(), reason="run pipeline/osm.py build first")
def test_car_slides_along_holzbruecke_rails(server):
    """Playtest 2026-10-01: the car got stuck on the side of the wooden bridge. Steered 8 degrees into a rail at
    15 m/s with the gas held, it must scrape along and keep going, not stop."""
    import json, math
    w = json.loads(WORLD.read_text(encoding="utf-8")); hb = w["anchors"]["landmarks"]["holzbruecke"]
    def near(r):
        return min(math.dist((hb["x"], hb["z"]), p) for p in r["pts"]) < 120
    pts = [p for r in w["roads"] if r.get("bridge") and near(r) for p in r["pts"]]
    a, b = max(((p, q) for p in pts for q in pts), key=lambda pq: math.dist(*pq))
    ux, uz = (b[0] - a[0]) / math.dist(a, b), (b[1] - a[1]) / math.dist(a, b)
    x, z = a[0] + ux * 40, a[1] + uz * 40
    with sync_playwright() as p:
        br = p.chromium.launch(args=ARGS); page = br.new_page(viewport={"width": 480, "height": 270})
        page.route(MMH_ROUTE, lambda r: r.fulfill(status=404, body=""))
        page.goto(f"{server}/index.html")
        page.wait_for_function("() => window.__mm && window.__mm.sim && document.querySelector('#worldstatus')?.textContent", timeout=180000)
        res = [page.evaluate(f"() => window.__mm.sim({x}, {z}, {math.atan2(uz, ux) + s * math.radians(8)}, 15, 3)") for s in (1, -1)]
        br.close()
    for r in res:
        along = (r["x"] - x) * ux + (r["z"] - z) * uz
        assert r["bridge"], r                      # still on the deck, not through the rail
        assert along > 35 and r["speed"] > 10, r   # kept going instead of sticking to the rail


@pytest.mark.skipif(not WORLD.exists(), reason="run pipeline/osm.py build first")
def test_nitro_and_jump_menu(server):
    """N = nitro (from a full tank, faster than gas alone; #657 limits it); J opens the landmark list, search + Enter jumps the car onto a road there (#41)."""
    with sync_playwright() as p:
        br = p.chromium.launch(args=ARGS); page = br.new_page(viewport={"width": 640, "height": 360})
        page.route(MMH_ROUTE, lambda r: r.fulfill(status=404, body=""))
        page.goto(f"{server}/index.html?patime=02:30")   # #1705: no Postauto runs 00:37-04:59, so no bus collider depends on the CI clock
        page.wait_for_function("() => window.__mm && window.__mm.sim && document.querySelector('#worldstatus')?.textContent", timeout=180000)
        page.wait_for_function("() => !document.querySelector('#startbtn')?.disabled", timeout=180000)   # #1745: enabled once the start car's glTF loaded
        page.click("#startbtn")
        m = page.evaluate("""() => { const mm = window.__mm, c = mm.car(), th = mm.heading();
            mm.setNitroLevel(1); const gas = mm.sim(c.x, c.z, th, 0, 4).speed;
            mm.setNitroLevel(1); const tank = mm.nitroTank(), dmg = mm.damage();
            const nitro = mm.sim(c.x, c.z, th, 0, 4, ['KeyW', 'KeyN']);
            return { gas, nitro: nitro.speed, end: [nitro.x, nitro.z], tank, wrecked: dmg.wrecked, dmg: dmg.dmg }; }""")   # #1705: one synchronous call, so no live frame runs between the two runs
        page.keyboard.press("KeyJ")
        places = page.evaluate("() => [...document.querySelectorAll('#jump li')].map(li => li.textContent)")
        page.keyboard.type("Bahnhof Sisseln")
        page.keyboard.press("Enter")
        after = page.evaluate("() => ({ car: window.__mm.car(), open: !document.querySelector('#jump').hidden, road: window.__mm.roadDist() })")
        br.close()
    assert m["tank"]["level"] == 1 and not m["tank"]["locked"], m   # #1705: the nitro run starts on a full tank
    assert not m["wrecked"], m
    assert m["nitro"] > m["gas"] * 1.3, m
    assert any("Bad Säckingen" in t for t in places) and any("Bahnhof Stein-Säckingen" in t for t in places)
    assert not after["open"]
    assert after["road"] < 0                                          # on the driving surface
    sx, sz = (1780, 560)                                              # hand layout: the Bahnhof Sisseln checkpoint
    if WORLD.exists():                                                # real world: the stationSisseln landmark
        st = json.loads(WORLD.read_text(encoding="utf-8"))["anchors"]["landmarks"]["stationSisseln"]; sx, sz = st["x"], st["z"]
    assert abs(after["car"]["x"] - sx) < 150 and abs(after["car"]["z"] - sz) < 150, after


@pytest.mark.skipif(not WORLD.exists(), reason="run pipeline/osm.py build first")
def test_jump_menu_random_spot(server):
    """J, then Random spot (the last row: Up wraps to it) + Enter drops the car on a random road point anywhere in the map; it counts as a jump during a race."""
    with sync_playwright() as p:
        br = p.chromium.launch(args=ARGS); page = br.new_page(viewport={"width": 640, "height": 360})
        page.route(MMH_ROUTE, lambda r: r.fulfill(status=404, body=""))
        page.goto(f"{server}/index.html")
        page.wait_for_function("() => window.__mm && window.__mm.sim && document.querySelector('#worldstatus')?.textContent", timeout=180000)
        page.click("#startbtn")
        page.keyboard.press("KeyJ")
        last = page.evaluate("() => [...document.querySelectorAll('#jump li')].at(-1)?.textContent || ''")
        spots = []
        for i in range(3):
            if i: page.keyboard.press("KeyJ")
            page.keyboard.press("ArrowUp"); page.keyboard.press("Enter")
            spots.append(page.evaluate("() => ({ car: window.__mm.car(), open: !document.querySelector('#jump').hidden, road: window.__mm.roadDist() })"))
        jumped = page.evaluate("() => window.__mm.raceFlags().jumped")
        br.close()
    assert "Random spot" in last, last
    for s in spots:
        assert not s["open"], s
        assert s["road"] < 0, s                                       # on the driving surface
    pts = [(s["car"]["x"], s["car"]["z"]) for s in spots]
    assert any(((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2) ** 0.5 > 50 for a in pts for b in pts), pts   # random, not one fixed spot
    assert jumped


def test_plattform_tower_blocks_the_car(server):
    """The Plattform Sisslerfeld placeholder is solid where it matters: driving east straight at its anchor from 25 m
    west, the car must be stopped by the batten stair core and never come out on the far side."""
    import json
    w = json.loads(WORLD.read_text(encoding="utf-8")); a = w["anchors"]["landmarks"]["plattform"]
    x, z = a["x"] - 25, a["z"]
    with sync_playwright() as p:
        br = p.chromium.launch(args=ARGS); page = br.new_page(viewport={"width": 480, "height": 270})
        page.route(MMH_ROUTE, lambda r: r.fulfill(status=404, body=""))
        page.goto(f"{server}/index.html")
        page.wait_for_function("() => window.__mm && window.__mm.sim && document.querySelector('#worldstatus')?.textContent", timeout=180000)
        r = page.evaluate(f"() => window.__mm.sim({x}, {z}, 0, 15, 3)")
        br.close()
    assert r["x"] < a["x"] - 1.56, r   # #567: stopped at the core cylinder (r 1.56 m), not only by a far corner post


@pytest.mark.skipif(not WORLD.exists(), reason="run pipeline/osm.py build first")
def test_smile_kreisel_fits_the_mapped_roundabout(server):
    """Playtest 2026-10-01: first the car sank into the roundabout, then it could not drive round it at all (the hero
    island was sized for the hand map and covered OSM's small ring road). The island sits inside the mapped ring, the
    ring stays free all the way round, the cobble apron is driven over at its own height, the island stops the car."""
    import json, math
    w = json.loads(WORLD.read_text(encoding="utf-8")); k = w["anchors"]["landmarks"]["smileKreisel"]
    ring = next(r for r in w["roads"] if len(r["pts"]) > 4 and math.dist(r["pts"][0], r["pts"][-1]) < 0.5
                and min(math.dist((k["x"], k["z"]), p) for p in r["pts"]) < 30)
    q = ring["pts"][:-1]; cx = sum(p[0] for p in q) / len(q); cz = sum(p[1] for p in q) / len(q)
    rad = sum(math.dist((cx, cz), p) for p in q) / len(q); inner = rad - ring["w"] / 2
    with sync_playwright() as p:
        br = p.chromium.launch(args=ARGS); page = br.new_page(viewport={"width": 480, "height": 270})
        page.route(MMH_ROUTE, lambda r: r.fulfill(status=404, body=""))
        page.goto(f"{server}/index.html")
        page.wait_for_function("() => window.__mm && window.__mm.sim && document.querySelector('#worldstatus')?.textContent", timeout=180000)
        apron = page.evaluate(f"() => [window.__mm.ground({cx + inner + 0.5}, {cz}, 1e4), window.__mm.ground({cx + rad}, {cz}, 1e4)]")
        pushed = page.evaluate(f"() => [...Array(16).keys()].map(i => {{ const a = i / 16 * Math.PI * 2, x = {cx} + Math.cos(a) * {rad}, z = {cz} + Math.sin(a) * {rad}, r = window.__mm.sim(x, z, a + Math.PI / 2, 0, 0.3, []); return Math.hypot(r.x - x, r.z - z); }})")
        hit = page.evaluate(f"() => window.__mm.sim({cx + 30}, {cz}, Math.PI, 12, 4)")
        br.close()
    assert inner > 2.5, (rad, ring["w"])
    assert max(pushed) < 0.05, pushed                           # the whole ring is drivable ("kann ihn gar nicht mehr befahren")
    assert apron[0] > apron[1] + 0.2, apron                     # the apron (0.375 m over the centre) is raised above the ring road
    assert inner - 1.0 < math.hypot(hit["x"] - cx, hit["z"] - cz) < inner + 3, hit   # stopped at the island rim, not inside it


# #1247: grass over the Laufenburgerstrasse (Sisseln -> Eiken) in a yield ramp -- the issue's four spots and the probe's two worst
SPOTS_1247 = [(1558.5, 715.5), (1558.5, 709.5), (1549.4, 469.2), (1514.3, 375.7), (1556.7, 715.4), (1546.9, 467.8)]


@pytest.mark.parametrize("mode", ["hand", "osm"])
def test_grass_and_fields_stay_below_the_road(server, mode):
    """Playtest 2026-10-01: grass and fields covered the road. Raycast road points (centre and both edges): the rendered
    road must be on top of the rendered grass and field meshes everywhere. OSM mode runs on the measured terrain."""
    if mode == "osm" and not (WORLD.exists() and MMH.exists()):
        pytest.skip("run pipeline/osm.py build and terrain.py first")
    with sync_playwright() as p:
        br = p.chromium.launch(args=ARGS); page = br.new_page(viewport={"width": 320, "height": 180})
        if mode == "hand":
            page.route(MMH_ROUTE, lambda r: r.fulfill(status=404, body=""))
            page.route("**/data/world_hochrhein.json", lambda r: r.fulfill(status=404, body=""))
        page.goto(f"{server}/index.html")
        page.wait_for_function("() => window.__mm && window.__mm.grassOverRoad && document.querySelector('#worldstatus')?.textContent", timeout=240000)
        if mode == "osm":
            page.wait_for_selector("#mmhstatus.real", timeout=240000)
        res = page.evaluate(f"() => window.__mm.grassOverRoad({PCT[mode]})")  # #273: picked by coordinate hash, the same set in every world size
        br.close()
    print(res)
    assert res["done"] >= {"hand": 200, "osm": 2000}[mode], res    # measured 438 / 4002 (2026-10-12)
    assert res["worst"] < 0.01, res
    assert res["marksBelow"] == 0, res                # road markings lie on the road, not under it
    if mode == "osm":
        assert res["marksSeen"] > 5, res
        assert len(res["spots"]) >= 15, res                              # #290: the measured spots are on drawn road and grass
        assert all(s["d"] < 0.01 and s["marksBelow"] == 0 for s in res["spots"]), res["spots"]
        probed = {tuple(s["at"]) for s in res["spots"]}
        assert all(s in probed for s in SPOTS_1247), (SPOTS_1247, res["spots"])   # #1247: on drawn road and grass, so checked


@pytest.mark.parametrize("mode", ["hand", "osm"])
def test_wheels_do_not_sink_into_the_road(server, mode):
    """Playtest 2026-10-01: at the Smile-Kreisel the wheels sank into the asphalt. Wherever a road, junction disc or the
    kreisel ring is drawn, the car must drive on that surface (at most 8 cm below it)."""
    if mode == "osm" and not (WORLD.exists() and MMH.exists()):
        pytest.skip("run pipeline/osm.py build and terrain.py first")
    with sync_playwright() as p:
        br = p.chromium.launch(args=ARGS); page = br.new_page(viewport={"width": 320, "height": 180})
        if mode == "hand":
            page.route(MMH_ROUTE, lambda r: r.fulfill(status=404, body=""))
            page.route("**/data/world_hochrhein.json", lambda r: r.fulfill(status=404, body=""))
        page.goto(f"{server}/index.html")
        page.wait_for_function("() => window.__mm && window.__mm.sinkCheck && document.querySelector('#worldstatus')?.textContent", timeout=240000)
        if mode == "osm":
            page.wait_for_selector("#mmhstatus.real", timeout=240000)
        res = page.evaluate(f"() => window.__mm.sinkCheck({PCT[mode]})")  # #273: picked by coordinate hash, plus the fixed Sisseln junction spots
        br.close()
    print(res)
    assert res["done"] > {"hand": 280, "osm": 3600}[mode], res      # measured 576 / 7262 (2026-10-12)
    assert res["worst"] < 0.08, res
    if mode == "osm":
        assert len(res["spots"]) >= 5, res              # the fixed spots are on the drawn road, so they are checked
        assert all(abs(s["d"]) < 0.08 for s in res["spots"]), res   # on the drawn road: neither under it nor hovering over it


@pytest.mark.parametrize("mode", ["hand", "osm"])
def test_no_trees_on_the_railway(server, mode):
    """Playtest 2026-10-01: "Bäume auf Schienen?" — trees kept off the roads but not off the track."""
    if mode == "osm" and not WORLD.exists():
        pytest.skip("run pipeline/osm.py build first")
    with sync_playwright() as p:
        br = p.chromium.launch(args=ARGS); page = br.new_page(viewport={"width": 320, "height": 180})
        page.route(MMH_ROUTE, lambda r: r.fulfill(status=404, body=""))
        if mode == "hand":
            page.route("**/data/world_hochrhein.json", lambda r: r.fulfill(status=404, body=""))
        page.goto(f"{server}/index.html")
        page.wait_for_function("() => window.__mm && window.__mm.treesOnRail && document.querySelector('#worldstatus')?.textContent", timeout=180000)
        n = page.evaluate("() => [window.__mm.treesOnRail(), (window.__TREES || []).length]")
        br.close()
    assert n[1] > 100 and n[0] == 0, n


@pytest.mark.skipif(not WORLD.exists(), reason="run pipeline/osm.py build first")
def test_props_loaded(server):
    import json
    want = {}
    for p in json.loads(WORLD.read_text(encoding="utf-8")).get("props", []):
        want[p["kind"]] = want.get(p["kind"], 0) + 1
    info, msgs = load(server, block_world=False)
    assert info["mm"]["counts"]["props"] == want
    assert msgs == []
    info, _ = load(server, block_world=True)
    assert "props" not in info["mm"]["counts"]


def world_parking():
    """#40: the car parks in the world file; empty until it is rebuilt with a pipeline that knows about them."""
    import json
    return json.loads(WORLD.read_text(encoding="utf-8")).get("parking", []) if WORLD.exists() else []


@pytest.mark.skipif(not world_parking(), reason="world file predates #40: rebuild it with pipeline/osm.py build")
def test_parking_loaded(server):
    lots = world_parking()
    want = {"lots": len(lots), "lines": sum(len(p["lines"]) for p in lots), "signs": sum(1 for p in lots if "sign" in p)}
    info, msgs = load(server, block_world=False)
    assert info["mm"]["counts"]["parking"] == want and want["lots"] > 250
    assert msgs == []
    info, _ = load(server, block_world=True)
    assert "parking" not in info["mm"]["counts"]


def _in_ring(r, x, z):
    c = False
    j = len(r) - 1
    for i in range(len(r)):
        (xi, zi), (xj, zj) = r[i], r[j]
        if (zi > z) != (zj > z) and x < (xj - xi) * (z - zi) / (zj - zi) + xi:
            c = not c
        j = i
    return c


def _ring_dist(r, x, z):
    best = float("inf")
    for i in range(len(r)):
        (ax, az), (bx, bz) = r[i - 1], r[i]
        dx, dz = bx - ax, bz - az
        l2 = dx * dx + dz * dz
        t = max(0.0, min(1.0, ((x - ax) * dx + (z - az) * dz) / l2)) if l2 else 0.0
        best = min(best, math.hypot(x - ax - t * dx, z - az - t * dz))
    return best


def _tree_on_lot(lot, x, z, rad):
    xs = [p[0] for p in lot["ring"]]; zs = [p[1] for p in lot["ring"]]
    if x < min(xs) - rad or x > max(xs) + rad or z < min(zs) - rad or z > max(zs) + rad:
        return False
    rings = [lot["ring"], *lot.get("holes", [])]
    if _in_ring(rings[0], x, z) and not any(_in_ring(h, x, z) for h in rings[1:]):
        return True
    return any(_ring_dist(r, x, z) < rad for r in rings)


@pytest.mark.skipif(not world_parking(), reason="world file predates #40: rebuild it with pipeline/osm.py build")
@pytest.mark.parametrize("terrain", ["flat", "measured"])
def test_no_trees_on_car_parks(server, terrain):
    """#72, playtest 2026-10-03: "Keine Bäume auf Parkplatz" — a tree stood in the middle of the Hallenbad bays.
    A tree's footprint is a disc of 0.45 · h (the crown billboards are h · 0.9 wide); it must not overlap any lot."""
    if terrain == "measured" and not MMH.exists():
        pytest.skip("run pipeline/terrain.py first")
    with sync_playwright() as p:
        br = p.chromium.launch(args=ARGS); page = br.new_page(viewport={"width": 320, "height": 180})
        if terrain == "flat":
            page.route(MMH_ROUTE, lambda r: r.fulfill(status=404, body=""))
        page.goto(f"{server}/index.html")
        page.wait_for_function("() => window.__mm && window.__TREES && document.querySelector('#worldstatus')?.textContent", timeout=240000)
        if terrain == "measured":
            page.wait_for_selector("#mmhstatus.real", timeout=240000)
        trees = page.evaluate("() => [...window.__TREES, ...(window.__FOREST || [])].map(([x, z, h]) => [x, z, h])")   # #13: the woods too
        br.close()
    lots = world_parking()
    cells = {}                                        # 64 m buckets of the lots, so ~60 k forest trees stay cheap to check
    for lot in lots:
        xs = [q[0] for q in lot["ring"]]; zs = [q[1] for q in lot["ring"]]
        for i in range(int(min(xs) - 8) // 64, int(max(xs) + 8) // 64 + 1):
            for j in range(int(min(zs) - 8) // 64, int(max(zs) + 8) // 64 + 1):
                cells.setdefault((i, j), []).append(lot)
    bad = [(round(x, 1), round(z, 1), lot.get("name", lot["id"])) for x, z, h in trees
           for lot in cells.get((int(x) // 64, int(z) // 64), []) if _tree_on_lot(lot, x, z, 0.45 * h)]
    assert len(trees) > 1000 and bad == [], bad[:10]


@pytest.mark.skipif(not (WORLD.exists() and MMH.exists()), reason="run pipeline/osm.py build and terrain.py first")
def test_sissle_visible_along_its_course(server):
    """Playtest 2026-10-02: standing on the bridge over the Sissle, the stream could not be seen (flat water chunks on a
    stream that falls 25 m, under the ground for half its length). Along the whole course, seen from above, the water is
    the first surface, and the car gets wet in it."""
    import json, math
    w = json.loads(WORLD.read_text(encoding="utf-8"))
    pts = []
    for st in (s for s in w["streams"] if s["name"] == "Sissle"):
        for (ax, az), (bx, bz) in zip(st["pts"], st["pts"][1:]):
            n = max(1, int(math.dist((ax, az), (bx, bz)) // 40))
            pts += [[ax + (bx - ax) * k / n, az + (bz - az) * k / n] for k in range(n)]
    with sync_playwright() as p:
        br = p.chromium.launch(args=ARGS); page = br.new_page(viewport={"width": 320, "height": 180})
        page.goto(f"{server}/index.html")
        page.wait_for_function("() => window.__mm && window.__mm.waterVisible && document.querySelector('#mmhstatus.real')", timeout=240000)
        res = page.evaluate(f"() => window.__mm.waterVisible({json.dumps(pts)})")
        br.close()
    assert res["checked"] > 60, res
    assert res["visible"] >= 0.97 * res["checked"], res
    assert res["wet"] >= 0.97 * res["checked"], res


@pytest.mark.skipif(not WORLD.exists(), reason="run pipeline/osm.py build first")
def test_hud_bundle(server):
    """#20: help overlay (F1), compass, odometer with reset (K), car on/off (V), turn signals (Q/E), the name of the
    water you are at, Tab held = the whole map, big (#77)."""
    import json, math
    w = json.loads(WORLD.read_text(encoding="utf-8"))
    rhine = next(x for x in w["water"] if x["name"] == "Rhein" and len(x["rings"][0]) > 20)
    rx = sum(p[0] for p in rhine["rings"][0]) / len(rhine["rings"][0]); rz = sum(p[1] for p in rhine["rings"][0]) / len(rhine["rings"][0])
    sis = next(s for s in w["streams"] if s["name"] == "Sissle"); sx, sz = sis["pts"][len(sis["pts"]) // 2]
    with sync_playwright() as p:
        br = p.chromium.launch(args=ARGS); page = br.new_page(viewport={"width": 960, "height": 540})
        page.route(MMH_ROUTE, lambda r: r.fulfill(status=404, body=""))
        page.goto(f"{server}/index.html")
        page.wait_for_function("() => window.__mm && window.__mm.hud && document.querySelector('#worldstatus')?.textContent", timeout=180000)
        page.click("#startbtn")
        hud = lambda: page.evaluate("() => window.__mm.hud()")
        page.keyboard.press("F1"); help_open = hud()["help"]; help_text = page.inner_text("#help")
        page.keyboard.press("F1"); help_closed = hud()["help"]
        x, z = page.evaluate("() => { const c = window.__mm.car(); return [c.x, c.z]; }")
        page.evaluate(f"() => window.__mm.sim({x}, {z}, -Math.PI / 2, 0, 0.02, [])")      # heading -z = north
        page.wait_for_timeout(400); north = hud()["compass"]
        page.evaluate(f"() => window.__mm.sim({x}, {z}, 0, 0, 0.02, [])")                  # heading +x = east
        page.wait_for_timeout(400); east = hud()["compass"]
        page.evaluate(f"() => window.__mm.sim({x}, {z}, 0, 20, 3, [])")
        trip = hud()["trip"]
        # K and the read happen in one task: the car still coasts at 20 m/s, so a frame between the press and the read would already add distance back (#976)
        trip_reset = page.evaluate("() => { window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyK' })); return window.__mm.hud().trip; }"); total = hud()["total"]
        # the shadow follows the toggle in stepCar, i.e. one frame later - and a headless tab only renders while a raf-polled wait drives it, so count frames instead of waiting on the clock
        page.evaluate("() => { window.__frames = 0; const tick = () => { window.__frames++; requestAnimationFrame(tick); }; requestAnimationFrame(tick); }")
        wait_frames = lambda: page.wait_for_function("f0 => window.__frames > f0 + 2", arg=page.evaluate("() => window.__frames"), timeout=60000)
        page.keyboard.press("KeyV"); car_off = hud()["carVisible"]; wait_frames(); shadow_off = hud()["shadowVisible"]
        page.keyboard.press("KeyV"); car_on = hud()["carVisible"]; wait_frames(); shadow_on = hud()["shadowVisible"]
        page.keyboard.press("Comma"); left = hud()["blinker"]; page.keyboard.press("Period"); right = hud()["blinker"]; page.keyboard.press("Period"); off = hud()["blinker"]   # #535: Comma · Period
        page.keyboard.down("Tab"); page.wait_for_function("() => window.__mm.map().full === true", timeout=120000); full_map = page.evaluate("() => window.__mm.map().full"); page.keyboard.up("Tab"); page.wait_for_function("() => window.__mm.map().full === false", timeout=120000); corner_map = page.evaluate("() => window.__mm.map().full")
        page.evaluate(f"() => window.__mm.place({rx}, {rz})"); page.wait_for_function("() => window.__mm.hud().water === 'Rhein'", timeout=60000)
        page.evaluate(f"() => window.__mm.place({sx + sis['w'] / 2 + 8}, {sz})"); page.wait_for_function("() => window.__mm.hud().water === 'Sissle'", timeout=60000)
        br.close()
    assert help_open and not help_closed and "Nitro" in help_text and "Turn signals" in help_text
    assert north.startswith("N ") and east.startswith("E "), (north, east)
    assert 0.04 < trip < 0.08 and trip_reset == 0 and total >= trip, (trip, trip_reset, total)
    assert car_off is False and car_on is True
    assert shadow_off is False and shadow_on is True, (shadow_off, shadow_on)   # V hides the car's ground shadow too (#37)
    assert (left, right, off) == ("left", "right", None)
    assert full_map is True and corner_map is False


def world_forests():
    """#13: the woods in the world file; empty until it is rebuilt with a pipeline that exports them."""
    return json.loads(WORLD.read_text(encoding="utf-8")).get("forests", []) if WORLD.exists() else []


@pytest.mark.skipif(not world_forests(), reason="world file predates #13: rebuild it with pipeline/osm.py build")
def test_forest_loaded(server):
    forests = world_forests()
    info, msgs = load(server, block_world=False)
    f = info["mm"]["counts"]["forest"]
    assert f["polys"] == len(forests) - 1, f   # #214: clearWoods drops the Fridolinsinsel wood (REGION.openWoods)
    assert 20000 <= f["edge"] and 10000 <= f["fill"] and f["edge"] + f["fill"] <= 150000, f   # #461: FOREST_BUDGET.cap in world.js, the fill is no longer thinned
    assert 0 < f["trees"] <= f["edge"] + f["fill"] and f["solid"] == f["trees"] and 100 <= f["tiles"] <= 350, f
    assert "walls" not in f, f
    assert msgs == []
    info, _ = load(server, block_world=True)
    assert "forest" not in info["mm"]["counts"]


def _in_wood(forests, x, z):
    return any(_in_ring(f["ring"], x, z) and not any(_in_ring(h, x, z) for h in f.get("holes", [])) for f in forests)


def _seg_dist(px, pz, ax, az, bx, bz):
    dx, dz = bx - ax, bz - az
    l2 = dx * dx + dz * dz or 1.0
    t = max(0.0, min(1.0, ((px - ax) * dx + (pz - az) * dz) / l2))
    return math.hypot(px - ax - dx * t, pz - az - dz * t)


def _forest_approach(world):
    """A straight wood edge (>= 30 m) with 25 m of open ground in front of it: no road centre line within 25 m (lamps
    and hydrants stand up to w/2 + 15 m from it) and no building within 20 m of the approach line, the start outside
    every wood. Returns (start x, start z, heading, ring)."""
    forests = world["forests"]
    roads = [(a, b) for r in world["roads"] for a, b in zip(r["pts"], r["pts"][1:])]
    houses = [(b["rect"][0], b["rect"][1]) for b in world["buildings"]]
    for f in forests:
        ring = f["ring"]
        for i in range(len(ring)):
            (ax, az), (bx, bz) = ring[i - 1], ring[i]
            length = math.hypot(bx - ax, bz - az)
            if length < 30:
                continue
            mx, mz = (ax + bx) / 2, (az + bz) / 2
            nx, nz = -(bz - az) / length, (bx - ax) / length
            if not _in_wood(forests, mx + nx * 3, mz + nz * 3):           # normal must point into the wood
                nx, nz = -nx, -nz
                if not _in_wood(forests, mx + nx * 3, mz + nz * 3):
                    continue
            samples = [(mx - nx * d, mz - nz * d) for d in range(2, 27, 2)]
            if any(_in_wood(forests, x, z) for x, z in samples):
                continue
            if any(_seg_dist(x, z, *a, *b) < 25 for x, z in samples for a, b in roads if abs(a[0] - x) < 80 and abs(a[1] - z) < 80):
                continue
            if any(math.hypot(hx - x, hz - z) < 20 for x, z in samples for hx, hz in houses):
                continue
            return mx - nx * 25, mz - nz * 25, math.atan2(nz, nx), ring
    pytest.skip("no straight wood edge with open ground in front of it")


GAP_JS = """([sx, sz, th, rc]) => {
  const ux = Math.cos(th), uz = Math.sin(th), px = -uz, pz = ux;
  for (let off = -20; off <= 20; off += 1) {
    const ox = sx + px * off, oz = sz + pz * off; let clear = true;
    for (let d = 0; d <= 60 && clear; d += 0.5) {
      const x = ox + ux * d, z = oz + uz * d, push = window.__mm.pushAt(x, z, window.__mm.probe(x, z).terrain + 0.5);
      clear = Math.hypot(push.dx, push.dz) < 0.01 && window.__mm.probe(x, z).water === null;
    }
    if (clear) return [ox, oz];
  }
  return null;
}"""


@pytest.mark.skipif(not world_forests(), reason="world file predates #13: rebuild it with pipeline/osm.py build")
def test_forest_edge_lets_the_car_in(server):
    """#211: no wall at the wood edge. Driving straight at a wood from 25 m out (from rest, gas held 3 s) through a gap
    between edge trees, the car ends inside the wood, more than 30 m from where it started."""
    world = json.loads(WORLD.read_text(encoding="utf-8"))
    sx, sz, th, ring = _forest_approach(world)
    with sync_playwright() as p:
        br = p.chromium.launch(args=ARGS); page = br.new_page(viewport={"width": 480, "height": 270})
        page.route(MMH_ROUTE, lambda r: r.fulfill(status=404, body=""))
        page.goto(f"{server}/index.html")
        page.wait_for_function("() => window.__mm && window.__mm.sim && window.__mm.counts.forest && document.querySelector('#worldstatus')?.textContent", timeout=240000)
        rc = page.evaluate("() => { const v = window.__mm.vehicle(); return v.collision.r * v.scale; }")
        start = page.evaluate(GAP_JS, [sx, sz, th, rc])
        assert start is not None, "no trunk-free 60 m line through this wood edge"
        r = page.evaluate(f"() => window.__mm.sim({start[0]}, {start[1]}, {th}, 0, 3)")
        inside = page.evaluate(f"() => window.__mm.inWood({r['x']}, {r['z']})")
        br.close()
    assert inside, r
    assert math.hypot(r["x"] - start[0], r["z"] - start[1]) > 30, (r, start)


def _osm_state(server, strip_forests):
    """Load the OSM world, optionally served without its `forests` key (a world built before #13), and read the
    scatter, the forest counts and the number of rectangles the static minimap paints."""
    world = json.loads(WORLD.read_text(encoding="utf-8"))
    if strip_forests:
        world.pop("forests", None)
    body = json.dumps(world)
    with sync_playwright() as p:
        br = p.chromium.launch(args=ARGS); page = br.new_page(viewport={"width": 480, "height": 270})
        page.route(MMH_ROUTE, lambda r: r.fulfill(status=404, body=""))
        page.route("**/data/world_hochrhein.json", lambda r: r.fulfill(status=200, content_type="application/json", body=body))
        page.goto(f"{server}/index.html")
        page.wait_for_function("() => window.__mm && window.__mm.mapBoxes && document.querySelector('#worldstatus')?.textContent", timeout=240000)
        s = page.evaluate("() => ({ layout: window.__mm.layout, trees: window.__TREES.length, forest: window.__mm.counts.forest || null, mapBoxes: window.__mm.mapBoxes() })")
        br.close()
    return s


@pytest.mark.skipif(not world_forests(), reason="world file predates #13: rebuild it with pipeline/osm.py build")
def test_forest_trees_stay_off_the_minimap(server):
    """#211: the forest trunks are solid for the car but are not buildings, so the static minimap (which paints every
    OBB) must draw exactly as many rectangles with the woods as without them."""
    with_woods, without = _osm_state(server, False), _osm_state(server, True)
    assert with_woods["forest"] and with_woods["forest"]["solid"] >= 20000, with_woods
    assert with_woods["mapBoxes"] == without["mapBoxes"], (with_woods["mapBoxes"], without["mapBoxes"])


@pytest.mark.skipif(not WORLD.exists(), reason="run pipeline/osm.py build first")
def test_heuristic_forests_without_osm_woods(server):
    """#13 review: a world file without `forests` (built before #13, or by a pipeline that does not export them) keeps
    the heuristic forests -- height line and fbm patches -- instead of losing every wood but the 12 % scatter."""
    s = _osm_state(server, True)
    assert s["layout"] == "osm" and s["forest"] is None, s
    assert s["trees"] > 2000, s


# #187: the first rAF timestamp is the frame's start, which can precede the performance.now() the loop was armed with
# when the script ran long (a busy box). A negative dt made the chase camera's lerp factor 1-exp(-6*dt) huge and flung the
# camera to ~1e20 m, where gridQuery loops forever: the page froze and every Playwright wait behind it timed out.
EARLY_FIRST_FRAME = """(() => {
  const raf = window.requestAnimationFrame.bind(window); let firstFrame = null;
  window.requestAnimationFrame = cb => raf(t => { if (firstFrame === null) firstFrame = t; cb(t === firstFrame ? t - 8000 : t); });
})();"""


def test_first_frame_before_loop_arming_does_not_fling_the_camera(server):
    with sync_playwright() as p:
        b = p.chromium.launch(args=ARGS)
        page = b.new_page(viewport={"width": 640, "height": 360})
        page.add_init_script(EARLY_FIRST_FRAME)
        page.route(MMH_ROUTE, lambda r: r.fulfill(status=404, body=""))
        page.route("**/data/world_hochrhein.json", lambda r: r.fulfill(status=404, body=""))
        page.goto(f"{server}/index.html")
        page.wait_for_function("() => window.__mm && window.__mm.cam && document.querySelector('#worldstatus')?.textContent", timeout=180000)
        page.wait_for_timeout(1500)   # a few frames, so the early one has been through stepCamera
        d = page.evaluate("() => window.__mm.cam().d")
        b.close()
    assert all(math.isfinite(v) for v in d) and math.hypot(*d) < 100, d
