"""#1900: the trees of the city register -- which WFS points of the two Stadt Zürich layers become drawn trees.

Plain dicts, no WFS: the functions themselves are the contract. A feature is shaped like the WFS GeoJSON
feature it comes from: `{"geometry": {"coordinates": [E, N]}, "properties": {...}}` in EPSG:2056, the
properties the spec names (`hoehe`, `baumart_lat`, `genauigkeit` on the Bauminventar; `kronendurchmesser`,
`baumgattunglat` on the Baumkataster). `join_trees` is the join measured in the design doc.
"""
import json
import math

import pytest

import trees_zuerich as T

ORIGIN = {"E": 2683375.0, "N": 1247375.0}


def inv(e, n, hoehe, baumart="unbekannt", genauigkeit="aufgenommen 5m"):
    """A Bauminventar point at LV95 (e, n) of height `hoehe` m."""
    return {"geometry": {"coordinates": [e, n]},
            "properties": {"hoehe": hoehe, "baumart_lat": baumart, "genauigkeit": genauigkeit}}


def kat(e, n, kronendurchmesser, gattung="Tilia"):
    """A Baumkataster point at LV95 (e, n) with a measured crown of `kronendurchmesser` m."""
    return {"geometry": {"coordinates": [e, n]},
            "properties": {"kronendurchmesser": kronendurchmesser, "baumgattunglat": gattung}}


@pytest.mark.parametrize("genus", [
    "Picea", "Pinus", "Abies", "Larix", "Cedrus", "Taxus", "Thuja", "Chamaecyparis", "Cupressus",
    "Pseudotsuga", "Sequoia", "Sequoiadendron", "Tsuga", "Metasequoia", "Juniperus",
])
def test_treeClass_coniferGenera_areConifers(genus) -> None:
    assert T.tree_class(genus) == 1


@pytest.mark.parametrize("genus", ["Tilia", "Acer", "Platanus", "Fagus", "Quercus", "unbekannt", ""])
def test_treeClass_everythingElse_isABroadleaf(genus) -> None:
    assert T.tree_class(genus) == 0


def test_treeClass_noGenusAtAll_isABroadleaf() -> None:
    assert T.tree_class(None) == 0


def test_toWorld_lv95ToWorldMetres() -> None:
    # x grows east, z grows south: a point north-east of the origin lands at (+x, +z)
    assert T.to_world(2683385.0, 1247365.0, ORIGIN) == (10.0, 10.0)
    assert T.to_world(2683365.0, 1247385.0, ORIGIN) == (-10.0, -10.0)


def test_joinTrees_katasterWithinAMetre_donatesItsCrown() -> None:
    records = T.join_trees([inv(2683375.0, 1247375.0, 12.0)], [kat(2683375.6, 1247375.2, 7.0)], ORIGIN)
    assert records == [[0.0, 0.0, 12.0, 7.0, 0, 1]]


def test_joinTrees_katasterWithinAMetre_backfillsAnUnknownGenus() -> None:
    records = T.join_trees([inv(2683375.0, 1247375.0, 12.0)], [kat(2683375.4, 1247375.0, 6.0, "Picea")], ORIGIN)
    assert records[0][4] == 1


def test_joinTrees_knownInventoryGenus_isNotOverwritten() -> None:
    records = T.join_trees([inv(2683375.0, 1247375.0, 12.0, "Picea abies")],
                           [kat(2683375.4, 1247375.0, 6.0, "Tilia")], ORIGIN)
    assert records[0][4] == 1


def test_joinTrees_inventorySpecies_ownGenusClassifies() -> None:
    records = T.join_trees([inv(2683375.0, 1247375.0, 12.0, "Picea abies")], [], ORIGIN)
    assert records[0] == [0.0, 0.0, 12.0, pytest.approx(7.4), 1, 1]


def test_joinTrees_withoutAMatch_crownFromTheHeight() -> None:
    records = T.join_trees([inv(2683375.0, 1247375.0, 20.0)], [], ORIGIN)
    assert records[0][3] == pytest.approx(12.4)   # 0.62 * 20


