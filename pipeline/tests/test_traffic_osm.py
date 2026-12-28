"""#1578: the traffic lights of the Zürich frame -- which OSM signal nodes become sets, heads, stop lines and discs.

Plain dicts, no pbf: `build` itself is the contract (ways with refs and world points, signal and crossing nodes);
`read` only feeds it the extract. World x east, z south: a head's mast stands to the right of the travel direction, which
is (-t.z, t.x), so traffic driving west (-1, 0) has its right-hand kerb at negative z.
"""
import math

import pytest

import traffic_osm as T


def way(osm_id, refs, pts, **tags):
    return {"id": osm_id, "refs": refs, "pts": [list(p) for p in pts], "tags": tags}


def node(osm_id, x, z, **tags):
    return {"id": osm_id, "x": x, "z": z, "tags": tags}


PRIMARY = dict(highway="primary")                 # 9 m
RESIDENTIAL = dict(highway="residential")         # 5.5 m
# a cross at (0, 0), node 2: the primary road runs west-east, the residential one north-south
EW = way(100, [1, 9, 2, 6, 3], [(-100, 0), (-20, 0), (0, 0), (20, 0), (100, 0)], **PRIMARY)
NS = way(200, [4, 2, 5], [(0, -100), (0, 0), (0, 100)], **RESIDENTIAL)
CENTRE_SIGNAL = node(2, 0, 0, highway="traffic_signals")
ARM_SIGNAL = node(6, 20, 0, highway="traffic_signals")
WEST_SIGNAL = node(9, -20, 0, highway="traffic_signals")


def heads(doc):
    return [dict(zip(("set", "x", "z", "th", "axis", "ped", "deck"), h)) for h in doc["heads"]]


def sets(doc):
    return [dict(zip(("id", "x", "z", "kind"), s)) for s in doc["sets"]]


def group_of(doc):
    return {s[0]: s[4] for s in doc["sets"]}


def lines(doc):
    return [dict(zip(("x", "z", "th", "w"), s)) for s in doc["stopLines"]]


def test_junctionDiscs_crossOfGroundRoads_isOneDiscOfTheWidestHalfPlus03() -> None:
    doc, _ = T.build([EW, NS], [], [])
    assert doc["junctions"] == [[0.0, 0.0, 4.8]]


def test_junctionDiscs_withABridgeArm_isNone() -> None:
    bridge = way(100, EW["refs"], EW["pts"], bridge="yes", **PRIMARY)
    doc, _ = T.build([bridge, NS], [], [])
    assert doc["junctions"] == []


def test_junctionDiscs_wayContinuingThroughANode_isNoJunction() -> None:
    a = way(1, [1, 2], [(0, 0), (50, 0)], **PRIMARY)
    b = way(2, [2, 3], [(50, 0), (100, 0)], **PRIMARY)
    doc, _ = T.build([a, b], [], [])
    assert doc["junctions"] == []


def test_signalNearJunction_joinsItsSetAndStandsAtTheRightKerb() -> None:
    doc, stats = T.build([EW, NS], [ARM_SIGNAL, WEST_SIGNAL], [])
    assert sets(doc) == [{"id": 2, "x": 0.0, "z": 0.0, "kind": T.JUNCTION}]
    east = min(heads(doc), key=lambda h: -h["x"])
    assert east["set"] == 2 and not east["ped"]
    assert east["x"] == pytest.approx(20, abs=0.1) and east["z"] == pytest.approx(-(4.5 + 0.6), abs=0.1)
    assert east["th"] == pytest.approx(0.0)           # faces east, at the traffic driving west
    assert east["axis"] == 0
    assert stats["junctionSets"] == 1


def test_signalNearJunction_westernArmStandsAtTheKerbOfItsOwnTraffic() -> None:
    doc, _ = T.build([EW, NS], [ARM_SIGNAL, WEST_SIGNAL], [])
    west = min(heads(doc), key=lambda h: h["x"])
    assert west["x"] == pytest.approx(-20, abs=0.1) and west["z"] == pytest.approx(5.1, abs=0.1)   # eastbound: right is south
    assert abs(west["th"]) == pytest.approx(math.pi, abs=0.02)


def test_signalledJunction_withMappedSignalsOnTwoArms_getsAHeadOnEveryInboundStreetArm() -> None:
    doc, _ = T.build([EW, NS], [ARM_SIGNAL, WEST_SIGNAL], [])
    assert len(heads(doc)) == 4
    assert {h["axis"] for h in heads(doc)} == {0, 1}


