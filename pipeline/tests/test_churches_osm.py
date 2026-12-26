"""#1717: churches of the Zürich PoC frame, selected from OSM -> poc/webgpu-zuerich/landmarks-churches.yaml."""
import json

import pytest
import shapely

import churches_osm as C

FRAME = {"e0": 2679000.0, "n0": 1244000.0, "e1": 2687500.0, "n1": 1250500.0}


def sq(e, n, s):  # square outline, side s
    return [[e, n], [e + s, n], [e + s, n + s], [e, n + s]]


@pytest.mark.parametrize("tags", [{"building": "church"}, {"building": "cathedral"}, {"building": "chapel"},
                                  {"building": "yes", "amenity": "place_of_worship", "religion": "christian"}])
def test_is_candidate_churchTags_true(tags):
    assert C.is_candidate(tags)


@pytest.mark.parametrize("tags", [{"building": "yes", "amenity": "place_of_worship", "religion": "muslim"},
                                  {"amenity": "place_of_worship", "religion": "christian"}, {"building": "house"}])
def test_is_candidate_otherTags_false(tags):
    assert not C.is_candidate(tags)


def test_is_bell_tower_towerTags_true():
    assert C.is_bell_tower({"building": "bell_tower"})
    assert C.is_bell_tower({"man_made": "tower", "tower:type": "bell_tower"})


def test_is_bell_tower_otherTags_false():
    assert not C.is_bell_tower({"building": "house"})
    assert not C.is_bell_tower({"man_made": "tower", "tower:type": "observation"})


def test_select_churches_towerWithin3m_joinsPolygon():
    nave = {"id": 1, "type": "way", "tags": {"building": "church", "name": "St. X"}, "ring_lv95": sq(2683000, 1247000, 20)}
    tower = {"id": 2, "type": "way", "tags": {"building": "bell_tower"}, "ring_lv95": sq(2683022, 1247005, 6)}
    entries, _ = C.select_churches([nave], [tower], set(), FRAME)
    poly = shapely.Polygon(entries[0]["select"]["polygon"])
    assert poly.contains(shapely.Polygon(tower["ring_lv95"])) and poly.contains(shapely.Polygon(nave["ring_lv95"]))
    assert entries[0]["id"] == "church-1"


def test_select_churches_towerFarther_notJoined():
    nave = {"id": 1, "type": "way", "tags": {"building": "church"}, "ring_lv95": sq(2683000, 1247000, 20)}
    tower = {"id": 2, "type": "way", "tags": {"building": "bell_tower"}, "ring_lv95": sq(2683030, 1247005, 6)}
    entries, _ = C.select_churches([nave], [tower], set(), FRAME)
    assert not shapely.Polygon(entries[0]["select"]["polygon"]).intersects(shapely.Polygon(tower["ring_lv95"]))


def test_select_churches_handReplaced_skippedWithReason():
    church = {"id": 36916418, "type": "way", "tags": {"building": "church"}, "ring_lv95": sq(2683000, 1247000, 30)}
    entries, skipped = C.select_churches([church], [], {36916418}, FRAME)
    assert entries == [] and skipped == [{"id": "church-36916418", "reason": "hand landmark"}]


def test_select_churches_under120m2OrOutsideFrame_skipped():
    small = {"id": 5, "type": "way", "tags": {"building": "chapel"}, "ring_lv95": sq(2683000, 1247000, 10)}
    outside = {"id": 6, "type": "way", "tags": {"building": "church"}, "ring_lv95": sq(2690000, 1247000, 20)}
    entries, skipped = C.select_churches([small, outside], [], set(), FRAME)
    assert entries == [] and {s["reason"] for s in skipped} == {"under 120 m²", "outside frame"}


def test_select_churches_entry_hasMinCountExpectAndBlockMode():
    church = {"id": 7, "type": "way", "tags": {"building": "church"}, "ring_lv95": sq(2683000, 1247000, 20)}
    entry = C.select_churches([church], [], set(), FRAME)[0][0]
    assert entry["expect"] == {"min_count": 1} and entry["mode"] == "block"


def test_select_churches_relation_usesRPrefix():
    church = {"id": 9, "type": "relation", "tags": {"building": "church"}, "ring_lv95": sq(2683000, 1247000, 20)}
    entry = C.select_churches([church], [], set(), FRAME)[0][0]
    assert entry["id"] == "church-r9"


# --- to_yaml_entries -----------------------------------------------------------------------------------------------

GRID = {"x0": -7376, "z0": -3628, "size": 500, "cols": 23, "rows": 15}
ORIGIN = {"E": 2683375.0097175282, "N": 1247374.9992174963}


def test_to_yaml_entries_namedChurch_keepsOsmName():
    church = {"id": 1, "type": "way", "tags": {"building": "church", "name": "St. Anton"}, "ring_lv95": sq(2683000, 1247000, 20)}
    entry = C.select_churches([church], [], set(), FRAME)[0][0]
    yaml_entries = C.to_yaml_entries([entry], {}, GRID, ORIGIN)
    assert yaml_entries[0]["name"] == "St. Anton"


def test_to_yaml_entries_unnamedChurch_fallsBackToGenericName():
    church = {"id": 2, "type": "way", "tags": {"building": "chapel"}, "ring_lv95": sq(2683000, 1247000, 20)}
    entry = C.select_churches([church], [], set(), FRAME)[0][0]
    yaml_entries = C.to_yaml_entries([entry], {}, GRID, ORIGIN)
    assert yaml_entries[0]["name"] == "Kirche 2"


