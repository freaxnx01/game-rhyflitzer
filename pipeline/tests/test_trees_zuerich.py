"""#1900: the trees of the city register -- which WFS points of the two Stadt Zürich layers become drawn trees.

Plain dicts, no WFS: the functions themselves are the contract. A feature is shaped like the WFS GeoJSON
feature it comes from: `{"geometry": {"coordinates": [E, N]}, "properties": {...}}` in EPSG:2056, the
properties the spec names (`hoehe`, `baumart_lat`, `genauigkeit` on the Bauminventar; `kronendurchmesser`,
`baumgattunglat` on the Baumkataster). `join_trees` is the join measured in the design doc.
"""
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
