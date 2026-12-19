import math
from pathlib import Path

import numpy as np
import pytest
import shapely

import geo
import osm

PBF = Path(__file__).parents[1] / "cache" / "osm" / "hochrhein.osm.pbf"
MMH = Path(__file__).parents[2] / "data" / "terrain_hochrhein.mmh"
pytestmark = pytest.mark.skipif(not PBF.exists(), reason="regional extract not present (see Task 3)")


@pytest.fixture(scope="module")
def world():
    return osm.build_world(PBF, MMH if MMH.exists() else None, geo.CORE_BBOX, geo.DEFAULT_ORIGIN,
                           30.0, 1000.0, Path(__file__).parents[1] / "anchors.json")


def haupt(world):
    return shapely.MultiLineString([r["pts"] for r in world["roads"] if r["n"] == "Hauptstrasse"
                                    and r["cls"] == "tertiary" and len(r["pts"]) > 1])


def test_hauptstrasse_line(world):
    h = haupt(world)
    assert h.distance(shapely.Point(1830, -287)) < 2
    assert h.distance(shapely.Point(1983, -297)) < 2
    east = [p for line in h.geoms for p in line.coords if p[0] > 2900]
    assert any(p[1] > -300 for p in east)          # bends south-east east of x = 2900


def test_climb_markings(world):
    climb = [r for r in world["roads"] if r["id"] in (1239353959, 122368066)]
    assert climb and all(r["mark"] in ("centre", "centre-solid", "cycle-left", "cycle-right") for r in climb)
    village = [r for r in world["roads"] if r["id"] == 1239353383]
    assert village and village[0]["mark"] == "cycle"


def test_counts_and_size(world, tmp_path):
    assert 5500 < len(world["buildings"]) < 7500   # #1721: every building in Stein and the Säckingen Kernstadt (was 1500-2600)
    assert any(b["palette"] == "industrial" for b in world["buildings"])
    assert all(b["id"] != 806132044 for b in world["buildings"])
    assert any(r["id"] == 85692214 and r["bridge"] for r in world["roads"])   # Holzbruecke kept
    assert world["water"] and all(w["rings"] for w in world["water"])
    p = tmp_path / "w.json"
    osm.write_world(p, world)
    assert p.stat().st_size < 6e6
    assert "dsmChimney" in world["anchors"]["landmarks"]


def test_hallenbad_on_its_osm_footprint(world):
    """Playtest 2026-10-01: the Hallenbad Sissila stood 245 m west of its real spot (hand-traced anchor). It sits on the
    OSM footprint (w170395848, Bodenackerstrasse 2) with the footprint's size, and that footprint is not also drawn as a
    generic building."""
    hb = world["anchors"]["landmarks"]["hallenbad"]
    assert abs(hb["x"] - 1968) < 5 and abs(hb["z"] + 374) < 5, hb
    assert hb["size"] == [42.7, 47.1], hb
    assert all(b["id"] != 170395848 for b in world["buildings"])


def test_props(world):
    from collections import Counter
    c = Counter(p["kind"] for p in world["props"])
    assert 1500 <= c["lamp"] <= 2100
    assert 150 <= c["hydrant"] <= 450
    assert 150 <= c["bench"] <= 320
    assert 100 <= c["bin"] <= 220
    lines = [(shapely.LineString(r["pts"]), r["w"]) for r in world["roads"] if len(r["pts"]) > 1]
    tree = shapely.STRtree([g for g, _ in lines])
    for p in world["props"]:
        if p["kind"] not in ("lamp", "hydrant"):
            continue
        pt = shapely.Point(p["x"], p["z"])
        for i in tree.query(pt, predicate="dwithin", distance=10):
            g, w = lines[i]
            assert g.distance(pt) >= w / 2 + 0.5, p


def test_sissle_is_a_stream_line(world):
    """Playtest 2026-10-02: the Sissle was invisible from the bridge over it (flat 500 m water chunks on a stream that
    falls 25 m). It is exported as a line in flow direction, ending at the Rhine."""
    import math
    sissle = [s for s in world["streams"] if s["name"] == "Sissle"]
    assert sissle and sum(sum(math.dist(a, b) for a, b in zip(s["pts"], s["pts"][1:])) for s in sissle) > 3000
    assert all(s["w"] == 12.0 for s in sissle)


