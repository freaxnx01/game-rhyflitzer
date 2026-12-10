"""#76: rail bridges over roads become decks, the road dips into a cut underneath, level crossings stay level."""
import json
import math
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).parents[1]
WORLD = ROOT / "data" / "world_hochrhein.json"
MMH = ROOT / "data" / "terrain_hochrhein.mmh"
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
# both Laufenburgerstrasse track bridges (OSM w35583301, w1496246793) exactly as the pipeline writes them
LAUFENBURGER = [[[1546.7, 633.0], [1580.3, 626.0]], [[1580.7, 619.1], [1547.5, 626.1]]]
CROSS = (1569.7, 625.0)
# a skewed deck (Hauptstrasse Stein, sin ~0.55) and one capped by a side road (Kapfstrasse / Bahnhofstrasse), as in main's rail
HAUPTSTRASSE_STEIN = [[[-198.0, 1090.1], [-212.2, 1088.3], [-230.1, 1086.6]], [[-195.4, 1094.2], [-210.8, 1092.2], [-227.0, 1090.7]]]
KAPFSTRASSE = [[[-4037.9, 541.8], [-4023.8, 550.2]], [[-4025.0, 554.1], [-4040.0, 544.9]]]
LEVEL = [(1857.6, 566.8)]          # railway=level_crossing node 651841741
# (1228, 564), the DSM crossing, is in the Südspange cutting since #42: its tracks are on a deck
needs_world = pytest.mark.skipif(not (WORLD.exists() and MMH.exists()), reason="run pipeline/osm.py build and terrain.py first")


def served_world() -> str:
    """Before the #76 rebuild main's world has no railBridges: move the two known bridge pieces out of rail, as the pipeline does."""
    w = json.loads(WORLD.read_text(encoding="utf-8"))
    if "railBridges" not in w:
        assert all(p in w["rail"] for p in LAUFENBURGER), "Laufenburgerstrasse bridge pieces not found in rail"
        w["rail"] = [p for p in w["rail"] if p not in LAUFENBURGER]
        w["railBridges"] = [{"pts": p, "layer": 1} for p in LAUFENBURGER]
    return json.dumps(w)


def run(server, script, body=None):
    body = body or served_world()
    with sync_playwright() as p:
        b = p.chromium.launch(args=ARGS); page = b.new_page(viewport={"width": 480, "height": 270})
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.route("**/data/world_hochrhein.json", lambda r: r.fulfill(status=200, content_type="application/json", body=body))
        page.goto(f"{server}/index.html")
        page.wait_for_selector("#mmhstatus.real", timeout=240000)
        page.wait_for_function("() => window.__mm && window.__mm.crossings && window.__mm.place", timeout=240000)
        page.click("#startbtn", timeout=180000)
        out = script(page)
        b.close()
    assert errors == [], errors
    return out


@needs_world
def test_laufenburgerstrasse_underpass(server):
    def script(page):
        r = {"xs": page.evaluate("() => window.__mm.crossings()")}
        page.evaluate(f"() => window.__mm.place({CROSS[0]}, 628.2)")
        page.wait_for_timeout(500)
        r["under"] = page.evaluate("() => window.__mm.car()")
        r["deck"] = page.evaluate("() => window.__mm.ground(1569.7, 628.2, 1e4)")
        r["on_deck"] = page.evaluate("() => window.__mm.sim(1552, 631.9, Math.atan2(-7, 33.6), 6, 2, [])")   # coast ~12 m: holding W runs off the 34 m deck
        r["drive"] = page.evaluate("() => window.__mm.sim(1565.5, 675, Math.atan2(619.9 - 675, 1569.8 - 1565.5), 12, 6)")
        r["level"] = page.evaluate(f"() => {json.dumps(LEVEL)}.map(([x, z]) => window.__mm.cutDepth(x, z))")
        r["hits"] = page.evaluate("() => [window.__mm.rayHits(1569.7, 645), window.__mm.rayHits(1569.7, 628.2)]")
        return r
    r = run(server, script)
    print(json.dumps(r, indent=1))
    here = [c for c in r["xs"] if math.hypot(c["x"] - CROSS[0], c["z"] - CROSS[1]) < 15]
    assert len(here) == 2 and all(c["road"] == "Laufenburgerstrasse" for c in here), here
    assert all(c["clearance"] >= 4.45 for c in here), here
    assert all(c["railGap"] < 0.3 for c in here), here
    assert not r["under"]["bridge"] and r["deck"] - r["under"]["y"] >= 1.2 + 4.45 - 0.05, (r["under"], r["deck"])
    assert r["on_deck"]["bridge"] and r["on_deck"]["y"] > r["deck"] - 1.0, r["on_deck"]
    assert r["drive"]["z"] < 600 and not r["drive"]["bridge"], r["drive"]              # drove under both decks
    assert r["level"] == [0]
    assert not any(math.hypot(c["x"] - x, c["z"] - z) < 30 for c in r["xs"] for x, z in LEVEL)
    ramp, deck = r["hits"]
    assert ramp["roadOsm"] >= ramp["grass"] - 0.005, ramp                              # grass stays under the road in the cut
    assert deck["stone"] - deck["roadOsm"] >= 1.2 + 4.45 - 0.1, deck                   # the drawn deck clears the drawn road