def test_to_yaml_entries_gwrYear_andTileLookedUp():
    church = {"id": 61412467, "type": "way", "tags": {"building": "church", "name": "St. Anton"},
              "ring_lv95": sq(2683000, 1247000, 20)}
    entry = C.select_churches([church], [], set(), FRAME)[0][0]
    tiles_gwr = {"14_6": {"61412467": {"year": 1908, "gkat": 1060, "gklas": 1220}}}
    yaml_entries = C.to_yaml_entries([entry], tiles_gwr, GRID, ORIGIN)
    assert yaml_entries[0]["meta"]["year"] == 1908
    assert yaml_entries[0]["meta"]["tile"] == "14_6"
    assert yaml_entries[0]["meta"]["osm"] == 61412467


# --- read_osm / CLI --------------------------------------------------------------------------------------------------

META = {"origin": {"E": ORIGIN["E"], "N": ORIGIN["N"]}}


def node(osm_id, lon_lat, **tags):
    body = "".join(f'<tag k="{k}" v="{v}"/>' for k, v in tags.items())
    return f'<node id="{osm_id}" lat="{lon_lat[1]}" lon="{lon_lat[0]}">{body}</node>'


def way(way_id, node_ids, closed=True, **tags):
    refs = [*node_ids, node_ids[0]] if closed else node_ids
    body = "".join(f'<nd ref="{n}"/>' for n in refs) + "".join(f'<tag k="{k}" v="{v}"/>' for k, v in tags.items())
    return f'<way id="{way_id}">{body}</way>'


def relation(relation_id, way_ids, **tags):
    body = "".join(f'<member type="way" ref="{w}" role="outer"/>' for w in way_ids) \
        + "".join(f'<tag k="{k}" v="{v}"/>' for k, v in tags.items())
    return f'<relation id="{relation_id}">{body}</relation>'


def write_osm(tmp_path, *items):
    path = tmp_path / "cut.osm"
    path.write_text('<?xml version="1.0" encoding="UTF-8"?><osm version="0.6">' + "".join(items) + "</osm>", encoding="utf-8")
    return path


def square_nodes(start_id, e, n, s):
    corners = [(e, n), (e + s, n), (e + s, n + s), (e, n + s)]
    from pyproj import Transformer
    to_wgs84 = Transformer.from_crs("EPSG:2056", "EPSG:4326", always_xy=True)
    lons_lats = [to_wgs84.transform(ce, cn) for ce, cn in corners]
    return [node(start_id + i, ll) for i, ll in enumerate(lons_lats)], list(range(start_id, start_id + 4))


def test_read_osm_churchWay_readsOutline(tmp_path):
    nodes, ids = square_nodes(100, 2683000, 1247000, 20)
    church_way = way(1, ids, building="church", name="Test Church")
    outlines, towers = C.read_osm(write_osm(tmp_path, *nodes, church_way), META)
    assert len(outlines) == 1 and outlines[0]["id"] == 1 and outlines[0]["tags"]["name"] == "Test Church"
    assert towers == []


def test_read_osm_standaloneBellTower_readsAsTower(tmp_path):
    nodes, ids = square_nodes(100, 2683000, 1247000, 6)
    tower_way = way(1, ids, man_made="tower", **{"tower:type": "bell_tower"})
    outlines, towers = C.read_osm(write_osm(tmp_path, *nodes, tower_way), META)
    assert outlines == []
    assert len(towers) == 1 and towers[0]["id"] == 1


def test_read_osm_multipolygonRelation_readsOutlineAsRelation(tmp_path):
    nodes, ids = square_nodes(100, 2683000, 1247000, 20)
    outer_way = way(1, ids)
    church_relation = relation(9, [1], building="church", type="multipolygon", name="St. Relation")
    outlines, towers = C.read_osm(write_osm(tmp_path, *nodes, outer_way, church_relation), META)
    assert towers == []
    assert len(outlines) == 1 and outlines[0]["id"] == 9 and outlines[0]["type"] == "relation"
    assert outlines[0]["tags"]["name"] == "St. Relation"


def test_main_writesTheChurchesYaml(tmp_path):
    nodes, ids = square_nodes(100, 2683000, 1247000, 20)
    church_way = way(1, ids, building="church", name="Test Church")
    pbf = write_osm(tmp_path, *nodes, church_way)
    meta = tmp_path / "meta.json"
    meta.write_text(json.dumps(META), encoding="utf-8")
    frame = tmp_path / "index.json"
    frame.write_text(json.dumps({"frame": {"x0": -7376, "x1": 4124, "z0": -3628, "z1": 3872},
                                 "tile": GRID}), encoding="utf-8")
    replaces = tmp_path / "replaces.json"
    replaces.write_text(json.dumps({}), encoding="utf-8")
    out = tmp_path / "landmarks-churches.yaml"
    assert C.main(["--pbf", str(pbf), "--meta", str(meta), "--frame", str(frame),
                   "--replaces", str(replaces), "--tiles", str(tmp_path / "tiles-missing"), "--out", str(out)]) == 0
    import yaml
    written = yaml.safe_load(out.read_text(encoding="utf-8"))
    assert written["crs"] == "EPSG:2056"
    assert [lm["name"] for lm in written["landmarks"]] == ["Test Church"]
    assert written["skipped"] == []