def test_rhine_water_is_named(world):
    names = {w["name"] for w in world["water"]}
    assert "Rhein" in names


def test_house_numbers_from_osm(world):
    """#12: numbers come from OSM only -- the way's own tag or address nodes inside the footprint."""
    by_id = {b["id"]: b for b in world["buildings"]}
    assert by_id[155482787]["addr"] == "438"             # own tag, Hauptstrasse 438
    assert by_id[171822862]["addr"] == "5"               # one node inside, Bodenackerstrasse 5
    assert by_id[171822634]["addr"] == "6a–6d"      # Bodenackerstrasse 6: four entrance nodes
    assert world["anchors"]["landmarks"]["hallenbad"]["addr"] == "2"
    # #789: a share, not a count -- the band 1100-1400 went stale as the map grew (2364 buildings, 1625 numbered, 2026-11-10)
    n = sum(1 for b in world["buildings"] if "addr" in b)
    assert 0.55 <= n / len(world["buildings"]) <= 0.8, (n, len(world["buildings"]))
    assert all("street" not in b for b in world["buildings"])


@pytest.fixture(scope="module")
def world_dsm():
    tiles = list((Path(__file__).parents[1] / "cache" / "swisssurface3d").glob("*.tif"))
    if len(tiles) < 10:
        pytest.skip("run osm.py build --dsm-heights once to fetch swissSURFACE3D")
    return osm.build_world(PBF, MMH if MMH.exists() else None, geo.CORE_BBOX, geo.DEFAULT_ORIGIN,
                           30.0, 1000.0, Path(__file__).parents[1] / "anchors.json", "cache")


def test_building_heights_from_the_surface(world_dsm):
    """#17: on the Swiss side most houses get a measured height instead of the 6 m default."""
    import statistics
    ch = [b for b in world_dsm["buildings"] if b["ring"][0][1] > -600 or b["ring"][0][0] > 0]   # roughly south of the Rhine
    dsm = [b for b in world_dsm["buildings"] if b.get("hsrc") == "dsm"]
    assert len(dsm) >= 0.6 * len(ch), (len(dsm), len(ch))
    hs = [b["h"] for b in dsm]
    assert 3.0 <= statistics.median(hs) <= 12.0 and max(hs) < 80


def test_bodenacker_quarter_heights(world_dsm):
    """Playtest 2026-10-02 / #34: Bodenackerstrasse 6 (w171822634) has 8 storeys, main roof about 25.5 m over the
    ground, and is the tallest building in Sisseln; w1326045746 (apartments) is missing from the 2020 surface and keeps
    its OSM/default height instead of a 2.5 m shed."""
    by_id = {b["id"]: b for b in world_dsm["buildings"]}
    tall = by_id[171822634]
    # #34: the main roof is at 25.4-25.6 m over the ground (rooftop plant to 27.8 m); ground inside the outline pulled the
    # old 10th percentile down to 22.8 m
    assert tall.get("hsrc") == "dsm" and tall["roof"] == "flat" and 24.5 <= tall["h"] <= 26.5, (tall["h"], tall["roof"])
    new = by_id[1326045746]
    assert "hsrc" not in new and new["h"] == 12.0, new["h"]


def test_bodenacker_6_is_the_tallest_in_sisseln(world_dsm):
    """#34: no building inside Sisseln's boundary is taller than Bodenackerstrasse 6, and the eaves fix pushes nothing
    region-wide above the tallest measured building (32.5 m, w155170807)."""
    from shapely.ops import polygonize, unary_union
    lines = [shapely.LineString(b["pts"]) for b in world_dsm["boundaries"] if "Sisseln" in b["names"]]
    sisseln = max(polygonize(unary_union(lines)), key=lambda p: p.area)
    by_id = {b["id"]: b for b in world_dsm["buildings"]}
    tall = by_id[171822634]
    inside = [b for b in world_dsm["buildings"] if sisseln.contains(shapely.Point(b["rect"][0], b["rect"][1]))]
    assert len(inside) > 100 and tall in inside
    taller = [(b["id"], b["h"]) for b in inside if b is not tall and b["h"] >= tall["h"]]
    assert not taller, taller
    assert max(b["h"] for b in world_dsm["buildings"] if b.get("hsrc") == "dsm") <= 33.5   # #1721: w155170810 (33.0 m), the twin of w155170807 in the Säckingen Kernstadt, is measured too