@needs_world
def test_every_underpass_has_headroom(server):
    xs = run(server, lambda page: page.evaluate("() => window.__mm.crossings()"))
    print(json.dumps(xs, indent=1))
    assert len(xs) >= 2
    # #120: side roads descend with the cut, so nothing caps it any more and every underpass has the full headroom;
    # #996: a swissTLM3D deck sits at its measured height with at least TLM_CLEAR_MIN (world.js) under it
    TLM_CLEAR_MIN = 3.0
    need = lambda c: TLM_CLEAR_MIN if c.get("tlm") else 4.45
    bad = [c for c in xs if (c["clearance"] < need(c) and c["depth"] < 5.99) or c["railGap"] >= 0.3]
    assert not bad, bad
    assert not [c for c in xs if c["capped"]], [(c["road"], c["capped"]) for c in xs if c["capped"]]
    assert not [c for c in xs if c["unsettled"]], [(c["road"], c["x"], c["z"]) for c in xs if c["unsettled"]]   # review of #156
    print("arms:", [(c["road"], c["arms"]) for c in xs])


# #119 capped these; with #120 their side roads descend instead (crossing positions on the rebuilt world)
# #1202: real heights (swissTLM3D) -- three of #119's four caps no longer have a side road inside their (shallower) cut: Kapfstrasse's
# 1.3 m cut ramps out 9-10 m before the Bahnhofstrasse junction (t 669-671 of 680), Hauptstrasse Stein's 0.4 m one 5.5 m and
# Laufenburgerstrasse north's 1.2 m one 5 m after the junction at their start (spans t 5.5-99, t 5-40). Only Stein's still has them.
FORMER_CAPS = {"unnamed road by Bahndammstrasse": (-886, 1207)}


@needs_world
def test_side_roads_descend_with_the_cut(server):
    """#120: at the four places #119 capped, the side roads joining inside the cut descend with it. Every arm starts at the
    floor of the road it leaves, climbs without a step and meets the ground where it ends; a car drives up out of one."""
    def script(page):
        arms = page.evaluate("() => window.__mm.arms()")
        # #1151: real heights (swissTLM3D) -- the Rohrmatt crossing no longer cuts, so the drive takes the longest arm of any road
        longest = [(a, k) for a in arms for k in (0, 1)]
        assert longest, "no arm in the rebuilt world"
        a, k = max(longest, key=lambda p: p[0]["reach"][p[1]])
        prof = a["sides"][k]; (x0, z0), (x1, z1) = prof[0][3:5], prof[min(5, len(prof) - 1)][3:5]
        drive = page.evaluate(f"() => window.__mm.sim({x0}, {z0}, {math.atan2(z1 - z0, x1 - x0)}, 6, 4)")
        return {"arms": arms, "drive": drive, "from": [x0, z0], "xs": page.evaluate("() => window.__mm.crossings()")}
    r = run(server, script)
    arms = r["arms"]
    print(json.dumps([(a["road"], a["crossing"], round(a["f0"], 2), a["grade"], a["reach"], a["stop"]) for a in arms]))
    for name, (x, z) in FORMER_CAPS.items():
        if not any(math.hypot(c["x"] - x, c["z"] - z) < 15 and c["depth"] > 0 for c in r["xs"]):
            continue   # #1151: real heights (swissTLM3D) -- no cut there any more, so no side road has to descend
        assert any(math.hypot(a["crossing"][0] - x, a["crossing"][1] - z) < 15 for a in arms), name
    for a in arms:
        for k, prof in enumerate(a["sides"]):
            assert prof[0][1] <= a["f0"] + 0.2, (a["road"], prof[0])                        # starts at the floor it leaves
            for p, q in zip(prof, prof[1:]):
                assert abs(q[1] - p[1]) <= 0.3, (a["road"], p, q)                           # no step along the arm
            if a["stop"][k] == "ground":
                assert prof[-1][5] >= prof[-1][2] - 0.3, (a["road"], prof[-1])             # its own floor has climbed out to the ground by its end
    d = r["drive"]
    assert math.hypot(d["x"] - r["from"][0], d["z"] - r["from"][1]) >= 15 and d["speed"] > 2, d   # up and out of the trough


