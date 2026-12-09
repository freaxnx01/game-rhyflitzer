import era_fields as F
import world_fields as W
from shapely.geometry import LineString, Polygon, box
from shapely.ops import unary_union

SITE = box(0, 0, 400, 150)   # long axis along x

def test_strips_cover_the_site_and_stay_inside():
    s = F.strips(SITE)
    u = unary_union([p for _, p in s])
    assert abs(u.area - SITE.area) < 1.0 and u.difference(SITE.buffer(0.01)).is_empty

def test_strips_run_along_the_long_axis_with_widths_in_range():
    for _, p in F.strips(SITE):
        minx, minz, maxx, maxz = p.bounds
        assert maxz - minz <= F.STRIP_MAX + 0.01            # width across the long axis
        assert maxx - minx <= F.CROSS_MAX + 0.01

def test_strips_are_deterministic_and_use_era_kinds():
    a, b = F.strips(SITE), F.strips(SITE)
    assert [(k, p.wkt) for k, p in a] == [(k, p.wkt) for k, p in b]
    assert {k for k, _ in a} <= set(F.ERA_KINDS) and len({k for k, _ in a}) > 1

def test_layout_keeps_off_keep_out_and_insets_by_half_a_seam():
    road = LineString([(0, 75), (400, 75)]).buffer(4)
    out = F.layout(SITE, road)
    assert out and all(e["src"] == "era" and "dir" in e for e in out)
    for e in out:
        p = Polygon(e["ring"])
        assert not p.intersects(road)
        assert p.area >= W.MIN_AREA
        assert p.within(SITE.buffer(-W.SEAM / 2 + 0.05))

def test_layout_of_a_site_fully_kept_out_is_empty():
    assert F.layout(SITE, SITE.buffer(1)) == []


import copy
import json

from shapely.geometry import Point


def _ring(b):
    x0, z0, x1, z1 = b
    return [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]


def _world_for_keep_out():
    return {
        "era": {"year": 1952},
        "roads": [
            {"pts": [[0, 10], [400, 10]], "w": 6},
            {"pts": [[0, 30], [400, 30]], "w": 6, "modern": True},
            {"pts": [[0, 50], [200, 50]], "w": 6, "keep1952": [[0, 50]]},
        ],
        "rail": [[[0, 70], [400, 70]]],
        "streams": [],
        "forests": [{"ring": _ring((300, 90, 340, 110))}],
        "water": [{"rings": [_ring((200, 90, 240, 110))]}],
        "fields": [{"ring": _ring((100, 90, 140, 110))}],
        "buildings": [{"ring": _ring((20, 90, 40, 110))}],
        "parking": [],
        "props": [],
        "anchors": {"landmarks": {}},
    }


def test_keep_out_holds_old_roads_kept_stretches_rail_forest_water_and_todays_fields():
    ko = F.keep_out_of(_world_for_keep_out())
    for p in [(200, 10), (25, 50), (200, 70), (320, 100), (220, 100), (120, 100), (30, 100)]:
        assert ko.contains(Point(p)), p
    for p in [(200, 30), (150, 50)]:
        assert not ko.contains(Point(p)), p


def _flag_world():
    lot = lambda x: {"ring": _ring((x, 10, x + 10, 20))}
    return {
        "parking": [lot(100), lot(900)],
        "props": [{"x": 50, "z": 50}, {"x": 900, "z": 50}],
        "anchors": {"landmarks": {
            "dsmChimney": {"x": 10, "z": 10}, "plattform": {"x": 20, "z": 20},
            "muenster": {"x": 900, "z": 900}, "noPos": {"name": "x"}}},
    }


def test_flag_site_marks_parking_props_and_landmarks_inside_only():
    w = _flag_world()
    counts = F.flag_site(w, SITE)
    assert counts == {"parking": 1, "props": 1, "landmarks": 1}
    assert w["parking"][0]["modern"] is True and "modern" not in w["parking"][1]
    assert w["props"][0]["modern"] is True and "modern" not in w["props"][1]
    lm = w["anchors"]["landmarks"]
    assert lm["dsmChimney"]["modern"] is True
    assert "modern" not in lm["plattform"] and "modern" not in lm["muenster"]


def test_flag_site_clears_a_stale_flag_outside():
    w = _flag_world()
    w["parking"][1]["modern"] = True
    F.flag_site(w, SITE)
    assert "modern" not in w["parking"][1]