BODENACKER_FLAT = {512632899, 171822953, 171822664, 171822908, 171822930, 171822939, 171822935, 171822913, 171822799}
BODENACKER_GABLE = {171822943, 171822937, 171822949, 171822938, 171822933, 171822934, 171822932}


def test_bodenacker_row_houses_roof_from_the_ridge(world_dsm):
    """#43 (player, 2026-10-02): Bodenackerstrasse 3, 4, 7, 8, 11, 13, 15, 16, 17 have flat roofs, 10, 12, 14, 18, 20, 21
    pitched ones. The footprint heuristic said flat for every 36 x 13 m block; the measured ridge decides now."""
    by_id = {b["id"]: b for b in world_dsm["buildings"]}
    assert by_id[171822908]["roof"] == "flat" and by_id[171822908]["rh"] < 0.6          # 8a–8f
    assert by_id[171822934]["roof"] == "gable" and by_id[171822934]["rh"] >= 1.5        # 20a–20f
    assert by_id[171822799]["roof"] == "flat" and by_id[171822799]["addr"] == "16a–16c"  # the three-house row
    assert {i: by_id[i]["roof"] for i in BODENACKER_FLAT} == dict.fromkeys(BODENACKER_FLAT, "flat")
    assert {i: by_id[i]["roof"] for i in BODENACKER_GABLE} == dict.fromkeys(BODENACKER_GABLE, "gable")
    assert all(by_id[i]["h"] >= 6.0 for i in BODENACKER_FLAT | BODENACKER_GABLE)        # eaves untouched (#34 is separate)


def test_parking(world):
    """#40: the Hallenbad car parks are exported with bay lines; capacity caps the bays; underground lots are skipped."""
    by_id = {}
    for p in world["parking"]:
        by_id.setdefault(p["id"], []).append(p)
    hb = by_id[26648737][0]
    assert hb["name"] == "Hallenbad-Parkplatz" and hb["bays"] >= 20 and len(hb["lines"]) >= 40 and "sign" in hb
    assert 1 <= by_id[282853090][0]["bays"] <= 18
    assert by_id[290671997][0]["bays"] >= 20
    assert 250 <= len(world["parking"]) <= 400
    houses = shapely.STRtree([shapely.Polygon(b["ring"]).buffer(-0.3) for b in world["buildings"]])   # a line along a wall is fine
    for p in world["parking"]:
        for ax, az, bx, bz in p["lines"]:
            seg = shapely.LineString([(ax, az), (bx, bz)])
            assert not any(houses.geometries[i].intersection(seg).length > 0.5 for i in houses.query(seg)), p["id"]


KEPT_46 = {390621357, 25835477, 92036948, 25049518, 199241726, 171822808, 171822721}


def test_issue46_landmark_buildings_are_kept(world):
    """#46: named landmark buildings far from main roads are kept by id (anchors.json keep_buildings); the
    Kursaal building and the Aqualon Therme were already in the world and stay."""
    ids = {b["id"] for b in world["buildings"]}
    assert KEPT_46 <= ids, KEPT_46 - ids
    assert {91592556, 92039355} <= ids


def test_gemeinde_boundaries(world):
    """#48: admin_level 8 member ways as lines, with both Gemeinde names."""
    b = world["boundaries"]
    assert 20 <= len(b) <= 40
    assert all(x["names"] and all(x["names"]) and len(x["pts"]) >= 2 for x in b)
    se = [x for x in b if x["id"] == 123001743]                  # Sisseln | Eiken
    assert se and all(x["names"] == ["Eiken", "Sisseln"] for x in se)
    line = shapely.MultiLineString([x["pts"] for x in se])
    assert line.distance(shapely.Point(3079.8, -274.3)) < 2      # where it crosses the Hauptstrasse