@needs_world
def test_arms_out_of_budget_run_out_to_the_ground(server):
    """Review of #156: an arm that ends on its budget is still below the ground there. Past its end the road must not step
    back up to the uncut ground: the cut's depth (uncut mesh - terrain) shrinks by at most 0.3 m per metre and is gone
    within 30 m. Measured on the depth, not the height, so a road that climbs steeply on its own is not blamed on the cut."""
    arms = run(server, lambda page: page.evaluate("() => window.__mm.arms()"))
    budget = [(a, k) for a in arms for k in (0, 1) if a["stop"][k] == "budget"]
    print(json.dumps([(a["road"], a["crossing"], a["reach"][k], [[s, round(m - t, 2)] for s, t, m in a["past"][k]]) for a, k in budget]))
    if not budget:   # #1151: real heights (swissTLM3D) -- the cuts are shallower, no arm runs out of budget in the Hochrhein world any more
        pytest.skip("no arm ends on its budget in the current world: the case this test guards is gone")
    for a, k in budget:
        past = a["past"][k]
        assert past[-1][0] > a["reach"][k] + 5, (a["road"], a["reach"][k], past[-1])            # the road goes on past the end
        for (s0, t0, m0), (s1, t1, m1) in zip(past, past[1:]):
            assert abs((m1 - t1) - (m0 - t0)) <= 0.3 * (s1 - s0) + 1e-6, (a["road"], a["crossing"], s0, m0 - t0, s1, m1 - t1)
        assert past[-1][2] - past[-1][1] <= 0.05, (a["road"], a["crossing"], past[-1])              # back on the ground


@needs_world
def test_trough_walls(server):
    """#119: stone walls line the Laufenburgerstrasse cut on both sides; they stop a car in the trough and on the ground beside
    it, not one on the rail deck above; one run per side for the two decks; the road stays the top surface in the trough."""
    def script(page):
        ws = page.evaluate("() => window.__mm.walls()")
        near = [w for w in ws if math.hypot(w["x"] - CROSS[0], w["z"] - CROSS[1]) < 60]
        under = min((w for w in near if w["under"]), key=lambda w: math.hypot(w["x"] - CROSS[0], w["z"] - CROSS[1]))
        open_ = max((w for w in near if not w["under"]), key=lambda w: w["top"] - w["floor"])
        at = lambda w, d: (w["x"] - w["nx"] * d, w["z"] - w["nz"] * d)            # d m from the wall centre towards the road
        r = {"near": near}
        x, z = at(under, 1.5); r["trough"] = page.evaluate(f"() => window.__mm.pushAt({x}, {z}, {under['floor'] + 0.1})")
        r["deck"] = page.evaluate(f"() => window.__mm.pushAt({x}, {z}, {under['top'] + 1.2})")
        x, z = at(open_, -1.5); r["parapet"] = page.evaluate(f"() => window.__mm.pushAt({x}, {z}, {open_['top'] - 0.9})")
        # across the road in the trough: x of the road centre from the drive line (1565.5, 675) -> (1569.8, 619.9)
        r["across"] = page.evaluate("""() => [-0.5, 0, 0.5].flatMap((f) => [640, 632, 625].map((z) => {
            const x = 1565.5 + (675 - z) * 4.3 / 55.1, h = window.__mm.rayHits(x + f * 4.5, z); return [h.grass, h.roadOsm]; }))""")
        return r
    r = run(server, script)
    near = r["near"]
    assert {w["side"] for w in near} == {-1, 1}, near
    assert any(w["under"] for w in near) and any(not w["under"] for w in near)
    for a in near:                                                                      # the two decks share one wall run per side
        assert not any(b is not a and b["side"] == a["side"] and math.hypot(b["x"] - a["x"], b["z"] - a["z"]) < 1.0 for b in near), a
    assert math.hypot(r["trough"]["dx"], r["trough"]["dz"]) > 0.01, r["trough"]           # the wall stops a car in the trough
    assert math.hypot(r["deck"]["dx"], r["deck"]["dz"]) < 0.01, r["deck"]                 # but not one on the deck above it
    assert math.hypot(r["parapet"]["dx"], r["parapet"]["dz"]) > 0.01, r["parapet"]       # the parapet stops a car beside the trough
    for grass, road in r["across"]:
        assert road is not None and (grass is None or grass <= road + 0.005), r["across"]