def test_signalledJunction_leavesServiceArmsWithoutAHead() -> None:
    service = way(200, [4, 2, 5], [(0, -100), (0, 0), (0, 100)], highway="service")
    doc, _ = T.build([EW, service], [ARM_SIGNAL, WEST_SIGNAL], [])
    assert len(heads(doc)) == 2


def test_loneSignalNearASideStreet_isAMidBlockCrossingNotThatJunctionsSignal() -> None:
    doc, stats = T.build([EW, NS], [ARM_SIGNAL], [])
    assert sets(doc) == [{"id": 6, "x": 20.0, "z": 0.0, "kind": T.CROSSING}]
    assert len(heads(doc)) == 2 and stats["junctionSets"] == 0


def test_signalAtTheJunctionNode_givesOneHeadPerInboundApproachAtTheDiscEdge() -> None:
    doc, _ = T.build([EW, NS], [CENTRE_SIGNAL], [])
    found = heads(doc)
    assert len(found) == 4
    for head in found:
        along = max(abs(head["x"]), abs(head["z"]))
        assert along == pytest.approx(4.8 + 1.0, abs=0.8)       # r + 1 along the arm, the lateral offset aside


def test_signalAtTheJunctionNode_oneWayLeavingArmGetsNoHead() -> None:
    oneway = way(200, [4, 2, 5], [(0, -100), (0, 0), (0, 100)], oneway="yes", **RESIDENTIAL)   # drives south
    doc, _ = T.build([EW, oneway], [CENTRE_SIGNAL], [])
    found = heads(doc)
    assert len(found) == 3
    assert not any(h["z"] > 3 and abs(h["x"]) < 3 for h in found)   # nothing at the south arm: its traffic leaves


def test_axes_followTheWidestRoad() -> None:
    doc, _ = T.build([EW, NS], [CENTRE_SIGNAL], [])
    for head in heads(doc):
        along_x = abs(head["x"]) > abs(head["z"])
        assert head["axis"] == (0 if along_x else 1)


def test_loneSignal_becomesACrossingSetWithAHeadPerDirection() -> None:
    road = way(300, [10, 11, 12], [(0, 500), (50, 500), (100, 500)], **RESIDENTIAL)
    doc, _ = T.build([road], [node(11, 50, 500, highway="traffic_signals")], [])
    assert sets(doc) == [{"id": 11, "x": 50.0, "z": 500.0, "kind": T.CROSSING}]
    found = heads(doc)
    assert len(found) == 2 and {h["axis"] for h in found} == {0}
    assert found[0]["z"] != found[1]["z"]                      # one at each kerb


def test_loneSignal_withDirectionForward_hasOneHead() -> None:
    road = way(300, [10, 11, 12], [(0, 500), (50, 500), (100, 500)], **RESIDENTIAL)
    doc, _ = T.build([road], [node(11, 50, 500, highway="traffic_signals", **{"traffic_signals:direction": "forward"})], [])
    assert len(heads(doc)) == 1


def test_stopLine_sitsBeforeEachHeadAcrossItsHalfOfTheCarriageway() -> None:
    doc, _ = T.build([EW, NS], [ARM_SIGNAL, WEST_SIGNAL], [])
    line = min(lines(doc), key=lambda ln: -ln["x"])
    assert line["x"] == pytest.approx(20 + 1.5, abs=0.05)       # before the head: upstream, the traffic comes from the east
    assert line["z"] == pytest.approx(-9 / 4, abs=0.05)         # the middle of the inbound half
    assert line["w"] == 4.5 and abs(line["th"]) == pytest.approx(math.pi, abs=0.02)


def test_stopLine_onAOneWayRoad_spansTheWholeWidth() -> None:
    one = way(200, [4, 2, 5], [(0, -100), (0, 0), (0, 100)], oneway="yes", **RESIDENTIAL)
    doc, _ = T.build([EW, one], [CENTRE_SIGNAL], [])
    north = [line for line in lines(doc) if line["z"] < 0]
    assert north and north[0]["w"] == 5.5 and north[0]["x"] == pytest.approx(0, abs=0.05)


def test_stopLine_onAWideCarriageway_isCappedAndHugsTheRightKerb() -> None:
    wide = way(300, [4, 2, 5], [(0, -100), (0, 0), (0, 100)], oneway="yes", highway="primary", lanes="6", width="20")
    doc, _ = T.build([EW, wide], [CENTRE_SIGNAL], [])
    north = [line for line in lines(doc) if line["z"] < 0]
    half = T.world_roads.width(wide["tags"]) / 2
    assert north and north[0]["w"] == T.STOP_MAX_WIDTH
    assert abs(north[0]["x"]) + north[0]["w"] / 2 <= half + 0.1                 # inside the carriageway


