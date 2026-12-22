"""#901: gable-house facades -- one door at street level, whole windows, plain gable ends, closed roofs. #2225: and no
window cut by a corner, the ground or the wall top, on the flat-roof path too. Slow (Playwright): run in the foreground."""
import json
import math
import re
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

WORLD = Path(__file__).parents[1] / "data" / "world_hochrhein.json"
MMH_ROUTE = "**/data/terrain_hochrhein.mmh"
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
needs_world = pytest.mark.skipif(not WORLD.exists(), reason="run pipeline/osm.py build first")

ROW_IDS = {512632899, 171822953, 171822664, 171822908, 171822930, 171822939, 171822935, 171822913,
           171822943, 171822937, 171822949, 171822938, 171822934, 171822932, 171822933, 171822799}
DOOR_IDS = [171822842, 171822922, 199700571]   # the three reported houses: two on the Hauptstrasse, one on the Winkelackerstrasse
FLAT_BOX_ID = 171822676   # #2225: the reported flat-roof box on the Winkelackerstrasse, ten walls of 2.0 to 12.1 m
FACADE_SILL = 0.2         # world.js FACADE.sill: where a window frame starts within a storey


def open_page(p, server):
    b = p.chromium.launch(args=ARGS); page = b.new_page(viewport={"width": 640, "height": 360})
    page.route(MMH_ROUTE, lambda r: r.fulfill(status=404, body=""))
    page.goto(f"{server}/index.html")
    page.wait_for_function("() => window.__mm && window.__mm.hud && document.querySelector('#worldstatus')?.textContent", timeout=240000)
    return b, page


def door_normal(k, rot):
    """The outward normal (world frame) of facade face k (+z, +x, -z, -x local), as gableHouseWalls winds its corners."""
    c, s = math.cos(rot), math.sin(rot)
    return [(-s, c), (c, s), (s, -c), (-c, -s)][k]


def facade_rows(base, h, ground):
    """world.js facadeRows, mirrored: the storey grid anchored at the door's ground."""
    floor0 = min(max(ground, base), base + max(0, h - 2.2))
    H = base + h - floor0
    if H < 2.2:
        return floor0, 0, 3.0, floor0
    floors = max(1, round(H / 3))
    sh = H / floors
    if sh > 3.5:
        sh = 3.0
    return floor0, floors, sh, floor0 + floors * sh


def gable_path_houses(w):
    """The buildings whose walls gableHouseWalls draws: the gable branch, minus row houses (own box) and landmark-replaced."""
    return [b for b in w["buildings"]
            if b.get("roof") == "gable"
            and not (b.get("hsrc") == "dsm" and b.get("rh", 1) < 0.6)
            and b["id"] not in ROW_IDS]


def is_wall_role(role):
    """a wall role one storey up: the canvas wall, the gable plaster, or a #1399 photo-tile wall (fac_<type>_<n>), never a door"""
    return role in ("wall", "plaster") or (isinstance(role, str) and bool(re.fullmatch(r"fac_[a-z]+_\d+", role)))


def test_is_wall_role_accepts_photo_tile_walls_not_doors():
    """#1211: a #1399 photo-tile wall (fac_<type>_<n>) is a wall; any door role, or nothing, is not."""
    for role in ("wall", "plaster", "fac_farm_1", "fac_house_2", "fac_industrial_1"):
        assert is_wall_role(role), role
    for role in ("wallDoor", "fac_farm_1Door", "fac_house_1Door", "roof", "grass", "", None):
        assert not is_wall_role(role), role


@needs_world
def test_each_gable_house_has_one_door_on_the_ground(server):
    w = json.loads(WORLD.read_text(encoding="utf-8"))
    by_id = {b["id"]: b for b in w["buildings"]}
    with sync_playwright() as p:
        br, page = open_page(p, server)
        replaced = set(page.evaluate("() => window.__mm.counts.chLandmarks.replaced"))
        doors = page.evaluate("() => window.__mm.counts.houseDoors")
        assert doors == len([b for b in gable_path_houses(w) if b["id"] not in replaced]), doors
        assert page.evaluate("() => window.__mm.counts.eraHouseDoors") == 28   # the traced 1952 houses count apart (#530)
        for i in DOOR_IDS:
            b = by_id[i]; cx, cz, bw, bd, rot = b["rect"]
            door = page.evaluate(f"() => window.__mm.houseDoor({i})")
            assert door, i
            n = door_normal(door["k"], rot)
            fx, fz = door["x"] + n[0] * 6, door["z"] + n[1] * 6      # 6 m out, looking at the wall
            tx, tz = door["x"] - n[0] * 1, door["z"] - n[1] * 1      # 1 m in, past the face
            terr_out = page.evaluate(f"() => window.__mm.probe({fx}, {fz}).terrain")
            terr_in = page.evaluate(f"() => window.__mm.probe({tx}, {tz}).terrain")
            base = page.evaluate("(pts) => Math.min(...pts.map(p => window.__mm.probe(p[0], p[1]).terrain))", b["ring"])
            terr_door = page.evaluate(f"() => window.__mm.probe({door['x']}, {door['z']}).terrain")
            floor0, floors, sh, band_top = facade_rows(base, b["h"], terr_door)
            assert abs(door["y"] - floor0) < 0.01, f"{i}: door bottom {door['y']:.2f} != the clamped ground {floor0:.2f}"
            up, up1 = door["y"] + 1.0 - terr_out, door["y"] + 1.0 - terr_in   # up1: absolute height through the door centre
            ground_hit = page.evaluate(f"() => window.__mm.wallRoleAt({fx}, {fz}, {tx}, {tz}, {up}, {up1})")
            upper_hit = page.evaluate(f"() => window.__mm.wallRoleAt({fx}, {fz}, {tx}, {tz}, {up + sh}, {up1 + sh})")
            assert ground_hit == "wallDoor", f"{i}: {ground_hit} at the door, not wallDoor"
            assert is_wall_role(upper_hit), f"{i}: {upper_hit} one storey up -- a door must never repeat"
        br.close()


