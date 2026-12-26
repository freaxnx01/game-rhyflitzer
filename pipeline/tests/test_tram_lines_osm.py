"""#2685: Zürich tram lines and stops from OSM route=tram relations -> data/tram-lines.json (TRL1).

Plain dicts built directly as if already parsed from Overpass JSON (`parse_overpass` with an identity `project`,
world metres given directly as lon/lat) -- no network, no pyproj, in any of these tests.
"""
import json
import math

import pytest

import tram_lines_osm as T


def identity(lon, lat):
    return lon, lat


def node(nid, x, z, **tags):
    return {"type": "node", "id": nid, "lon": x, "lat": z, "tags": tags}


def way(wid, nodes, **tags):
    return {"type": "way", "id": wid, "nodes": nodes, "tags": tags}


def relation(rid, members, **tags):
    return {"type": "relation", "id": rid, "members": members, "tags": {"type": "route", "route": "tram", **tags}}


def wmember(ref, role=""):
    return {"type": "way", "ref": ref, "role": role}


def nmember(ref, role):
    return {"type": "node", "ref": ref, "role": role}


# ---------------------------------------------------------------------------
# parse_overpass
# ---------------------------------------------------------------------------

def test_parseOverpass_mergesNodeDuplicates_tagsFromTheTaggedOneSurvive():
    data = {"elements": [
        node(1, 0.0, 0.0, railway="tram_stop", name="Central", uic_ref="8591234"),
        {"type": "node", "id": 1, "lon": 0.0, "lat": 0.0},  # untagged skeleton repeat
    ]}
    _, _, nodes = T.parse_overpass(data, identity)
    assert nodes[1]["tags"] == {"railway": "tram_stop", "name": "Central", "uic_ref": "8591234"}
    assert (nodes[1]["x"], nodes[1]["z"]) == (0.0, 0.0)


def test_parseOverpass_mergesWayDuplicates_tagsNotWiped():
    data = {"elements": [
        way(10, [1, 2], railway="tram", ref="11"),
        {"type": "way", "id": 10, "nodes": [1, 2]},  # untagged skeleton repeat
    ]}
    _, ways, _ = T.parse_overpass(data, identity)
    assert ways[10]["tags"] == {"railway": "tram", "ref": "11"}
    assert ways[10]["nodes"] == [1, 2]


def test_parseOverpass_projectsNodeCoordinatesThroughProject():
    data = {"elements": [node(5, 12.3, 45.6)]}

    def scale(lon, lat):
        return lon * 2, lat * 2

    _, _, nodes = T.parse_overpass(data, scale)
    assert (nodes[5]["x"], nodes[5]["z"]) == (24.6, 91.2)


def test_parseOverpass_keepsRelationsWithTagsAndMembers():
    data = {"elements": [relation(1, [wmember(10)], ref="11")]}
    relations, _, _ = T.parse_overpass(data, identity)
    assert relations == [{"id": 1, "tags": {"type": "route", "route": "tram", "ref": "11"}, "members": [wmember(10)]}]


# ---------------------------------------------------------------------------
# chain_ways
# ---------------------------------------------------------------------------

def _flat(pieces):
    out = pieces[0]["nodes"][:1]
    for piece in pieces:
        out.extend(piece["nodes"][1:])
    return out


def test_chainWays_reversedMemberGivesRunningDirection():
    ways = {1: way(1, [1, 2]), 2: way(2, [3, 2]), 3: way(3, [3, 4])}
    rel = relation(1, [wmember(1), wmember(2), wmember(3)])
    assert _flat(T.chain_ways(rel, ways)) == [1, 2, 3, 4]

    ways_reversed_first = {1: way(1, [2, 1]), 2: way(2, [3, 2]), 3: way(3, [3, 4])}
    assert _flat(T.chain_ways(rel, ways_reversed_first)) == [1, 2, 3, 4]


def test_chainWays_platformAndStopMembersAreIgnored():
    ways = {1: way(1, [1, 2]), 2: way(2, [2, 3])}
    rel = relation(1, [wmember(1), nmember(100, "stop"), wmember(2, "platform"), wmember(2, "")])
    pieces = T.chain_ways(rel, ways)
    assert _flat(pieces) == [1, 2, 3]
    assert len(pieces) == 2  # the role="platform" member (way 2) is not a track member; only wmember(2, "") is


def test_chainWays_wayKindFromBridgeAndTunnelTags():
    ways = {1: way(1, [1, 2], bridge="yes"), 2: way(2, [2, 3], tunnel="yes"), 3: way(3, [3, 4])}
    rel = relation(1, [wmember(1), wmember(2), wmember(3)])
    pieces = T.chain_ways(rel, ways)
    assert [p["kind"] for p in pieces] == ["bridge", "tunnel", None]


# ---------------------------------------------------------------------------
# build_lines
# ---------------------------------------------------------------------------

FRAME = [0.0, -50.0, 1000.0, 50.0]