def test_stopLine_keepsClearOfAZebra() -> None:
    zebra = [18.0, 0.0, 0, 9.0, 0]                               # stripes from x = 16.5 to 19.5 over the whole road
    plain, _ = T.build([EW, NS], [ARM_SIGNAL, WEST_SIGNAL], [])
    doc, _ = T.build([EW, NS], [ARM_SIGNAL, WEST_SIGNAL], [], zebras=[[40.0, 0.0, 0, 9.0, 0]])
    cleared, _ = T.build([EW, NS], [ARM_SIGNAL, WEST_SIGNAL], [], zebras=[zebra])
    assert lines(doc) == lines(plain)
    assert max(ln["x"] for ln in lines(cleared)) > 19.5 + T.ZEBRA_CLEAR


def test_signalledCrossingNearAJunctionSet_givesTwoPedHeadsInThatSet() -> None:
    near = node(7, 25, 0, highway="crossing", crossing="traffic_signals")
    road = way(100, [1, 9, 2, 6, 7, 3], [(-100, 0), (-20, 0), (0, 0), (20, 0), (25, 0), (100, 0)], **PRIMARY)
    doc, _ = T.build([road, NS], [ARM_SIGNAL, WEST_SIGNAL], [near])
    ped = [h for h in heads(doc) if h["ped"]]
    assert len(ped) == 2 and {h["set"] for h in ped} == {2}
    assert ped[0]["z"] * ped[1]["z"] < 0                           # one at each edge
    assert [s["id"] for s in sets(doc)] == [2]


def test_signalledCrossingFarFromAnySet_isASetOfItsOwnWithCarHeads() -> None:
    road = way(300, [10, 11, 12], [(0, 500), (50, 500), (100, 500)], **RESIDENTIAL)
    doc, _ = T.build([road], [], [node(11, 50, 500, highway="crossing", crossing="traffic_signals")])
    assert sets(doc) == [{"id": 11, "x": 50.0, "z": 500.0, "kind": T.CROSSING}]
    found = heads(doc)
    assert sum(h["ped"] for h in found) == 2 and sum(not h["ped"] for h in found) == 2


@pytest.mark.parametrize("tags", [dict(crossing="zebra"), dict(crossing="marked"), dict(crossing="unmarked")])
def test_zebraCrossings_neverMakeASignalSet(tags) -> None:
    road = way(300, [10, 11, 12], [(0, 500), (50, 500), (100, 500)], **RESIDENTIAL)
    doc, _ = T.build([road], [], [node(11, 50, 500, highway="crossing", **tags)])
    assert doc["sets"] == [] and doc["heads"] == []


def test_signalOutsideTheFrame_isDropped() -> None:
    frame = {"x0": 30, "x1": 100, "z0": -50, "z1": 50}
    doc, _ = T.build([EW, NS], [ARM_SIGNAL], [], frame=frame)
    assert doc["heads"] == [] and doc["sets"] == []


def test_duplicateSignalNodes_neverGiveTwoHeadsOnTheSameSpot() -> None:
    twin = node(8, 20.3, 0, highway="traffic_signals")
    road = way(100, [1, 2, 6, 8, 3], [(-100, 0), (0, 0), (20, 0), (20.3, 0), (100, 0)], **PRIMARY)   # lone: a crossing
    doc, stats = T.build([road, NS], [ARM_SIGNAL, twin], [])
    found = heads(doc)
    assert stats["duplicates"] >= 1
    assert all(math.hypot(a["x"] - b["x"], a["z"] - b["z"]) >= T.DUPLICATE for i, a in enumerate(found) for b in found[i + 1:])


def test_twoHeadsFacingTheSameWayCloseTogether_areOneEvenFromTwoSets() -> None:
    a = {"set": 1, "ped": False, "x": 0.0, "z": 0.0, "_t": (1.0, 0.0)}
    b = {"set": 2, "ped": False, "x": 2.0, "z": 0.5, "_t": (1.0, 0.0)}
    c = {"set": 2, "ped": False, "x": 2.0, "z": 0.5, "_t": (0.0, 1.0)}
    stats = {"duplicates": 0}
    assert T._without_duplicates([a, b, c], stats) == [a, c]
    assert stats["duplicates"] == 1