def dseg(x, z, pts):
    best = math.inf
    for (ax, az), (bx, bz) in zip(pts, pts[1:]):
        vx, vz = bx - ax, bz - az
        t = max(0.0, min(1.0, ((x - ax) * vx + (z - az) * vz) / ((vx * vx + vz * vz) or 1e-9)))
        best = min(best, math.hypot(x - ax - t * vx, z - az - t * vz))
    return best


@needs_world
def test_walls_follow_skewed_decks_and_leave_side_roads_open(server):
    """#119, review of #121: a wall piece is under a deck where the deck itself passes over it, not where the road's centre
    line is under the deck -- at a skewed crossing the two are metres apart. Under a deck the wall stops at the deck's
    underside and a car on the deck drives over it; beside a deck it carries the parapet. No wall stands in a side road."""
    w = json.loads(served_world())
    extra = HAUPTSTRASSE_STEIN + KAPFSTRASSE
    if any(p in w["rail"] for p in extra):                                               # main's world before the #119 rebuild
        assert all(p in w["rail"] for p in extra), "Hauptstrasse Stein / Kapfstrasse bridge pieces not found in rail"
        w["rail"] = [p for p in w["rail"] if p not in extra]
        w["railBridges"] += [{"pts": p, "layer": 1} for p in extra]
    decks = [b["pts"] for b in w["railBridges"]]
    # per wall piece: the deck surface right above it, and a car on the track (the deck's centre line) above the piece
    ws = run(server, lambda page: page.evaluate("""(decks) => window.__mm.walls().map((w) => {
        let best = null; for (const pts of decks) for (let i = 0; i < pts.length - 1; i++) {
          const [ax, az] = pts[i], [bx, bz] = pts[i + 1], vx = bx - ax, vz = bz - az, t = Math.max(0, Math.min(1, ((w.x - ax) * vx + (w.z - az) * vz) / (vx * vx + vz * vz)));
          const x = ax + vx * t, z = az + vz * t, d = Math.hypot(w.x - x, w.z - z); if (!best || d < best.d) best = { d, x, z }; }
        const g = window.__mm.ground(w.x, w.z, 1e4), gt = window.__mm.ground(best.x, best.z, 1e4);
        return { ...w, deckTop: g, pushDeck: w.under ? window.__mm.pushAt(best.x, best.z, gt + 0.1) : null }; })""", decks), json.dumps(w))
    haupt = [x for x in ws if math.hypot(x["x"] + 212, x["z"] - 1090) < 30]
    assert {x["side"] for x in haupt if x["under"]} == {-1, 1}, haupt                    # the skewed deck has walls under it on both sides
    for x in ws:
        d = min(dseg(x["x"], x["z"], p) for p in decks)
        if d <= 2.75:                                                                   # the deck surface is right above the piece
            assert x["under"], (d, x)
            assert x["top"] <= x["deckTop"] - 0.25, (d, x)                                # stays under the deck surface (at a deck end the ground behind may top the underside)
            assert math.hypot(x["pushDeck"]["dx"], x["pushDeck"]["dz"]) < 0.01, (d, x)   # a car on the track passes over it
        elif d >= 2.75 + 1.5:
            assert not x["under"], (d, x)
        for r in w["roads"]:
            assert dseg(x["x"], x["z"], r["pts"]) >= r["w"] / 2 + 1.0, (r["n"], x)        # no wall in a road's corridor
        # review of #156: the whole piece, ends included, keeps 0.25 m of slack to that bound for every other road (walls are
        # trimmed there on a 0.25 m sampling, so a trim threshold equal to the asserted bound leaves pieces sitting right on it)
        ends = [(x["x"] + k * math.cos(x["rot"]) * x["len"] / 2, x["z"] + k * math.sin(x["rot"]) * x["len"] / 2) for k in (-1, 1)]
        for r in (r for k, r in enumerate(w["roads"]) if k != x["road"]):            # road = its index in the world
            for ex, ez in ends:
                assert dseg(ex, ez, r["pts"]) >= r["w"] / 2 + 1.0 + 0.25, (r["n"], round(dseg(ex, ez, r["pts"]) - r["w"] / 2, 3), x)