@pytest.mark.parametrize("hoehe, crown", [(2.0, 1.5), (40.0, 18.0)])   # clamped at both ends
def test_joinTrees_derivedCrown_isClamped(hoehe, crown) -> None:
    records = T.join_trees([inv(2683375.0, 1247375.0, hoehe)], [], ORIGIN)
    assert records[0][3] == pytest.approx(crown)


def test_joinTrees_katasterFarFromAnyInventory_isItsOwnTree() -> None:
    records = T.join_trees([], [kat(2683475.0, 1247275.0, 10.0)], ORIGIN)
    assert records == [[100.0, 100.0, 16.0, 10.0, 0, 1]]   # height 1.6 * crown, surveyed


@pytest.mark.parametrize("crown, height", [(25.0, 30.0), (1.0, 4.0)])   # clamped at both ends
def test_joinTrees_ownTreeHeight_isClamped(crown, height) -> None:
    records = T.join_trees([], [kat(2683475.0, 1247275.0, crown, "Picea")], ORIGIN)
    assert (records[0][2], records[0][4]) == (height, 1)


def test_joinTrees_severalOwnTreesBesideInventory_allKept() -> None:
    inventory = [inv(2683375.0, 1247375.0, 20.0)]
    cadastre = [kat(2683475.0, 1247375.0, 8.0), kat(2683575.0, 1247375.0, 9.0), kat(2683675.0, 1247375.0, 10.0)]
    records = T.join_trees(inventory, cadastre, ORIGIN)
    assert len(records) == 4


def test_joinTrees_katasterBetweenOneAndTwoMetres_isDropped() -> None:
    # not close enough to donate its crown (1 m), close enough to be the same tree (2 m): neither
    records = T.join_trees([inv(2683375.0, 1247375.0, 20.0)], [kat(2683376.5, 1247375.0, 9.0)], ORIGIN)
    assert records == [[0.0, 0.0, 20.0, pytest.approx(12.4), 0, 1]]


def test_joinTrees_tlmTrees_areNotSurveyed() -> None:
    records = T.join_trees([inv(2683375.0, 1247375.0, 12.0, genauigkeit="TLM3D - Einzelbäume"),
                            inv(2683385.0, 1247375.0, 13.0, genauigkeit="TLM3D - Gehölzflächen"),
                            inv(2683395.0, 1247375.0, 14.0)], [], ORIGIN)
    assert [record[5] for record in records] == [0, 0, 1]   # the order itself is tile_rows' work (Task 2)


def test_joinTrees_roundsToDecimetres() -> None:
    records = T.join_trees([inv(2683375.123, 1247374.877, 12.34)], [kat(2683375.4, 1247375.1, 7.26)], ORIGIN)
    assert records == [[0.1, 0.1, 12.3, 7.3, 0, 1]]


def test_joinTrees_brokenPoints_areSkipped() -> None:
    broken = [{"geometry": {"coordinates": []}, "properties": {"hoehe": 12.0}},
              {"properties": {"hoehe": 12.0}},
              inv(2683375.0, 1247375.0, 12.0)]
    assert T.join_trees(broken, [{"geometry": None, "properties": {"kronendurchmesser": 7.0}}], ORIGIN) \
        == [[0.0, 0.0, 12.0, pytest.approx(7.4), 0, 1]]


def test_joinTrees_manyPoints_matchTheNearestInventoryTree() -> None:
    # three inventory trees 10 m apart along +x; every kataster point joins its nearest one
    inventar = [inv(2683375.0 + 10.0 * k, 1247375.0, 10.0 + k) for k in range(3)]
    kataster = [kat(2683375.0 + 10.0 * k + 0.4, 1247375.0, 5.0 + k) for k in range(3)]
    records = T.join_trees(inventar, kataster, ORIGIN)
    assert [(record[0], record[3]) for record in records] == [(0.0, 5.0), (10.0, 6.0), (20.0, 7.0)]


def test_joinTrees_twoKatasterPointsOnOneInventory_theNearestWins() -> None:
    records = T.join_trees([inv(2683375.0, 1247375.0, 12.0)],
                           [kat(2683375.9, 1247375.0, 9.0), kat(2683375.2, 1247375.0, 6.0)], ORIGIN)
    assert records[0][3] == pytest.approx(6.0)