def test_issue81_landi_tower_anchor(world):
    """#81: the LANDI silo tower (Sisslerstrasse 19.1, Eiken, w197688923) is an anchor with its measured height, and its
    footprint is not also drawn as a generic building."""
    t = world["anchors"]["landmarks"]["landiTurm"]
    assert abs(t["x"] - 1832.7) < 2 and abs(t["z"] - 627.7) < 2, t
    assert t["h"] == 56 and t["kind"] == "silo" and t["size"] == [35.4, 12.6] and t["addr"] == "19.1", t
    assert abs(t["rot"] - 1.4346) < 1e-3, t
    assert all(b["id"] != 197688923 for b in world["buildings"])


def test_rail_bridges_over_laufenburgerstrasse(world):
    """#76: both tracks cross Laufenburgerstrasse (Sisseln) on bridges (OSM w35583301, w1496246793, layer 1)."""
    near = [b for b in world["railBridges"] if shapely.LineString(b["pts"]).distance(shapely.Point(1569.7, 625)) < 6]
    assert len(near) == 2 and all(b["layer"] == 1 for b in near), near
    # #42's game-made decks over the Südspange cutting are not OSM bridges: they are checked in test_suedspange_*
    cut = shapely.union_all([shapely.LineString(g["pts"]).buffer(g["hw"] + 24 + 0.5) for g in world["grades"]])
    osm = [b for b in world["railBridges"] if not shapely.LineString(b["pts"]).within(cut)]
    german = [b for b in osm if max(z for _, z in b["pts"]) < 42]      # #1421: the Hochrheinbahn on the German bank
    assert 8 <= len(osm) - len(german) <= 18
    assert 6 <= len(german) <= 14, len(german)
    # no bridge piece left in rail; compare segments, since plain track between two bridges has only bridge end points
    seg = lambda line: {frozenset((tuple(a), tuple(b))) for a, b in zip(line, line[1:])}
    bridge_segs = set().union(*(seg(b["pts"]) for b in world["railBridges"]))
    assert not any(seg(line) & bridge_segs for line in world["rail"])


def test_forests(world):
    """#13: the woods (Sisslerwald, Tafeljura, Schwarzwald slopes) as merged outlines with every road cut out."""
    f = world["forests"]
    assert 120 <= len(f) <= 220, len(f)
    polys = [shapely.Polygon(p["ring"], p.get("holes", [])) for p in f]
    area = sum(p.area for p in polys)
    assert 14.0e6 <= area <= 17.5e6, area
    assert sum(len(p["ring"]) + sum(len(h) for h in p.get("holes", [])) for p in f) <= 9000
    sisslerwald = shapely.box(1925, -310, 3782, 518)                     # the wood south-east of Sisseln, unnamed in OSM
    assert sum(p.intersection(sisslerwald).area for p in polys) >= 0.8e6
    roads = [(shapely.LineString(r["pts"]), r["w"]) for r in world["roads"] if len(r["pts"]) > 1]
    tree = shapely.STRtree([g for g, _ in roads])
    reach = max(w for _, w in roads) / 2 + 5                              # the widest road's corridor, so motorways are examined too
    for p in f:
        for x, z in [v for r in [p["ring"], *p.get("holes", [])] for v in r[::7]]:   # every 7th vertex, holes included
            pt = shapely.Point(x, z)
            for i in tree.query(pt, predicate="dwithin", distance=reach):
                g, w = roads[i]
                assert g.distance(pt) >= w / 2 + 4.5, (x, z)