@needs_world
def test_no_open_cut_faces(server):
    """#120: wherever a cut network lowers the ground by more than 0.3 m outside every road corridor, a trough wall stands
    -- along the side roads and at the corners where they leave the cut road's trough.

    One kind of point is not counted (world.js sharedTrough, unit-tested on its own): a point whose two nearest road
    corridors face each other across it with their edges less than margin + wall + margin (4 m) apart. The issue's other
    rule -- no wall in any road's corridor -- makes a wall impossible there: the two roads share one trough and there is no
    bank between them to retain. In the world this is the ~30 m where Bahndammstrasse and the service road beside it run
    1.85-2.84 m apart (64 points; PR #156 comment "Status: test_side_roads_descend_with_the_cut green", option (a), chosen
    by the user). Junction corners do not qualify (their roads meet, they do not face each other); nothing else is relaxed."""
    r = run(server, lambda page: page.evaluate("() => window.__mm.openCutFaces()"))
    print(json.dumps({k: v for k, v in r.items() if k not in ("troughPts", "slopePts")}))
    assert r["checked"] > 0, r
    assert r["count"] == 0, r
    # #844: banks at an at-grade corner whose run end was dropped stay a shallow grass slope (measured max 0.81 m, Stein). #1202: real
    # heights (swissTLM3D) -- the Stein cut no longer reaches that corner, so the world may have no such slope at all
    assert r["slopeMax"] <= 1.0, r["slopePts"][:30]


@needs_world
def test_koenigsweg_trail_bend_has_a_knee_wall(server):
    """#1681: the outer side of the 46° Königsweg -> trail bend (#388) is retained by one wall piece; no run of either
    road reaches it (the Königsweg's end cap blocks the trail's run), so a knee piece closes the chord between them."""
    ws = run(server, lambda page: page.evaluate("() => window.__mm.walls()"))
    print("wall pieces:", len(ws))
    # the coverage rule __mm.openCutFaces uses: within len/2 + 0.3 along the piece, wall/2 + 0.3 across it (UNDERPASS.wall = 2)
    x, z = 4613.5, 5584.2
    covers = lambda w: (abs((x - w["x"]) * math.cos(w["rot"]) + (z - w["z"]) * math.sin(w["rot"])) <= w["len"] / 2 + 0.3
                        and abs(-(x - w["x"]) * math.sin(w["rot"]) + (z - w["z"]) * math.cos(w["rot"])) <= 1.0 + 0.3)
    assert any(covers(w) for w in ws), "no wall piece retains the outer side of the Königsweg -> trail bend"


# #844: south of Stein the service road w1216639317 leaves the main road's cut where that cut is still at grade; the end
# pieces of both roads' runs at that corner stopped cars at the lane edge 8 m before the real cut
STEIN_CORNER = [(-887.91, 1177.73), (-887.64, 1177.95)]          # service road's north run end, main road's west run end
STEIN_KEEP = [(-888.54, 1185.99), (-888.15, 1185.4), (-889.94, 1177.70)]   # real cut wall, its corner piece, service run
KAPF_KEEP = [(-4006.27, 615.65), (-4001.34, 607.53)]              # PR#886's rule dropped these and opened 1.88 m faces
TESTER = (-881.7, 1143.9)                                         # 2.66 m west of the centre line
LANE = (-880.45, 1143.9)                                          # the southbound lane's centre