# ---------------------------------------------------------------- Task 2: drops, tiling, output

# the tile grid of data/index.json
TILE = {"x0": -4376, "z0": -2628, "size": 500, "cols": 17, "rows": 13}


def record(x, z, height=12.0, crown=7.0, kind=0, surveyed=1):
    return [x, z, height, crown, kind, surveyed]


def road(pts, w=6, bridge=False, layer=0, tunnel=False):
    return {"pts": [list(p) for p in pts], "w": w, "bridge": bridge, "layer": layer, "tunnel": tunnel}


def feature(ring):
    return {"ring": [list(p) for p in ring]}


GROUND_ROAD = road([(100, 100), (200, 100)])       # along z = 100, w 6: the ribbon spans z 97..103
BRIDGE_ROAD = road([(100, 200), (200, 200)], bridge=True, layer=1)
TUNNEL_ROAD = road([(100, 250), (200, 250)], tunnel=True)
HOUSE = feature([(100, 300), (120, 300), (120, 320), (100, 320)])
WOOD = feature([(300, 100), (400, 100), (400, 200), (300, 200)])


def test_dropBlocked_treeOnAGroundRoadRibbon_dropped() -> None:
    records = [record(150.0, 100.0), record(150.0, 102.9)]   # the centre line, and 2.9 m off it (w/2 = 3)
    assert T.drop_blocked(records, [GROUND_ROAD], [], []) == []


def test_dropBlocked_treeBesideTheRibbon_kept() -> None:
    assert T.drop_blocked([record(150.0, 103.1)], [GROUND_ROAD], [], []) == [record(150.0, 103.1)]


def test_dropBlocked_treeOnABridgeRoad_kept() -> None:
    records = [record(150.0, 200.0)]
    assert T.drop_blocked(records, [BRIDGE_ROAD], [], []) == records


def test_dropBlocked_treeOnATunnelRoad_kept() -> None:
    records = [record(150.0, 250.0)]
    assert T.drop_blocked(records, [TUNNEL_ROAD], [], []) == records


def test_dropBlocked_treeOnARaisedRoad_kept() -> None:
    # a non-bridge road of another layer is not a ground ribbon (a deck or cutting the game draws elsewhere)
    records = [record(150.0, 100.0)]
    assert T.drop_blocked(records, [road([(100, 100), (200, 100)], layer=1)], [], []) == records


def test_dropBlocked_treeAgainstABuilding_dropped() -> None:
    inside, against = record(110.0, 310.0), record(120.6, 310.0)   # inside, and 0.6 m outside the wall
    assert T.drop_blocked([inside, against], [], [HOUSE], []) == []


def test_dropBlocked_treeTwoMetresFromAWall_kept() -> None:
    records = [record(122.0, 310.0)]                               # 2 m outside the wall at x = 120
    assert T.drop_blocked(records, [], [HOUSE], []) == records


def test_dropBlocked_treeInsideAForestRing_dropped() -> None:
    assert T.drop_blocked([record(350.0, 150.0)], [], [], [WOOD]) == []


def test_dropBlocked_treeOutsideAForestRing_kept() -> None:
    records = [record(402.0, 150.0)]
    assert T.drop_blocked(records, [], [], [WOOD]) == records


def test_dropBlocked_allRulesTogether() -> None:
    records = [
        record(150.0, 100.0),    # on the ground road
        record(150.0, 200.0),    # on the bridge road: stays
        record(150.0, 250.0),    # on the tunnel road: stays
        record(110.0, 310.0),    # inside the house
        record(122.0, 310.0),    # 2 m from the wall: stays
        record(350.0, 150.0),    # in the forest
        record(150.0, 103.1),    # beside the ribbon: stays
    ]
    kept = T.drop_blocked(records, [GROUND_ROAD, BRIDGE_ROAD, TUNNEL_ROAD], [HOUSE], [WOOD])
    assert kept == [records[1], records[2], records[4], records[6]]


