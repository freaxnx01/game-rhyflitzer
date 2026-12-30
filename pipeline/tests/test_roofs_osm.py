"""#2853: the free-standing roofs of the Zürich frame -- which `building=roof` areas the bake keeps, and as what.

Plain dicts and numbers, no pbf and no raster: `roof_kind`, `underground`, `roof_height` and `roof_row` are the
contract; `read_roofs` only feeds them the extract. Real ids in the making: the Bellevue rotunda (relation 3082962).
"""
import numpy as np

import roofs_osm as R


def test_roofKind_fuelTagOrAFuelStationNearby_isFuel() -> None:
    assert R.roof_kind({"building": "roof", "amenity": "fuel"}, set()) == R.FUEL
    assert R.roof_kind({"building": "roof"}, {"fuel"}) == R.FUEL


def test_roofKind_shelterOrPlatform_isStop() -> None:
    assert R.roof_kind({"building": "roof", "amenity": "shelter", "shelter_type": "public_transport"}, set()) == R.STOP
    assert R.roof_kind({"building": "roof"}, {"stop"}) == R.STOP


def test_roofKind_trainPlatform_isPlatform_evenBesideATramStop() -> None:
    assert R.roof_kind({"building": "roof"}, {"train", "stop"}) == R.PLATFORM


def test_roofKind_bicycleParking_isBike() -> None:
    assert R.roof_kind({"building": "roof", "amenity": "bicycle_parking"}, set()) == R.BIKE
    assert R.roof_kind({"building": "roof"}, {"bike"}) == R.BIKE


def test_roofKind_plainRoof_isPlain() -> None:
    assert R.roof_kind({"building": "roof"}, set()) == R.PLAIN


def test_underground_tunnelLayerOrLevelBelowZero_isUnderground() -> None:
    assert R.underground({"layer": "-1"})
    assert R.underground({"level": "-2"})
    assert R.underground({"location": "underground"})
    assert not R.underground({"layer": "1"})
    assert not R.underground({})


def test_roofHeight_mostSamplesOnTheRoof_isTheirMedianOverTheGround() -> None:
    vals = np.array([404.1, 404.0, 404.2, 404.1, 400.1, 404.0, 404.1, 404.2])
    assert R.roof_height(vals, 400.0) == 4.1


def test_roofHeight_mostSamplesOnTheGround_isNone() -> None:
    vals = np.array([400.1, 400.0, 400.2, 404.1, 400.1, 400.0, 400.1, 400.2])
    assert R.roof_height(vals, 400.0) is None


def test_roofHeight_aTreeCrownOverIt_isNone() -> None:
    vals = np.array([403.0, 409.0, 412.0, 415.0, 411.0, 406.0, 414.0, 404.0])
    assert R.roof_height(vals, 400.0) is None


def test_roofHeight_tooFewSamples_isNone() -> None:
    assert R.roof_height(np.array([404.0, 404.1]), 400.0) is None


def test_taggedHeight_heightBeatsLevels_andStripsTheUnit() -> None:
    assert R.tagged_height({"height": "4.5 m", "building:levels": "2"}) == 4.5
    assert R.tagged_height({"building:levels": "1"}) is None
    assert R.tagged_height({"height": "high"}) is None


def test_roofRow_roundsToDecimetres_dropsTheClosingPoint_keepsHoles() -> None:
    row = R.roof_row("r3082962", R.STOP, [[0.04, 0.0], [10.0, 0.0], [10.0, 8.06], [0.04, 0.0]],
                     [[[4.0, 3.0], [6.0, 3.0], [6.0, 5.0], [4.0, 3.0]]], 4.3, "dsm", 1)
    assert row == {"id": "r3082962", "k": R.STOP, "ring": [[0.0, 0.0], [10.0, 0.0], [10.0, 8.1]],
                   "holes": [[[4.0, 3.0], [6.0, 3.0], [6.0, 5.0]]], "h": 4.3, "hsrc": "dsm", "layer": 1}


def test_roofRow_withoutHeightHolesOrLayer_leavesTheKeysOut() -> None:
    row = R.roof_row("w1", R.PLAIN, [[0, 0], [3, 0], [3, 3], [0, 0]], [], None, None, 0)
    assert row == {"id": "w1", "k": R.PLAIN, "ring": [[0, 0], [3, 0], [3, 3]]}


def test_inFrame_centreInsideTheFrame() -> None:
    frame = {"x0": -10, "x1": 10, "z0": -10, "z1": 10}
    assert R.in_frame([[8, 8], [9, 8], [9, 9]], frame)
    assert not R.in_frame([[11, 8], [12, 8], [12, 9]], frame)
