"""#2685: Zürich tram lines and stops, from OSM `route=tram` relations, -> data/tram-lines.json (TRL1).

Plain dicts built directly in metres (`identity` stands in for the lon/lat -> world projection): `chain_ways` and
`build_lines` are the contract; `parse_overpass` only reshapes an Overpass JSON doc into the same dicts, and `main`
only wires argv / the OSM fetch to them. No network in these tests.
"""
import json
import math

import pytest

import tram_lines_osm as L

FRAME = (0.0, -50.0, 2000.0, 50.0)


def identity(lon, lat):
    return lon, lat


def way(way_id, nodes, **tags):
    return way_id, {"nodes": nodes, "tags": tags}


def node(node_id, x, z, **tags):
    return node_id, {"x": x, "z": z, "tags": tags}


def relation(rel_id, members, **tags):
    return {"id": rel_id, "tags": {"route": "tram", "type": "route", **tags}, "members": members}


def member(ref, role=""):
    return {"type": "way", "ref": ref, "role": role}


# ---------------------------------------------------------------------------
# chain_ways
# ---------------------------------------------------------------------------

def test_chain_ways_reversed_member_gives_running_direction():
    ways = dict([way(1, [1, 2]), way(2, [3, 2]), way(3, [3, 4])])
    rel = relation(10, [member(1), member(2), member(3)])
    assert [s["nodes"] for s in L.chain_ways(rel, ways)] == [[1, 2, 3, 4]]

    ways_reversed = dict([way(1, [2, 1]), way(2, [3, 2]), way(3, [3, 4])])
    assert [s["nodes"] for s in L.chain_ways(rel, ways_reversed)] == [[1, 2, 3, 4]]


def test_chain_ways_platform_and_stop_members_are_ignored():
    ways = dict([way(1, [1, 2]), way(2, [2, 3]), way(100, [1, 2])])
    rel = relation(10, [
        member(1), {"type": "node", "ref": 50, "role": "stop"},
        {"type": "way", "ref": 100, "role": "platform"}, member(2),
    ])
    assert [s["nodes"] for s in L.chain_ways(rel, ways)] == [[1, 2, 3]]


def test_chain_ways_bridgeTag_splitsIntoASeparateSegment():
    ways = dict([way(1, [1, 2]), way(2, [2, 3], bridge="yes"), way(3, [3, 4])])
    rel = relation(10, [member(1), member(2), member(3)])
    segments = L.chain_ways(rel, ways)
    assert [(s["nodes"], s["kind"]) for s in segments] == [
        ([1, 2], None), ([2, 3], "bridge"), ([3, 4], None),
    ]


# ---------------------------------------------------------------------------
# build_lines
# ---------------------------------------------------------------------------

def test_build_lines_leaving_the_frame_keeps_the_longest_run():
    nodes = dict([
        node(1, 100.0, 0.0), node(2, 700.0, 0.0),      # run A: 600 m, inside
        node(3, 5000.0, 0.0), node(4, 5100.0, 0.0),    # outside the frame
        node(5, 1000.0, 0.0), node(6, 1900.0, 0.0),    # run B: 900 m, inside
    ])
    ways = dict([way(1, [1, 2, 3, 4, 5, 6])])
    rel = relation(10, [member(1)], ref="7", to="Nowhere")
    lines = L.build_lines([rel], ways, nodes, FRAME)
    assert len(lines) == 1
    assert lines[0]["pts"] == [[1000.0, 0.0], [1900.0, 0.0]]


def test_build_lines_under_500_m_in_frame_is_skipped():
    nodes = dict([node(1, 0.0, 0.0), node(2, 499.0, 0.0), node(3, 0.0, 0.0), node(4, 501.0, 0.0)])
    ways = dict([way(1, [1, 2]), way(2, [3, 4])])
    short = relation(10, [member(1)], ref="A", to="Short")
    long = relation(11, [member(2)], ref="C", to="Long")
    nodes_long = dict([node(3, 0.0, 0.0), node(4, 501.0, 0.0)])
    lines = L.build_lines([short, long], ways, {**nodes, **nodes_long}, FRAME)
    assert [line["ref"] for line in lines] == ["C"]
    assert lines[0]["pts"] == [[0.0, 0.0], [501.0, 0.0]]


def test_build_lines_short_variant_same_direction_is_dropped():
    nodes = dict([node(1, 0.0, 0.0), node(2, 500.0, 0.0), node(3, 1000.0, 0.0)])
    ways = dict([way(1, [1, 2, 3]), way(2, [1, 2])])
    long = relation(10, [member(1)], ref="7", to="Long")
    short = relation(11, [member(2)], ref="7", to="Short")
    lines = L.build_lines([long, short], ways, nodes, FRAME)
    assert len(lines) == 1
    assert lines[0]["id"] == 10
    assert lines[0]["pts"] == [[0.0, 0.0], [500.0, 0.0], [1000.0, 0.0]]