def bearing_th(bearing):
    """The game's P.th for a compass bearing (index.html: bearing = atan2(cos th, -sin th))."""
    return math.atan2(-math.cos(math.radians(bearing)), math.sin(math.radians(bearing)))


def speed_drops(track, start_z, until_z):
    """Steps (0.25 s apart) that lose more than 2.5 m/s before until_z."""
    return [(a, b) for a, b in zip([[start_z, 13.9]] + track, track) if b[0] < until_z and a[1] - b[1] > 2.5]


@needs_world
def test_stein_south_corner_has_no_wall_stub(server):
    def script(page):
        r = {"walls": page.evaluate("() => window.__mm.walls()"), "slopes": page.evaluate("() => window.__mm.slopes()")}
        for name, (x, z), bearing, until in (("lane", LANE, 186.4, 3.5), ("tester", TESTER, 188.0, 2.0)):
            r[name] = page.evaluate("""([x, z, th, until]) => { const out = [];
                for (let i = 1; i * 0.25 <= until + 1e-9; i++) { window.__mm.setDamage(0); const s = window.__mm.sim(x, z, th, 13.9, i * 0.25); out.push([s.z, s.speed]); }
                return { track: out, wrecked: window.__mm.damage().wrecked }; }""", [x, z, bearing_th(bearing), until])
        return r
    r = run(server, script)
    print(json.dumps({k: v for k, v in r.items() if k != "walls"}))
    near = lambda ws, p: [w for w in ws if math.hypot(w["x"] - p[0], w["z"] - p[1]) < 1.0]
    for p in STEIN_CORNER:
        assert not near(r["walls"], p), near(r["walls"], p)
    # #1202: real heights (swissTLM3D) -- the 1.1 m Stein cut ramps out at z ~1190-1197, 13 m north of the corner: no run reaches it,
    # so neither the corner's slope nor STEIN_KEEP's walls (z 1177-1186) exist; the drives below still guard #844
    for p in KAPF_KEEP:
        assert near(r["walls"], p), p
    lane = r["lane"]["track"]
    assert not speed_drops(lane, LANE[1], 1222) and max(z for z, _ in lane) > 1215, lane   # road bends at z 1222.8
    tester = r["tester"]["track"]
    assert not speed_drops(tester, TESTER[1], 1182), tester                                 # real cut starts at z ~1182
    assert max(z for z, _ in tester) >= 1182, tester


# #147: Kapfstrasse (OSM w165734589) climbs ~8.5 % away from its rail deck (crossing at t ~659 of 680). The main cut's back ramp
# ends on its budget at t ~576, still 1.25 m under the ground: measured 2026-12-06, the terrain dropped 1.47 m in 1 m there.
KAPF_ROAD = 165734589
KAPF_BACK = (560, 620)          # arc length along the road, 40-100 m behind the deck, the ramp's end inside


@needs_world
def test_kapfstrasse_back_ramp_runs_out_without_a_step(server):
    pts = next(r["pts"] for r in json.loads(WORLD.read_text(encoding="utf-8"))["roads"] if r["id"] == KAPF_ROAD)

    def script(page):
        return page.evaluate("""([pts, t0, t1]) => {
            const segs = []; let acc = 0;
            for (let i = 0; i < pts.length - 1; i++) { const l = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]); segs.push([acc, l, i]); acc += l; }
            const at = (t) => { for (const [s0, l, i] of segs) if (t <= s0 + l) { const f = (t - s0) / l; return [pts[i][0] + f * (pts[i + 1][0] - pts[i][0]), pts[i][1] + f * (pts[i + 1][1] - pts[i][1])]; } return pts[pts.length - 1]; };
            const out = [];
            for (let t = t0; t <= t1; t += 1) { const [x, z] = at(t); out.push([t, window.__mm.terrainAt(x, z), window.__mm.cutDepth(x, z)]); }
            return out; }""", [pts, *KAPF_BACK])

    prof = run(server, script)
    steps = [(a[0], round(b[1] - a[1], 2)) for a, b in zip(prof, prof[1:]) if abs(b[1] - a[1]) > 0.6]
    assert not steps, steps
    assert max(d for _, _, d in prof if d is not None) > 1.0, prof          # the cut still reaches the old ramp end
    assert abs(prof[0][2] or 0) < 0.05, prof[:15]                           # and ends on the ground before t 560