def test_dropBlocked_brokenRings_doNotCrash() -> None:
    assert T.drop_blocked([record(150.0, 100.0)], [road([(100, 100), (200, 100)]), road([(100, 400), (200, 400)])],
                          [feature([(10, 10)])], [feature([])]) == []


def _fnv(text: str) -> int:
    """FNV-1a (32 bit), as the design doc orders a tile's trees."""
    h = 0x811C9DC5
    for byte in text.encode("utf-8"):
        h = ((h ^ byte) * 0x01000193) & 0xFFFFFFFF
    return h


def test_tileRows_bucketsHalfOpen_namedIJ() -> None:
    records = [
        record(-4376.0, -2628.0),        # the corner of 0_0
        record(-3876.1, -2628.0),        # a hair inside 0_0's east edge
        record(-3876.0, -2628.0),        # exactly on it: tile 1_0 (half-open)
        record(-4376.0, -2128.0),        # exactly on 0_0's south edge: tile 0_1
        record(-3500.0, -2000.0),        # inside tile 1_1
    ]
    assert sorted(T.tile_rows(records, TILE)) == ["0_0", "0_1", "1_0", "1_1"]


def test_tileRows_rowsAreFiveWide_surveyedStripped() -> None:
    rows = T.tile_rows([record(-3500.0, -2500.0, 12.0, 7.0, 1, 0)], TILE)
    assert rows == {"1_0": [[-3500.0, -2500.0, 12.0, 7.0, 1]]}


def test_tileRows_surveyedFirstThenTlm() -> None:
    records = [record(-3500.0, -2500.0, surveyed=0), record(-3501.0, -2501.0, surveyed=1)]
    rows = T.tile_rows(records, TILE)
    assert len(rows["1_0"]) == 2
    # the surveyed tree first, whatever the input order
    assert rows["1_0"][0][2] == records[1][2]


def test_tileRows_hashOrderWithinEachGroup() -> None:
    surveyed = [record(-3500.0 + k, -2500.0, surveyed=1) for k in range(5)]
    tlm = [record(-3500.0 + k, -2500.0 + 10, surveyed=0) for k in range(5)]
    rows = T.tile_rows(surveyed + tlm, TILE)["1_0"]
    expected = sorted(surveyed, key=lambda r: _fnv(f"{r[0]},{r[1]}")) \
        + sorted(tlm, key=lambda r: _fnv(f"{r[0]},{r[1]}"))
    assert rows == [[*r[:5]] for r in expected]


def test_tileRows_sameInputSameFile() -> None:
    records = [record(-3500.0 + 0.7 * k, -2500.0 - 0.3 * k, surveyed=k % 2) for k in range(40)]
    assert T.tile_rows(records, TILE) == T.tile_rows(records, TILE)


def test_tileRows_outsideTheGrid_dropped() -> None:
    assert T.tile_rows([record(-4376.1, -2628.0)], TILE) == {}       # a hair west of the frame
    assert T.tile_rows([record(4124.0, -2628.0)], TILE) == {}        # exactly on the east edge
    assert T.tile_rows([record(-3500.0, 3872.0)], TILE) == {}        # exactly on the south edge


def test_tileRows_aPrefixKeepsThePriority() -> None:
    # the point of the order: a budget cut (streetTreeRows takes a prefix) keeps every surveyed tree and
    # thins the TLM tail, and within that tail the hash order decides -- an even, stable subset
    surveyed = [record(-3500.0 + 0.4 * k, -2500.0, surveyed=1) for k in range(20)]
    tlm = [record(-3500.0 + 0.4 * k, -2400.0, surveyed=0) for k in range(20)]
    rows = T.tile_rows(surveyed + tlm, TILE)["1_0"]
    surveyed_hash_order = [[*r[:5]] for r in sorted(surveyed, key=lambda r: _fnv(f"{r[0]},{r[1]}"))]
    tlm_hash_order = [[*r[:5]] for r in sorted(tlm, key=lambda r: _fnv(f"{r[0]},{r[1]}"))]
    cut = rows[:25]
    assert cut[:20] == surveyed_hash_order                  # the surveyed trees all stay, in hash order
    assert cut[20:] == tlm_hash_order[:5]                   # the TLM tail thins in hash order


