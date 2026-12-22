"""#2442: the OSM surface tags of the Zürich frame -- which ways get a material id and which are paved areas.

Plain dicts, no pbf: `surface_records` itself is the contract (ways with points in world metres); `read_ways` only
feeds it the extract. The ids land as `sf` on the tile road records (parts 4 and 5 of #2439 draw them).
"""
import pytest

import surface_osm as S


def way(osm_id, pts, closed=False, **tags):
    return {"id": osm_id, "pts": pts, "closed": closed, "tags": tags}

SQUARE = [(0, 0), (10, 0), (10, 10), (0, 10), (0, 0)]

@pytest.mark.parametrize("surface,expected", [("asphalt", 0), ("paved", 0), ("sett", 1), ("cobblestone", 1),
    ("paving_stones", 2), ("concrete:plates", 2), ("fine_gravel", 3), ("compacted", 3), ("grass", 4), ("ground", 5),
    ("wood", None), ("metal", None), (None, None), ("", None)])
def test_materialId_osmValue_mapsToTheSpecTable(surface, expected):
    assert S.material_id(surface) == expected

def test_surfaceRecords_highwayWay_goesToWays():
    out = S.surface_records([way(7, [(0, 0), (5, 0)], highway="residential", surface="sett")])
    assert out == {"ways": {"7": 1}, "areas": []}

def test_surfaceRecords_closedSquare_isAnArea_ringRounded():
    out = S.surface_records([way(8, [(0.04, 0), (10, 0), (10, 10), (0, 10), (0.04, 0)], closed=True, place="square", surface="sett")])
    assert out["areas"] == [{"sf": 1, "ring": [[0.0, 0], [10, 0], [10, 10], [0, 10]]}]

def test_surfaceRecords_closedPedestrianHighway_isBothWayAndArea():
    out = S.surface_records([way(9, SQUARE, closed=True, highway="pedestrian", surface="paving_stones")])
    assert out["ways"] == {"9": 2} and len(out["areas"]) == 1

def test_surfaceRecords_openPedestrianWay_isNoArea():
    assert S.surface_records([way(9, SQUARE[:4], highway="pedestrian", surface="sett")])["areas"] == []

def test_surfaceRecords_tinyOrUnmappedArea_dropped():
    small = [(0, 0), (4, 0), (4, 4), (0, 4), (0, 0)]                      # 16 m2
    out = S.surface_records([way(1, small, closed=True, amenity="parking", surface="asphalt"),
                             way(2, SQUARE, closed=True, amenity="parking", surface="wood"),
                             way(3, SQUARE, closed=True, building="yes", surface="concrete")])
    assert out["areas"] == []