def test_issue205_food_truck_stands_off_the_road_on_the_hauptstrasse(world_south):
    """#205: the food truck stands at the Hauptstrasse pin in Eiken (within the 8 m verge move), 7.1 x 2.4 m, on no
    building and clear of every carriageway."""
    t = world_south["anchors"]["landmarks"]["foodTruck"]
    assert t["kind"] == "foodTruck"
    assert abs(t["x"] - 1921.6) < 10 and abs(t["z"] - 2249.8) < 10, t
    c, s = math.cos(t["rot"]), math.sin(t["rot"])
    rect = shapely.Polygon([(t["x"] + ox * c - oz * s, t["z"] + ox * s + oz * c)
                            for ox, oz in [(-3.55, -1.2), (3.55, -1.2), (3.55, 1.2), (-3.55, 1.2)]])
    assert not any(shapely.Polygon(b["ring"]).intersects(rect) for b in world_south["buildings"]), "the truck stands on no building"
    for r in world_south["roads"]:
        if r["bridge"] or len(r["pts"]) < 2:
            continue
        assert shapely.LineString(r["pts"]).distance(rect) >= r["w"] / 2 - 0.2, ("the van blocks the road", r["n"])


def _lines(world, rid):
    return shapely.MultiLineString([r["pts"] for r in world["roads"] if r["id"] == rid and len(r["pts"]) > 1])


def _off(line, pts, tol=2.0):
    return [p for p in pts if line.distance(shapely.Point(p)) > tol]


def test_suedspange_route(world):
    """#42: K295 junction -> DSM tracks -> field path -> DSM road -> field path -> Geuerenstrasse -> Sisslerstrasse."""
    s12, s3, s4, fv = (_lines(world, i) for i in (-42001, -42003, -42004, -42005))
    assert not _off(s12, [(1528, 409), (1441, 483), (1240, 574), (954.2, 567.6), (953.4, 497.0), (736, 502), (514, 498)])
    assert 1100 < s12.length < 1200, s12.length
    assert not _off(s3, [(514, 498), (511.1, 440), (450, 397), (353.4, 420.3)])
    assert not _off(s4, [(32.8, 402.1), (174.3, 410.2), (353.4, 420.3)])
    assert not _off(fv, [(514, 498), (514.4, 748.6), (625.4, 815.8)])
    by = lambda i: [r for r in world["roads"] if r["id"] == i]
    assert all(r["n"] == "Südspange" and r["w"] == 8.0 and r["cls"] == "tertiary" for r in by(-42001))
    assert all(r["n"] == "Südspange" and r["w"] == 7.0 for r in by(-42003))
    assert all(r["n"] == "Geuerenstrasse" and r["w"] == 7.0 for r in by(-42004))
    assert all(r["n"] == "Zufahrt Freiverlad" and r["w"] == 6.0 for r in by(-42005))
    path = _lines(world, -42002)
    assert all(r["w"] == 3.0 and r["cls"] == "cycleway" and r["n"] == "" for r in by(-42002))
    assert path.distance(shapely.Point(1075, 566.3)) < 1.5          # 7.5 m north of the E-W field-path leg


def test_suedspange_replaces_the_osm_ribbons(world):
    assert not [r for r in world["roads"] if r["id"] == 52017693]   # OSM Geuerenstrasse
    svc = _lines(world, 118856572)
    assert svc.distance(shapely.Point(736, 502)) > 3                 # reused DSM road stretch gone
    assert svc.distance(shapely.Point(512, 200)) < 2                 # its leg north to the Rhine stays
    dsm = _lines(world, 183354680)
    g = shapely.LineString(world["grades"][0]["pts"])
    assert dsm.is_empty or dsm.distance(g) >= 9.5 + 24 - 1
    assert any(abs(x - 514) < 1 and abs(z - 498) < 1 and r >= 4.3 for x, z, r in world["junctions"])


def test_suedspange_grade_decks_and_signs(world):
    (g,) = world["grades"]
    assert g["hw"] == 9.5 and math.dist(g["pts"][0], (1528, 409)) < 1
    (t0, c0), (t1, c1), (t2, c2) = g["ctl"]
    assert (t0, c0, c1, c2) == (0, 0, 6.5, 0) and 340 < t1 < 352 and 480 < t2 < 505
    band = shapely.LineString(g["pts"]).buffer(g["hw"] + 24 - 0.5)
    assert not [p for p in world["rail"] if shapely.LineString(p).intersects(band)]     # no track left in the cut
    decks = [b for b in world["railBridges"] if shapely.LineString(b["pts"]).distance(shapely.Point(1240, 574)) < 15]
    assert len(decks) >= 5 and all(b["layer"] == 1 for b in decks), decks
    kinds = [lm["kind"] for lm in world["anchors"]["landmarks"].values()]
    assert kinds.count("baustelle") == 2 and kinds.count("fahrverbot") == 2


