"""#1902: the zebra crossings of the Zürich frame -- which OSM crossing nodes become stripes.

Plain dicts, no pbf: `crossing_records` itself is the contract (nodes with world x/z, ways with refs and pts);
`read_crossings` only feeds it the extract. Real ids in the making: the crossings of the Bahnhofstrasse.
"""
import json

import pytest

import crossings_osm as C


def node(osm_id, x, z, **tags):
    return {"id": osm_id, "x": x, "z": z, "tags": tags}


def way(osm_id, refs, pts, **tags):
    return {"id": osm_id, "refs": refs, "pts": pts, "tags": tags}


RESIDENTIAL = dict(highway="residential")
# a crossing node on the residential way at (10, 0)
ON_ROAD = node(2, 10, 0, highway="crossing", crossing="zebra")
ROAD = way(100, [1, 2, 3], [[0, 0], [10, 0], [20, 0]], **RESIDENTIAL)


def test_crossingRecords_zebraOnARoadWay_isARecord() -> None:
    assert C.crossing_records([ON_ROAD], [ROAD]) == [[10, 0, 0, 5.5, C.ZEBRA]]


@pytest.mark.parametrize("tags, kind", [
    (dict(highway="crossing", crossing="zebra"), C.ZEBRA),
    (dict(highway="crossing", crossing="marked"), C.MARKED),
    (dict(highway="crossing", crossing="traffic_signals", **{"crossing:markings": "zebra"}), C.ZEBRA),
    (dict(highway="crossing", **{"crossing:markings": "zebra"}), C.ZEBRA),
    (dict(highway="crossing", **{"crossing:markings": "yes"}), C.MARKED),
    # #1578: signalled and no markings tag at all -- stripes (SWISSIMAGE shows them at 9 of 12 sampled nodes)
    (dict(highway="crossing", crossing="traffic_signals"), C.MARKED),
])
def test_crossingKind_zebraAndMarkedAreStripes(tags, kind) -> None:
    assert C.crossing_kind(tags) == kind


@pytest.mark.parametrize("tags", [
    dict(highway="crossing"),
    dict(highway="crossing", crossing="uncontrolled"),
    dict(highway="crossing", crossing="traffic_signals", **{"crossing:markings": "dots"}),
    dict(highway="crossing", crossing="traffic_signals", **{"crossing:markings": "no"}),
    dict(crossing="zebra"),          # not on a highway=crossing node
    dict(highway="street_lamp", crossing="zebra"),
])
def test_crossingKind_everythingElse_isNone(tags) -> None:
    assert C.crossing_kind(tags) is None


@pytest.mark.parametrize("tags", [
    dict(highway="footway"),
    dict(highway="path"),
    dict(highway="cycleway"),
    dict(highway="service", service="driveway"),
    dict(highway="residential", tunnel="yes"),
])
def test_crossingRecords_onAWayTheGameDoesNotDraw_dropped(tags) -> None:
    assert C.crossing_records([ON_ROAD], [way(100, [1, 2, 3], [[0, 0], [10, 0], [20, 0]], **tags)]) == []


def test_crossingRecords_onABridgeWay_dropped() -> None:
    bridge = way(100, [1, 2, 3], [[0, 0], [10, 0], [20, 0]], highway="residential", bridge="yes")
    assert C.crossing_records([ON_ROAD], [bridge]) == []


def test_crossingRecords_axisOfTheWaySegmentAtTheNode_degMod180() -> None:
    # interior node: the chord through it; a crossing at the end of a way: its one segment
    bent = way(100, [1, 2, 3], [[0, 0], [10, 0], [10, 10]], **RESIDENTIAL)
    assert C.crossing_records([ON_ROAD], [bent]) == [[10, 0, 45, 5.5, C.ZEBRA]]
    diagonal = way(100, [1, 2], [[0, 0], [10, 10]], **RESIDENTIAL)
    end = node(2, 10, 10, highway="crossing", crossing="zebra")
    assert C.crossing_records([end], [diagonal]) == [[10, 10, 45, 5.5, C.ZEBRA]]
    north = way(100, [1, 2, 3], [[10, -10], [10, 0], [10, 10]], **RESIDENTIAL)
    assert C.crossing_records([ON_ROAD], [north])[0][2] == 90
    west = way(100, [1, 2, 3], [[0, 0], [-10, 0], [-20, 0]], **RESIDENTIAL)
    back = node(2, -10, 0, highway="crossing", crossing="zebra")
    assert C.crossing_records([back], [west])[0][2] == 0    # atan2(0, -1) = 180 -> 0


def test_crossingRecords_coordinatesRoundedToDecimetres() -> None:
    off = node(2, 10.12345, -0.04001, highway="crossing", crossing="zebra")
    assert C.crossing_records([off], [ROAD]) == [[10.1, -0.0, 0, 5.5, C.ZEBRA]]


def test_crossingRecords_widthFromTheWayTag() -> None:
    wide = way(100, [1, 2, 3], [[0, 0], [10, 0], [20, 0]], highway="primary")
    assert C.crossing_records([ON_ROAD], [wide])[0][3] == 9
    tagged = way(100, [1, 2, 3], [[0, 0], [10, 0], [20, 0]], highway="residential", width="6.5")
    assert C.crossing_records([ON_ROAD], [tagged])[0][3] == 6.5


def test_crossingRecords_nodeOnTwoRoadWays_oneRecordOfTheWiderWay() -> None:
    narrow = way(100, [1, 2, 3], [[0, 0], [10, 0], [20, 0]], highway="residential")
    wide = way(200, [2, 4], [[10, 0], [10, 20]], highway="primary")
    records = C.crossing_records([ON_ROAD], [narrow, wide])
    assert records == [[10, 0, 90, 9, C.ZEBRA]]