def test_apply_is_idempotent_and_writes_era_fields():
    from geo import Frame
    from shapely.geometry import mapping
    frame = Frame(47.55, 7.95)
    w = _world_for_keep_out()
    w["origin"] = {"lat": 47.55, "lon": 7.95}
    corners = [(0, 0), (400, 0), (400, 150), (0, 150)]
    lonlat = {"type": "Polygon", "coordinates": [[list(map(float, frame.game_to_lonlat(x, z))) for x, z in corners + [corners[0]]]]}
    F.apply(w, lonlat)
    first = json.dumps(w, sort_keys=True)
    counts = F.apply(w, lonlat)
    assert json.dumps(w, sort_keys=True) == first
    assert w["era"]["year"] == 1952 and w["era"]["fields"] and counts["fields"] == len(w["era"]["fields"])
    corridor = LineString([(0, 10), (400, 10)]).buffer(3)
    assert not any(Polygon(e["ring"]).intersects(corridor) for e in w["era"]["fields"])


def test_flag_site_clears_a_stale_flag_on_a_kept_landmark():
    w = _flag_world()
    w["anchors"]["landmarks"]["plattform"]["modern"] = True
    F.flag_site(w, SITE)
    assert "modern" not in w["anchors"]["landmarks"]["plattform"]


def test_flag_site_leaves_a_road_owned_landmark_alone():
    w = _flag_world()
    w["anchors"]["landmarks"]["fridolinsbruecke"] = {"x": 900, "z": 900, "modern": True}
    F.flag_site(w, SITE)
    assert w["anchors"]["landmarks"]["fridolinsbruecke"]["modern"] is True


def test_flag_site_leaves_the_suedspange_signs_alone():
    w = _flag_world()
    lm = w["anchors"]["landmarks"]
    lm["suedspangeBaustelleOst"] = {"x": 900, "z": 50, "modern": True}    # outside the site, flagged by era_roads
    lm["suedspangeFahrverbotOst"] = {"x": 50, "z": 50}                    # inside the site, not flagged
    F.flag_site(w, SITE)
    assert lm["suedspangeBaustelleOst"]["modern"] is True
    assert "modern" not in lm["suedspangeFahrverbotOst"]


SWISS = box(0, 0, 1000, 1000)


def _village_world():
    b = lambda box_, **kw: {"ring": _ring(box_), **kw}
    return {
        "buildings": [b((100, 100, 110, 110)),                   # old, Swiss
                      b((300, 100, 310, 110), modern=True),      # modern, Swiss
                      b((1500, 100, 1510, 110))],                # old, German side
        "parking": [
            {"ring": _ring((105, 105, 125, 115))},    # 0: overlaps the old house by 25 m2 -> stays
            {"ring": _ring((200, 200, 220, 215))},    # 1: Swiss, no old house -> hidden
            {"ring": _ring((300, 100, 320, 110))},    # 2: overlaps only a modern house -> hidden
            {"ring": _ring((1500, 200, 1520, 215))},  # 3: German side -> stays
            {"ring": _ring((500, 500, 510, 510)), "modern": True},  # 4: already flagged (site) -> stays flagged
        ],
    }


def test_flag_village_parking_hides_swiss_lots_without_an_old_house():
    w = _village_world()
    assert F.flag_village_parking(w, SWISS) == 2
    assert [bool(l.get("modern")) for l in w["parking"]] == [False, True, True, False, True]


def test_flag_village_parking_ignores_a_sliver_overlap():
    w = _village_world()
    w["parking"][0]["ring"] = _ring((109.95, 100, 130, 110))   # 0.5 m2 over the old house: not more than 1 m2
    F.flag_village_parking(w, SWISS)
    assert w["parking"][0]["modern"] is True


def test_flag_village_parking_is_idempotent():
    w = _village_world()
    F.flag_village_parking(w, SWISS)
    first = json.dumps(w, sort_keys=True)
    assert F.flag_village_parking(w, SWISS) == 0 and json.dumps(w, sort_keys=True) == first


def test_apply_without_an_outline_skips_the_village_rule():
    from geo import Frame
    frame = Frame(47.55, 7.95)
    w = _world_for_keep_out(); w["origin"] = {"lat": 47.55, "lon": 7.95}
    w.setdefault("parking", [])
    w["parking"] = [{"ring": _ring((2000, 2000, 2010, 2010))}]
    corners = [(0, 0), (400, 0), (400, 150), (0, 150)]
    lonlat = {"type": "Polygon", "coordinates": [[list(map(float, frame.game_to_lonlat(x, z))) for x, z in corners + [corners[0]]]]}
    counts = F.apply(w, lonlat)
    assert "village_parking" not in counts and "modern" not in w["parking"][0]