def test_build_lines_opposite_direction_is_kept():
    nodes = dict([node(1, 0.0, 0.0), node(2, 500.0, 0.0), node(3, 1000.0, 0.0)])
    ways = dict([way(1, [1, 2, 3]), way(2, [3, 2, 1])])
    forward = relation(10, [member(1)], ref="7", to="X")
    backward = relation(11, [member(2)], ref="7", to="Y")
    lines = L.build_lines([forward, backward], ways, nodes, FRAME)
    assert sorted(line["id"] for line in lines) == [10, 11]
    pts_by_id = {line["id"]: line["pts"] for line in lines}
    assert pts_by_id[10] == [[0.0, 0.0], [500.0, 0.0], [1000.0, 0.0]]
    assert pts_by_id[11] == [[1000.0, 0.0], [500.0, 0.0], [0.0, 0.0]]


def test_build_lines_equal_length_keeps_the_longer_relation_then_the_lower_id():
    nodes = dict([node(1, 0.0, 0.0), node(2, 500.0, 0.0), node(3, 1000.0, 0.0)])
    ways = dict([way(1, [1, 2, 3]), way(2, [1, 2, 3])])
    higher = relation(30, [member(1)], ref="7", to="X")
    lower = relation(20, [member(2)], ref="7", to="X")
    lines = L.build_lines([higher, lower], ways, nodes, FRAME)
    assert [line["id"] for line in lines] == [20]


def test_build_lines_stops_are_tram_stop_nodes_on_the_chain():
    nodes = dict([
        node(1, 0.0, 0.0),
        node(2, 200.0, 0.0, railway="tram_stop", uic_ref="8591243", name="Hauptbahnhof"),
        node(3, 1000.0, 0.0),
        node(999, -500.0, 0.0, railway="tram_stop", uic_ref="0000000", name="OffChain"),
    ])
    ways = dict([way(1, [1, 2, 3])])
    rel = relation(10, [member(1), {"type": "node", "ref": 999, "role": "stop"}], ref="7", to="X")
    lines = L.build_lines([rel], ways, nodes, FRAME)
    assert lines[0]["stops"] == [{"node": 2, "uic": "8591243", "name": "Hauptbahnhof", "s": 200.0}]


def test_build_lines_bridge_and_tunnel_ways_become_spans():
    nodes = dict([
        node(0, -1000.0, 0.0), node(10, -700.0, 0.0), node(20, -400.0, 0.0),
        node(1, 0.0, 0.0), node(2, 300.0, 0.0), node(3, 600.0, 0.0), node(4, 900.0, 0.0), node(5, 1200.0, 0.0),
    ])
    ways = dict([
        way(100, [0, 10], bridge="yes"),      # entirely outside the frame -> dropped
        way(101, [10, 20]),                   # outside, plain
        way(102, [20, 1]),                    # crosses into the frame, plain
        way(103, [1, 2], bridge="no"),        # explicit bridge=no -> no span
        way(104, [2, 3], bridge="yes"),
        way(105, [3, 4], bridge="yes"),       # adjacent bridge ways merge into one span
        way(106, [4, 5], tunnel="yes"),
    ])
    rel = relation(10, [member(w) for w in (100, 101, 102, 103, 104, 105, 106)], ref="9", to="X")
    lines = L.build_lines([rel], ways, nodes, FRAME)
    assert lines[0]["pts"] == [[0.0, 0.0], [300.0, 0.0], [600.0, 0.0], [900.0, 0.0], [1200.0, 0.0]]
    assert lines[0]["spans"] == [
        {"kind": "bridge", "s0": 300.0, "s1": 900.0},
        {"kind": "tunnel", "s0": 900.0, "s1": 1200.0},
    ]


def test_build_lines_is_rounded_and_sorted():
    nodes_b = dict([node(1, 0.02, 0.0), node(2, 0.03, 0.0, railway="tram_stop", uic_ref="1", name="N"),
                    node(3, 600.0, 0.0)])
    ways_b = dict([way(1, [1, 2, 3])])
    rel_b = relation(5, [member(1)], ref="B", to="Y")

    nodes_a = dict([node(10, 0.0, 0.0), node(20, 800.0, 0.0)])
    ways_a = dict([way(2, [10, 20])])
    rel_a = relation(1, [member(2)], ref="A", to="Z")

    lines = L.build_lines([rel_b, rel_a], {**ways_a, **ways_b}, {**nodes_a, **nodes_b}, FRAME)
    assert [line["ref"] for line in lines] == ["A", "B"]
    b_line = lines[1]
    assert b_line["pts"] == [[0.0, 0.0], [600.0, 0.0]]
    assert b_line["stops"] == [{"node": 2, "uic": "1", "name": "N", "s": 0.0}]