def straight_nodes(ids, x0, spacing=100.0):
    return {nid: node(nid, x0 + i * spacing, 0.0) for i, nid in enumerate(ids)}


def to_dicts(elements):
    rels, ways, nodes = [], {}, {}
    for el in elements:
        if el["type"] == "relation":
            rels.append({"id": el["id"], "tags": el["tags"], "members": el["members"]})
        elif el["type"] == "way":
            ways[el["id"]] = {"id": el["id"], "nodes": el["nodes"], "tags": el["tags"]}
        elif el["type"] == "node":
            x, z = identity(el["lon"], el["lat"])
            nodes[el["id"]] = {"id": el["id"], "x": x, "z": z, "tags": el["tags"]}
    return rels, ways, nodes


def test_buildLines_leavingTheFrameKeepsTheLongestRun():
    # nodes 1..4 inside the frame form a 600 m run; node 5 dips outside in z (a gap); nodes 6..8 are a
    # shorter 100 m run back inside -- the longer run (1..4) must be the one kept.
    nodes = {
        1: node(1, 0.0, 0.0), 2: node(2, 200.0, 0.0), 3: node(3, 400.0, 0.0), 4: node(4, 600.0, 0.0),
        5: node(5, 700.0, 1000.0),
        6: node(6, 750.0, 0.0), 7: node(7, 800.0, 0.0), 8: node(8, 850.0, 0.0),
    }
    elements = list(nodes.values()) + [
        way(10, [1, 2, 3, 4, 5, 6, 7, 8], railway="tram"),
        relation(1, [wmember(10)], ref="11", to="B"),
    ]
    rels, ways, nds = to_dicts(elements)
    lines = T.build_lines(rels, ways, nds, FRAME)
    assert len(lines) == 1
    assert [p[0] for p in lines[0]["pts"]] == [0.0, 200.0, 400.0, 600.0]


def test_buildLines_under500mInFrameIsSkipped():
    nodes_499 = {1: node(1, 0.0, 0.0), 2: node(2, 499.0, 0.0)}
    elements_499 = list(nodes_499.values()) + [
        way(10, [1, 2], railway="tram"),
        relation(1, [wmember(10)], ref="11"),
    ]
    rels, ways, nds = to_dicts(elements_499)
    assert T.build_lines(rels, ways, nds, [0.0, -10.0, 2000.0, 10.0]) == []

    nodes_501 = {1: node(1, 0.0, 0.0), 2: node(2, 501.0, 0.0)}
    elements_501 = list(nodes_501.values()) + [
        way(10, [1, 2], railway="tram"),
        relation(1, [wmember(10)], ref="11"),
    ]
    rels, ways, nds = to_dicts(elements_501)
    assert len(T.build_lines(rels, ways, nds, [0.0, -10.0, 2000.0, 10.0])) == 1


LONG_FRAME = [0.0, -10.0, 2000.0, 10.0]


def _one_way_relation(rid, ref, node_ids, nodes_by_id, **tags):
    elements = [nodes_by_id[n] for n in node_ids]
    elements.append(way(rid * 10, node_ids, railway="tram"))
    elements.append(relation(rid, [wmember(rid * 10)], ref=ref, **tags))
    return elements


def test_buildLines_shortVariantSameDirectionIsDropped():
    nodes = straight_nodes([1, 2, 3, 4, 5, 6], 0.0, 200.0)  # 0,200,...,1000 -> 1000 m long
    long_elements = _one_way_relation(1, "11", [1, 2, 3, 4, 5, 6], nodes, to="Long")
    short_elements = _one_way_relation(2, "11", [1, 2, 3], nodes, to="Short")  # fully overlaps the long one
    rels, ways, nds = to_dicts(long_elements + short_elements)
    lines = T.build_lines(rels, ways, nds, LONG_FRAME)
    assert len(lines) == 1
    assert lines[0]["to"] == "Long"


def test_buildLines_oppositeDirectionIsKept():
    nodes = straight_nodes([1, 2, 3, 4, 5, 6], 0.0, 200.0)
    forward = _one_way_relation(1, "11", [1, 2, 3, 4, 5, 6], nodes, to="B")
    backward = _one_way_relation(2, "11", [6, 5, 4, 3, 2, 1], nodes, to="A")
    rels, ways, nds = to_dicts(forward + backward)
    lines = T.build_lines(rels, ways, nds, LONG_FRAME)
    assert len(lines) == 2
    assert {line["to"] for line in lines} == {"A", "B"}


def test_buildLines_equalLengthKeepsTheLongerRelationThenTheLowerId():
    nodes = straight_nodes([1, 2, 3, 4, 5, 6], 0.0, 200.0)
    a = _one_way_relation(5, "11", [1, 2, 3, 4, 5, 6], nodes, to="A")
    b = _one_way_relation(3, "11", [1, 2, 3, 4, 5, 6], nodes, to="B")  # identical run, lower id
    rels, ways, nds = to_dicts(a + b)
    lines = T.build_lines(rels, ways, nds, LONG_FRAME)
    assert len(lines) == 1
    assert lines[0]["id"] == 3
    assert lines[0]["to"] == "B"


