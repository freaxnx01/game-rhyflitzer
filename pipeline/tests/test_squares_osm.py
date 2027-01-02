"""#1719: Zürich's squares and pedestrian areas from OSM (Overpass) -- classify/polygons/dissolve/records on plain
Overpass-shaped dicts (no network, no pbf); `fetch`/`main_with` with a fake `post`, so a retry never really sleeps."""
import json

import pytest
import requests
import shapely

import geo
import squares_osm as S

FRAME = geo.Frame(47.371939, 8.542539)


def _lonlat(x, z):
    lon, lat = FRAME.game_to_lonlat(x, z)
    return {"lon": float(lon), "lat": float(lat)}


def _rect_geometry(x0, z0, x1, z1):
    corners = [(x0, z0), (x1, z0), (x1, z1), (x0, z1), (x0, z0)]
    return [_lonlat(x, z) for x, z in corners]


def _way(id_, tags, x0, z0, x1, z1):
    return {"type": "way", "id": id_, "tags": tags, "geometry": _rect_geometry(x0, z0, x1, z1)}


def pedestrian_area_way(id_=123, x0=100, z0=100, x1=110, z1=110):
    return _way(id_, {"highway": "pedestrian", "area": "yes"}, x0, z0, x1, z1)


def square_way(id_=501, x0=0, z0=0, x1=10, z1=10):
    return _way(id_, {"place": "square"}, x0, z0, x1, z1)


def square_way_at_origin(id_=777):
    return square_way(id_, 0, 0, 10, 10)


def area_highway_way_overlapping(id_=502):
    """Overlaps the eastern half of square_way()'s default 0..10 box, `area:highway` so it wins the overlap (A6)."""
    return _way(id_, {"area:highway": "pedestrian", "surface": "sett"}, 5, 0, 15, 10)


def water_ring_covering_all_but_a_1m_strip():
    """World-metre ring (as data/global.json's water[].rings already are) covering all of square_way()'s 0..10 box
    but a 0.1 x 10 m strip along its western edge."""
    return [[0.1, 0], [10, 0], [10, 10], [0.1, 10], [0.1, 0]]


def relation_with_hole(id_=900, outer_id=901, inner_id=902):
    outer = [(0, 0), (40, 0), (40, 40), (0, 40), (0, 0)]
    inner = [(15, 15), (25, 15), (25, 25), (15, 25), (15, 15)]
    return {
        "type": "relation",
        "id": id_,
        "tags": {"place": "square"},
        "members": [
            {"type": "way", "ref": outer_id, "role": "outer", "geometry": [_lonlat(x, z) for x, z in outer]},
            {"type": "way", "ref": inner_id, "role": "inner", "geometry": [_lonlat(x, z) for x, z in inner]},
        ],
    }


def test_classify_sources_tones_and_skips():
    assert S.classify({"area:highway": "pedestrian"}) == ("area_highway", "slabs")
    assert S.classify({"area:highway": "footway", "surface": "sett"}) == ("area_highway", "sett")
    assert S.classify({"highway": "pedestrian", "area": "yes", "surface": "asphalt"}) == ("pedestrian", "asphalt")
    assert S.classify({"highway": "pedestrian", "type": "multipolygon"}) == ("pedestrian", "slabs")
    assert S.classify({"place": "square", "surface": "unhewn_cobblestone"}) == ("square", "sett")
    assert S.classify({"highway": "pedestrian"}) is None            # a loop path, not an area
    assert S.classify({"area:highway": "traffic_island"}) is None
    assert S.classify({"area:highway": "primary"}) is None
    assert S.classify({"place": "square", "surface": "fine_gravel"}) is None
    assert S.classify({"place": "square", "surface": "grass"}) is None
    assert S.classify({"highway": "pedestrian", "area": "yes", "bridge": "yes"}) is None
    assert S.classify({"highway": "pedestrian", "area": "yes", "layer": "1"}) is None
    assert S.classify({"place": "square", "covered": "yes"}) is None
    assert S.classify({"place": "square", "bridge": "no", "layer": "0"}) == ("square", "slabs")


def test_records_sechselaeutenplatz_isPavedInQuartzite():
    assert S.records([relation_with_hole(id_=15900079)], FRAME, [])[0]["tone"] == "quartzite"
    assert S.records([relation_with_hole()], FRAME, [])[0]["tone"] == "slabs"


def test_relation_keeps_its_inner_ring_as_a_hole():
    rec = S.records([relation_with_hole()], FRAME, [])[0]
    assert len(rec["holes"]) == 1
    assert abs(shapely.Polygon(rec["ring"], rec["holes"]).area - 1500) < 15


def test_dissolve_priority_leaves_no_overlap():
    recs = S.records([square_way(), area_highway_way_overlapping()], FRAME, [])
    polys = [shapely.Polygon(r["ring"], r["holes"]) for r in recs]
    assert sum(p.area for p in polys) == pytest.approx(shapely.union_all(polys).area, rel=1e-3)
    assert {r["tone"] for r in recs} == {"slabs", "sett"}


def test_water_is_cut_out_and_slivers_dropped():
    recs = S.records([square_way()], FRAME, [water_ring_covering_all_but_a_1m_strip()])
    assert recs == []          # the 1 m² rest is under MIN_AREA


def test_ways_list_the_outline_way_ids_and_ids_are_stable():
    rec = S.records([pedestrian_area_way(id_=123)], FRAME, [])[0]
    assert rec["ways"] == [123] and rec["id"] == "w123"


def test_minus_water_selfCrossingWaterRing_stillCuts():
    # data/global.json's water has self-crossing rings (union_all raised "unable to assign free hole to a shell"
    # on the real frame, #1634's av_walks.py hit the same thing): each ring is repaired before the union.
    bow_tie = [[0, 0], [10, 10], [10, 0], [0, 10], [0, 0]]  # covers the western half of square_way()'s 0..10 box
    recs = S.records([square_way()], FRAME, [bow_tie])
    assert recs and shapely.Polygon(recs[0]["ring"], recs[0]["holes"]).area < 100 - 1


def test_world_coordinates_match_the_frame():
    rec = S.records([square_way_at_origin()], FRAME, [])[0]
    assert min(abs(x) + abs(z) for x, z in rec["ring"]) < 0.5   # a corner on the origin


def test_fetch_failure_raises_and_writes_nothing(tmp_path):
    meta = tmp_path / "meta.json"
    meta.write_text(json.dumps({"bbox": {"lonlat": [8.444245, 47.336555, 8.597857, 47.405432]},
                                 "origin": {"lat": 47.371939, "lon": 8.542539}}), encoding="utf-8")
    global_ = tmp_path / "global.json"
    global_.write_text(json.dumps({"water": []}), encoding="utf-8")
    out = tmp_path / "squares.json"

    def post(*a, **k):
        raise requests.ConnectionError("down")

    with pytest.raises(RuntimeError, match="Overpass"):
        S.main_with(post, ["--meta", str(meta), "--global", str(global_), "--out", str(out)], sleep=lambda s: None)
    assert not out.exists()