# ---------------------------------------------------------------------------
# parse_overpass
# ---------------------------------------------------------------------------

def test_parse_overpass_mergesRepeatedElements_keepingTags():
    data = {"elements": [
        {"type": "node", "id": 1, "tags": {"railway": "tram_stop", "name": "X"}},
        {"type": "node", "id": 1, "lat": 1.0, "lon": 2.0},
        {"type": "relation", "id": 9, "tags": {"route": "tram", "type": "route"}, "members": []},
        {"type": "relation", "id": 10, "tags": {"route": "bus", "type": "route"}, "members": []},
    ]}
    relations, ways, nodes = L.parse_overpass(data, identity)
    assert nodes[1] == {"x": 2.0, "z": 1.0, "tags": {"railway": "tram_stop", "name": "X"}}
    assert [r["id"] for r in relations] == [9]


# ---------------------------------------------------------------------------
# main
# ---------------------------------------------------------------------------

def test_main_requiresExactlyOneSource(tmp_path):
    meta_file = tmp_path / "meta.json"
    meta_file.write_text("{}", encoding="utf-8")
    with pytest.raises(SystemExit):
        L.main(["--meta", str(meta_file), "--out", str(tmp_path / "out.json")])


def test_main_writesTheTrlFile_fromInFile(tmp_path, capsys):
    from pyproj import Transformer

    from stations_osm import to_world

    origin = {"E": 2683375.0, "N": 1247374.9992174963}
    transformer = Transformer.from_crs("EPSG:4326", "EPSG:2056", always_xy=True)

    def w(lon, lat):
        x, z = to_world(lon, lat, origin, transformer)
        return [round(x, 1), round(z, 1)]

    doc = {"elements": [
        {"type": "relation", "id": 777, "tags": {
            "route": "tram", "type": "route", "ref": "99", "from": "Zentrum", "to": "Testplatz", "colour": "#ff0000",
        }, "members": [{"type": "way", "ref": 500, "role": ""}]},
        {"type": "way", "id": 500, "nodes": [1, 2], "tags": {"railway": "tram"}},
        {"type": "node", "id": 2, "lat": 47.371939, "lon": 8.552539,
         "tags": {"railway": "tram_stop", "uic_ref": "8591999", "name": "Testplatz"}},
        {"type": "node", "id": 1, "lat": 47.371939, "lon": 8.542539},
        {"type": "node", "id": 2, "lat": 47.371939, "lon": 8.552539},
    ]}
    in_file = tmp_path / "overpass.json"
    in_file.write_text(json.dumps(doc), encoding="utf-8")
    meta_file = tmp_path / "meta.json"
    meta_file.write_text(json.dumps({
        "origin": origin, "bbox": {"lv95": [2679000, 1243500, 2687500, 1250000],
                                    "lonlat": [8.444245, 47.336555, 8.597857, 47.405432]},
    }), encoding="utf-8")
    out_file = tmp_path / "tram-lines.json"

    assert L.main(["--meta", str(meta_file), "--out", str(out_file), "--in", str(in_file)]) == 0

    p1, p2 = w(8.542539, 47.371939), w(8.552539, 47.371939)
    s2 = round(math.dist(p1, p2), 1)
    written = json.loads(out_file.read_text(encoding="utf-8"))
    assert written == {"format": "TRL1", "lines": [{
        "id": 777, "ref": "99", "colour": "#ff0000", "from": "Zentrum", "to": "Testplatz",
        "pts": [p1, p2], "stops": [{"node": 2, "uic": "8591999", "name": "Testplatz", "s": s2}], "spans": [],
    }]}
    assert capsys.readouterr().err.startswith("1 relations, 1 lines kept (0 variants dropped), 0 lines skipped")


def test_build_lines_breaksStat_isResetOnEveryCall():
    nodes = dict([node(1, 0, 0), node(2, 400, 0), node(3, 600, 0), node(4, 1200, 0)])
    ways = dict([way(1, [1, 2]), way(2, [3, 4])])   # a gap between the two ways: one chain break
    broken = [relation(10, [member(1), member(2)], ref="9", to="B")]
    L.build_lines(broken, ways, nodes, FRAME)
    assert L._stats["breaks"] == 1
    L.build_lines([], ways, nodes, FRAME)
    assert L._stats["breaks"] == 0


def test_build_query_bboxIsSouthWestNorthEast_andAsksForRelationsWaysAndStops():
    query = L.build_query((8.4, 47.3, 8.6, 47.4))   # west, south, east, north
    assert query.count("(47.3,8.4,47.4,8.6)") == 2   # the relation and the stop nodes, never lon/lat swapped
    assert "relation[type=route][route=tram]" in query
    assert "node[railway=tram_stop]" in query
    assert query.startswith("[out:json][timeout:90];")
    assert query.rstrip().endswith("out skel qt;")