ANCHORS = Path(__file__).parents[1] / "anchors.json"
SOUTH_NODES = {240030566, 191017638}   # place nodes Schupfart and Frick: only the #47 cut reaches them
SOUTH_BUDGET = 12e6                     # bytes, world JSON (spec D2)


def _extract_covers_the_south() -> bool:
    import osmium
    seen = {o.id for o in osmium.FileProcessor(str(PBF), osmium.osm.NODE) if o.id in SOUTH_NODES}
    return seen == SOUTH_NODES


@pytest.fixture(scope="module")
def world_south():
    if not _extract_covers_the_south():
        pytest.skip("extract predates the south extension (#47): human step H1 + plan Task 8")
    return osm.build_world(PBF, MMH if MMH.exists() else None, geo.DEFAULT_BBOX, geo.DEFAULT_ORIGIN,
                           30.0, 1000.0, ANCHORS)


def _clip():
    f = geo.Frame(*geo.DEFAULT_ORIGIN)
    xs, zs = f.to_game([geo.DEFAULT_BBOX[0], geo.DEFAULT_BBOX[2]], [geo.DEFAULT_BBOX[3], geo.DEFAULT_BBOX[1]])
    return float(xs[0]), float(zs[0]), float(xs[1]), float(zs[1])


def test_south_bbox_and_airfield_anchor(world_south):
    assert world_south["bbox"] == list(geo.DEFAULT_BBOX)
    a = world_south["anchors"]["landmarks"]["flugplatzSchupfart"]
    assert shapely.box(*_clip()).contains(shapely.Point(a["x"], a["z"]))
    assert any(lb["t"] == "SCHUPFART" for lb in world_south["anchors"]["labels"])


def test_south_has_roads_buildings_and_woods_in_the_strip(world_south):
    """Schupfart, Frick and Oeschgen are driveable; the Tafeljura woods continue south of the old edge (z ~ 2034)."""
    strip = shapely.box(-4689, 2100, 4777, _clip()[3])
    assert sum(1 for r in world_south["roads"] if any(strip.contains(shapely.Point(p)) for p in r["pts"])) > 150
    assert sum(1 for b in world_south["buildings"] if strip.contains(shapely.Point(b["ring"][0]))) > 200
    woods = sum(shapely.Polygon(p["ring"], p.get("holes", [])).intersection(strip).area for p in world_south["forests"])
    assert woods > 4e6, woods


def test_south_world_fits_the_budget(world_south, tmp_path):
    p = tmp_path / "w.json"
    osm.write_world(p, world_south)
    assert p.stat().st_size <= SOUTH_BUDGET, p.stat().st_size


def test_issue229_no_stream_ribbon_lies_on_a_road(world):
    """#229: the canal beside the Hauptstrasse was a 10 m ribbon over the carriageway edge."""
    flat = ("footway", "path", "steps", "cycleway")
    roads = [(shapely.LineString(r["pts"]), r["w"]) for r in world["roads"]
             if not r["bridge"] and r["cls"] not in flat and len(r["pts"]) > 1]
    for s in world["streams"]:
        ribbon = shapely.LineString(s["pts"]).buffer(s["w"] / 2, cap_style="flat")
        for line, w in roads:
            assert ribbon.intersection(line.buffer(w / 2)).area <= 1.0, (s["name"], s["w"])


def test_roundabout_has_oneway_and_lanes(world):
    ring = [r for r in world["roads"] if r["id"] == 672824132]
    assert ring and all(r["oneway"] is True and r["lanes"] == 2 for r in ring)


def test_public_buildings_drawn_by_hand_stay_out(world):
    """#761: public footprints are kept now, except where the game draws its own model: the Münster's neighbours, the stations of
    Stein and Sisseln, and the Reformierte Kirche Stein (#715 swissBUILDINGS3D landmark with its own collider)."""
    ids = {b["id"] for b in world["buildings"]}
    assert not ids & {162862443, 162862441, 1280041307, 183386655, 88836292}