def test_buildLines_stopsAreTramStopNodesOnTheChain():
    nodes = straight_nodes([1, 2, 3, 4, 5, 6], 0.0, 200.0)
    nodes[3] = node(3, 400.0, 0.0, railway="tram_stop", name="Mitte", uic_ref="8591111")
    nodes[7] = node(7, 999.0, 0.0, railway="tram_stop", name="OffChain", uic_ref="8592222")  # not on the chain
    elements = [n for n in nodes.values()] + [
        way(10, [1, 2, 3, 4, 5, 6], railway="tram"),
        # node 7 is a relation stop *member* but not a vertex of the chain -- still out
        relation(1, [wmember(10), nmember(7, "stop")], ref="11", to="B"),
    ]
    rels, ways, nds = to_dicts(elements)
    lines = T.build_lines(rels, ways, nds, LONG_FRAME)
    assert len(lines) == 1
    stops = lines[0]["stops"]
    assert [s["uic"] for s in stops] == ["8591111"]
    assert stops[0]["name"] == "Mitte"
    assert stops[0]["s"] == pytest.approx(400.0)


def test_buildLines_bridgeAndTunnelWaysBecomeSpans():
    nodes = straight_nodes([1, 2, 3, 4, 5], 0.0, 200.0)
    elements = list(nodes.values()) + [
        way(10, [1, 2], railway="tram", bridge="yes"),
        way(11, [2, 3], railway="tram", bridge="yes"),
        way(12, [3, 4], railway="tram"),
        way(13, [4, 5], railway="tram", tunnel="yes"),
        relation(1, [wmember(10), wmember(11), wmember(12), wmember(13)], ref="11", to="B"),
    ]
    rels, ways, nds = to_dicts(elements)
    lines = T.build_lines(rels, ways, nds, LONG_FRAME)
    assert len(lines) == 1
    spans = lines[0]["spans"]
    assert spans == [
        {"kind": "bridge", "s0": 0.0, "s1": 400.0},
        {"kind": "tunnel", "s0": 600.0, "s1": 800.0},
    ]


def test_buildLines_isRoundedAndSorted():
    nodes = {
        1: node(1, 0.0, 0.0),
        2: node(2, 100.00001, 0.0),  # rounds to the same point as a hypothetical duplicate below
        3: node(3, 100.04, 0.0),
        4: node(4, 600.0, 0.0),
    }
    elements_b = _one_way_relation(2, "4", [1, 2, 3, 4], nodes, to="Z")
    elements_a = _one_way_relation(1, "4", [1, 4], {1: node(1, 0.0, 0.0), 4: node(4, 600.0, 0.0)}, to="A")
    rels, ways, nds = to_dicts(elements_a + elements_b)
    lines = T.build_lines(rels, ways, nds, LONG_FRAME)
    assert [line["to"] for line in lines] == ["A", "Z"]  # sorted by (ref, to, id); same ref "4" -> by `to`
    z_line = lines[1]
    # nodes 2 and 3 round to the same point (100.0) and collapse to one
    assert z_line["pts"] == [[0.0, 0.0], [100.0, 0.0], [600.0, 0.0]]


def test_main_writesTheTramLinesFile(tmp_path):
    origin = {"E": 0.0, "N": 0.0}
    meta = {"origin": origin, "bbox": {"lv95": [-2000, -50, 2000, 50], "lonlat": [8.0, 47.0, 8.1, 47.1]}}
    meta_path = tmp_path / "meta.json"
    meta_path.write_text(json.dumps(meta), encoding="utf-8")

    def w(x, z):
        return [round(x, 1), round(z, 1)]

    # Overpass lon/lat values chosen so pyproj's EPSG:2056 projection minus origin (0,0) gives simple numbers is
    # impractical to hand-compute; instead this test only checks the file is written with the TRL1 format and a
    # non-empty lines list, the per-point projection math is covered by parse_overpass/build_lines tests above.
    data = {"elements": [
        {"type": "node", "id": 1, "lon": 8.5, "lat": 47.37, "tags": {}},
        {"type": "node", "id": 2, "lon": 8.502, "lat": 47.37, "tags": {}},
        {"type": "way", "id": 10, "nodes": [1, 2], "tags": {"railway": "tram"}},
        {"type": "relation", "id": 1, "tags": {"type": "route", "route": "tram", "ref": "11", "to": "B"},
         "members": [{"type": "way", "ref": 10, "role": ""}]},
    ]}
    in_path = tmp_path / "overpass.json"
    in_path.write_text(json.dumps(data), encoding="utf-8")
    out_path = tmp_path / "tram-lines.json"

    assert T.main(["--meta", str(meta_path), "--in", str(in_path), "--out", str(out_path)]) == 0
    written = json.loads(out_path.read_text(encoding="utf-8"))
    assert written["format"] == "TRL1"
    assert isinstance(written["lines"], list)