@needs_world
def test_gable_end_is_plaster(server):
    w = json.loads(WORLD.read_text(encoding="utf-8"))
    b = next(x for x in w["buildings"] if x["id"] == 171822922)   # the middle house of the second report
    cx, cz, bw, bd, rot = b["rect"]
    c, s = math.cos(rot), math.sin(rot)
    x, z = cx + (bw / 2 + 12) * c, cz + (bw / 2 + 12) * s   # 12 m outside the +x gable end, looking at the centre
    up = b["h"] + 0.75 * b["rh"]                            # inside the triangle, above any attic window
    with sync_playwright() as p:
        br, page = open_page(p, server)
        hit = page.evaluate(f"() => window.__mm.wallRoleAt({x}, {z}, {cx}, {cz}, {up})")
        br.close()
    assert hit == "plaster", hit


@needs_world
def test_roof_overhang_hits_from_below(server):
    """A ray rising past the eave, 0.25-0.35 m outside the wall, must hit the roof: the overhang's underside draws (#901)."""
    w = json.loads(WORLD.read_text(encoding="utf-8"))
    by_id = {b["id"]: b for b in w["buildings"]}
    with sync_playwright() as p:
        br, page = open_page(p, server)
        for i in DOOR_IDS:
            b = by_id[i]; cx, cz, bw, bd, rot = b["rect"]
            base = page.evaluate("(pts) => Math.min(...pts.map(p => window.__mm.probe(p[0], p[1]).terrain))", b["ring"])
            eave = base + b["h"]
            n = door_normal(0, rot)                       # the +z local face is an eave face (the ridge runs along w)
            ecx, ecz = cx + (bd / 2) * n[0], cz + (bd / 2) * n[1]   # the eave face's centre on the wall
            x0, z0 = ecx + n[0] * 0.25, ecz + n[1] * 0.25  # 0.25 m outside the wall, 1 m under the eave
            x1, z1 = ecx + n[0] * 0.35, ecz + n[1] * 0.35  # 0.35 m outside, 1 m over the eave
            t0 = page.evaluate(f"() => window.__mm.probe({x0}, {z0}).terrain")
            t1 = page.evaluate(f"() => window.__mm.probe({x1}, {z1}).terrain")
            up, up1 = eave - 1 - t0, eave + 1 - t1         # absolute heights through the overhang
            hit = page.evaluate(f"() => window.__mm.wallRoleAt({x0}, {z0}, {x1}, {z1}, {up}, {up1})")
            assert hit == "roof", f"{i}: {hit} -- the sky would show through the overhang"
        br.close()


@needs_world
def test_no_half_windows(server):
    """#2225: every wall that draws windows ends on a whole column, starts over the ground along it, and stops under the
    wall top -- so no window is cut by a corner, the terrain or the roof edge."""
    with sync_playwright() as p:
        br, page = open_page(p, server)
        layouts = page.evaluate("() => Object.fromEntries(window.__mm.facadeLayoutIds().map(id => [id, window.__mm.facadeLayout(id)]))")
        br.close()
    assert str(FLAT_BOX_ID) in layouts, f"{FLAT_BOX_ID} drew no fitted walls"
    assert len(layouts[str(FLAT_BOX_ID)]) == 10, layouts[str(FLAT_BOX_ID)]   # the ten walls of its footprint ring
    bad = []
    for bid, edges in layouts.items():
        for i, e in enumerate(edges):
            if e["n"] <= 0 or e["k0"] >= e["floors"]:
                continue                                                      # a sliver wall or one with no row left: plain plaster
            sill = e["floor0"] + (e["k0"] + FACADE_SILL) * e["sh"]
            if abs(e["n"] * e["cw"] - e["len"]) > 1e-3:
                bad.append(f"{bid}/{i}: {e['n']} columns of {e['cw']:.3f} m != the {e['len']:.3f} m wall")
            elif sill < e["high"] - 1e-3:
                bad.append(f"{bid}/{i}: the first window sill at {sill:.3f} m is under the ground at {e['high']:.3f} m")
            elif e["floor0"] + e["floors"] * e["sh"] > e["top"] + 1e-3:
                bad.append(f"{bid}/{i}: the rows end at {e['floor0'] + e['floors'] * e['sh']:.3f} m, over the wall top {e['top']:.3f} m")
    assert not bad, f"{len(bad)} walls show a cut window (first 10):\n" + "\n".join(bad[:10])