def test_crossingRecords_nodeNotOnAnyWay_dropped() -> None:
    elsewhere = way(100, [1, 3], [[0, 0], [20, 0]], **RESIDENTIAL)
    assert C.crossing_records([ON_ROAD], [elsewhere]) == []


def test_main_writesTheCrossingsFile(tmp_path) -> None:
    body = (
        '<node id="1" lon="8.542539" lat="47.371939"/>'
        '<node id="2" lon="8.542639" lat="47.371939"><tag k="highway" v="crossing"/><tag k="crossing" v="zebra"/></node>'
        '<node id="3" lon="8.542839" lat="47.371939"/>'
        '<node id="4" lon="8.542639" lat="47.371839"><tag k="highway" v="crossing"/><tag k="crossing" v="zebra"/></node>'
        '<node id="5" lon="8.542639" lat="47.371739"><tag k="highway" v="crossing"/></node>'
        '<way id="100"><nd ref="1"/><nd ref="2"/><nd ref="3"/><tag k="highway" v="residential"/></way>'
        '<way id="101"><nd ref="4"/><nd ref="5"/><tag k="highway" v="footway"/></way>'
    )
    pbf = tmp_path / "cut.osm"
    pbf.write_text('<?xml version="1.0" encoding="UTF-8"?><osm version="0.6">' + body + "</osm>", encoding="utf-8")
    meta = tmp_path / "meta.json"
    origin = {"E": 2683375.0, "N": 1247375.0}
    meta.write_text(json.dumps({"origin": origin}), encoding="utf-8")
    out = tmp_path / "crossings.json"
    assert C.main(["--pbf", str(pbf), "--meta", str(meta), "--out", str(out)]) == 0
    from pyproj import Transformer
    import math
    transformer = Transformer.from_crs("EPSG:4326", "EPSG:2056", always_xy=True)
    x, z = C.to_world(8.542639, 47.371939, origin, transformer)
    # the way runs node 1 -> node 3, both at the same latitude: LV95 northing changes along it, so the
    # axis is what the transform says, not 0
    x1, z1 = C.to_world(8.542539, 47.371939, origin, transformer)
    x3, z3 = C.to_world(8.542839, 47.371939, origin, transformer)
    deg = round(math.degrees(math.atan2(z3 - z1, x3 - x1)) % 180)
    written = json.loads(out.read_text(encoding="utf-8"))
    assert written["format"] == "CRX1"
    # node 4 is on a footway and node 5 has no stripes: one crossing
    assert written["crossings"] == [[round(x, 1), round(z, 1), deg, 5.5, C.ZEBRA]]


# #2408: two OSM crossing nodes a few metres apart on one carriageway (one per parallel or merging way, or one on each
# one-way half of a dual carriageway) drew two sets of stripes over each other. Their stripe bands (3 m along the axis,
# the stripes spread over the width) overlap or nearly touch: they become one crossing over both ways' widths.
def test_mergeOverlapping_pairOnOneCarriageway_becomesOneOverBothWidths() -> None:
    # axis along x: the across offset is in z; the ways span z -3.5..3.5 and 1.9..5.9, so one crossing 9.4 m wide at z 1.2
    merged = C.merge_overlapping([[0, 0, 0, 7, C.MARKED], [0.2, 3.9, 0, 4, C.ZEBRA]])
    assert merged == [[0.1, 1.2, 0, 9.4, C.ZEBRA]]


def test_mergeOverlapping_twoArmsOfAJunction_stayApart() -> None:
    arms = [[0, 0, 0, 7, C.ZEBRA], [4, 4, 90, 7, C.ZEBRA]]
    assert C.merge_overlapping(arms) == arms


def test_mergeOverlapping_sameAxisTenMetresApart_stayApart() -> None:
    along = [[0, 0, 0, 7, C.ZEBRA], [10, 0, 0, 7, C.ZEBRA]]
    across = [[0, 0, 0, 7, C.ZEBRA], [0, 10, 0, 7, C.ZEBRA]]
    assert C.merge_overlapping(along) == along
    assert C.merge_overlapping(across) == across


def test_mergeOverlapping_bandsAMetreApart_stayApart() -> None:
    # two 8 m carriageways with a 1 m island between them (1652.0/714.5 in the bake): two crossings, a gap between
    split = [[0, 0, 0, 8, C.ZEBRA], [0, 9, 0, 8, C.ZEBRA]]
    assert C.merge_overlapping(split) == split


def test_mergeOverlapping_chainOfThree_becomesOne() -> None:
    # Löwenstrasse at 269.4/445.0: ways of 9, 4 and 9 m side by side, each with its own crossing node
    chain = [[269.4, 445.0, 145, 9, C.ZEBRA], [271.6, 448.4, 145, 4, C.ZEBRA], [273.9, 452.3, 146, 9, C.ZEBRA]]
    [one] = C.merge_overlapping(chain)
    assert one[2] == 145
    # the outer ways' centres lie 8.6 m apart across the axis: 8.6 + 9 m between their far edges
    assert 17 <= one[3] <= 18, f"the merged crossing spans {one[3]} m, not the three ways"
    assert abs(one[0] - 271.8) < 0.5 and abs(one[1] - 448.5) < 0.5, one


def test_crossingRecords_mergesOverlappingNodes() -> None:
    near = node(5, 10, 3.9, highway="crossing", crossing="zebra")
    lane = way(101, [4, 5, 6], [[0, 3.9], [10, 3.9], [20, 3.9]], highway="residential")
    records = C.crossing_records([ON_ROAD, near], [ROAD, lane])
    assert len(records) == 1, records