def _street_with_junctions(xs):
    """One primary street west-east with a residential side street and a centre signal at each x."""
    refs = list(range(1000, 1000 + len(xs)))
    street = way(100, refs, [(x, 0) for x in xs], **PRIMARY)
    sides = [way(200 + i, [3000 + i, ref, 4000 + i], [(x, -100), (x, 0), (x, 100)], **RESIDENTIAL) for i, (ref, x) in enumerate(zip(refs, xs))]
    signals = [node(ref, x, 0, highway="traffic_signals") for ref, x in zip(refs, xs)]
    return [street, *sides], signals


def test_neighbouringSets_shareOneGroupAndOneAxisJudgement() -> None:
    ways, signals = _street_with_junctions([0, 25, 500])
    doc, _ = T.build(ways, signals, [])
    group = group_of(doc)
    assert group[1000] == group[1001] and group[1002] == 1002 and group[1000] != group[1002]
    car = [h for h in heads(doc) if not h["ped"]]
    along_street = [h for h in car if abs(math.cos(h["th"])) > 0.9]
    across = [h for h in car if abs(math.sin(h["th"])) > 0.9]
    assert along_street and across
    assert {h["axis"] for h in along_street} == {0} and {h["axis"] for h in across} == {1}


def test_aGroup_neverStretchesPastItsExtent() -> None:
    ways, signals = _street_with_junctions([0, 25, 50, 75, 100, 125, 150, 175, 200])
    doc, _ = T.build(ways, signals, [])
    xs: dict = {}
    for s in doc["sets"]:
        xs.setdefault(s[4], []).append(s[1])
    assert len(xs) > 1
    assert all(max(v) - min(v) <= T.GROUP_EXTENT for v in xs.values())


class Blocking:
    """Obstacles for the tests: `blocked_at(x, z)` says what is in the way, `walk` is a sidewalk strip."""

    def __init__(self, blocked_at=lambda x, z: False, walk=lambda x, z: False, deck=None):
        self.blocked_at, self.walk, self.deck = blocked_at, walk, deck

    def blocked(self, x, z, deck=False):
        return self.blocked_at(x, z)

    def on_walk(self, x, z):
        return self.walk(x, z)

    def deck_half(self, x, z):
        return self.deck


def test_mast_inACarriageway_movesOutwardsToTheFreeSpot() -> None:
    obstacles = Blocking(blocked_at=lambda x, z: z > -6.5 and x > 0)           # something fills the first 1.4 m past the edge
    doc, stats = T.build([EW, NS], [ARM_SIGNAL, WEST_SIGNAL], [], obstacles)
    east = min(heads(doc), key=lambda h: -h["x"])
    assert east["z"] <= -6.5 and stats["moved"] >= 1


def test_mast_prefersTheSidewalkOverCloserFreeGround() -> None:
    obstacles = Blocking(walk=lambda x, z: -7.5 < z < -6.0)
    doc, _ = T.build([EW, NS], [ARM_SIGNAL, WEST_SIGNAL], [], obstacles)
    east = min(heads(doc), key=lambda h: -h["x"])
    assert -7.5 < east["z"] < -6.0


def test_mast_withNoFreeSpot_isDropped() -> None:
    doc, stats = T.build([EW, NS], [ARM_SIGNAL], [], Blocking(blocked_at=lambda x, z: True))
    assert doc["heads"] == [] and doc["sets"] == [] and doc["stopLines"] == [] and stats["dropped"] == 2


def test_mast_onADeck_standsInsideTheParapet() -> None:
    doc, _ = T.build([EW, NS], [ARM_SIGNAL], [], Blocking(deck=4.5))
    for head in heads(doc):
        assert head["deck"] == 1
        assert abs(head["z"]) == pytest.approx(4.5 - T.DECK_INSET, abs=0.1)


def test_mast_onATaggedBridgeWay_isADeckMast() -> None:
    bridge = way(100, EW["refs"], EW["pts"], bridge="yes", **PRIMARY)
    doc, _ = T.build([bridge, NS], [ARM_SIGNAL], [])
    assert heads(doc)
    for head in heads(doc):
        assert head["deck"] == 1 and abs(head["z"]) < 4.5


def test_signalOnATunnelOrFootway_isIgnored() -> None:
    tunnel = way(100, EW["refs"], EW["pts"], tunnel="yes", **PRIMARY)
    doc, _ = T.build([tunnel, NS], [ARM_SIGNAL], [])
    assert doc["heads"] == []


def test_document_isDeterministicAndSorted() -> None:
    first, _ = T.build([EW, NS], [CENTRE_SIGNAL], [])
    second, _ = T.build([NS, EW], [CENTRE_SIGNAL], [])
    assert first == second
    assert first["format"] == "TRF1" and "OpenStreetMap" in first["source"]