def _geojson(features):
    return {"type": "FeatureCollection", "features": features}


def test_main_buildsTheSidecarsAndMeta(tmp_path) -> None:
    build = tmp_path / "build"
    build.mkdir()
    # world (0, 0): tile 8_5; a second inventory tree at world (0, 30), a TLM one, under the road
    (build / "bauminventar.geojson").write_text(json.dumps(_geojson([
        inv(2683375.0, 1247375.0, 12.0),
        inv(2683375.0, 1247345.0, 9.0, genauigkeit="TLM3D - Einzelbäume"),
    ])), encoding="utf-8")
    # one crown for the first tree; one kataster-only tree at world (100, 100), inside the forest
    (build / "baumkataster.geojson").write_text(json.dumps(_geojson([
        kat(2683375.5, 1247375.0, 7.0),
        kat(2683475.0, 1247275.0, 10.0, "Picea"),
    ])), encoding="utf-8")

    data = tmp_path / "data"
    (data / "tiles").mkdir(parents=True)
    (data / "meta.json").write_text(json.dumps({"origin": ORIGIN}), encoding="utf-8")
    (data / "index.json").write_text(json.dumps({"tile": TILE}), encoding="utf-8")
    (data / "tiles" / "8_5.json").write_text(json.dumps(
        {"roads": [road([(-3.0, 30.0), (3.0, 30.0)], w=6)], "buildings": [], "forests": []}), encoding="utf-8")
    (data / "tiles" / "9_5.json").write_text(json.dumps(
        {"roads": [], "buildings": [], "forests": [feature([(90, 90), (110, 90), (110, 110), (90, 110)])]}),
        encoding="utf-8")

    assert T.main(["--build", str(build), "--data", str(data)]) == 0

    written = json.loads((data / "trees" / "8_5.json").read_text(encoding="utf-8"))
    assert written["format"] == "TRE1"
    assert written["trees"] == [[0.0, 0.0, 12.0, 7.0, 0]]   # the road and forest trees are gone
    meta = json.loads((data / "trees" / "meta.json").read_text(encoding="utf-8"))
    assert meta["sources"] == list(T.SOURCES)
    assert meta["counts"] == {"inventar": 2, "kataster": 2, "trees": 1, "dropped": 2, "tiles": 1}
    assert meta["fetched"]


def test_main_withoutATreeForATile_writesAnEmptySidecar(tmp_path) -> None:
    build = tmp_path / "build"
    build.mkdir()
    (build / "bauminventar.geojson").write_text(json.dumps(_geojson([inv(2683375.0, 1247375.0, 12.0)])), encoding="utf-8")
    (build / "baumkataster.geojson").write_text(json.dumps(_geojson([])), encoding="utf-8")
    data = tmp_path / "data"
    (data / "tiles").mkdir(parents=True)
    (data / "meta.json").write_text(json.dumps({"origin": ORIGIN}), encoding="utf-8")
    (data / "index.json").write_text(json.dumps({"tile": TILE}), encoding="utf-8")
    # the only tree stands on its tile's road: its sidecar is empty (a missing file would be a 404 console error)
    (data / "tiles" / "8_5.json").write_text(json.dumps(
        {"roads": [road([(-3.0, 0.0), (3.0, 0.0)], w=6)], "buildings": [], "forests": []}), encoding="utf-8")

    assert T.main(["--build", str(build), "--data", str(data)]) == 0
    assert json.loads((data / "trees" / "8_5.json").read_text(encoding="utf-8")) == {"format": "TRE1", "trees": []}
    meta = json.loads((data / "trees" / "meta.json").read_text(encoding="utf-8"))
    assert meta["counts"]["tiles"] == 0


def test_withEmptyTiles_everyTileGetsASidecar() -> None:
    rows = {"1_1": [[1.0, 2.0, 12.0, 6.0, 0]]}
    assert T.with_empty_tiles(rows, ["0_0", "1_1"]) == {"0_0": [], "1_1": [[1.0, 2.0, 12.0, 6.0, 0]]}
