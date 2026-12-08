"""#1555: OSM parks and squares with their trees for the Zürich PoC (poc/webgpu-zuerich/data/parks.json)."""
import shapely

import parks_osm as P
from osm_read import Area

CLIP = shapely.box(-1000, -1000, 1000, 1000)


def park(i, geom, **tags):
    return Area(i, True, tags, geom)


def test_classify_parks_squares_and_ground():
    assert P.classify({"leisure": "park"}) == ("park", "grass")
    assert P.classify({"leisure": "garden"}) == ("garden", "grass")
    assert P.classify({"leisure": "park", "surface": "gravel"}) == ("park", "gravel")
    assert P.classify({"place": "square"}) == ("square", "paved")
    assert P.classify({"place": "square", "surface": "fine_gravel"}) == ("square", "gravel")
    assert P.classify({"place": "square", "surface": "grass"}) == ("square", "grass")
    assert P.classify({"leisure": "garden", "access": "private"}) is None   # a back garden, not a public park
    assert P.classify({"landuse": "grass"}) is None
    assert P.classify({"building": "yes", "leisure": "park"}) is None


def test_build_keeps_parks_in_the_clip_with_rings_and_holes():
    hole = shapely.box(10, 10, 20, 20)
    g = shapely.box(0, 0, 60, 60).difference(hole)
    parks, trees, stats = P.build([park(7, g, leisure="park", name="Lindenhof"),
                                   park(8, shapely.box(5000, 0, 5050, 50), leisure="park"),
                                   park(9, shapely.box(0, 100, 50, 150), building="yes")], [], [], [], [], CLIP)
    assert [p["id"] for p in parks] == [7]
    assert parks[0]["kind"] == "park" and parks[0]["ground"] == "grass" and parks[0]["name"] == "Lindenhof"
    assert len(parks[0]["ring"]) == 4 and len(parks[0]["holes"]) == 1
    assert stats["parks"] == 1


def test_mapped_trees_win_over_the_scatter():
    g = shapely.box(0, 0, 100, 100)
    parks, trees, stats = P.build([park(1, g, leisure="park")], [(30.0, 40.0), (500.0, 500.0)], [], [], [], CLIP)
    assert trees == [{"x": 30.0, "z": 40.0, "osm": True}]
    assert stats["trees_osm"] == 1 and stats.get("trees_scatter", 0) == 0


def test_scatter_is_sparse_deterministic_and_keeps_off_paths_roads_and_buildings():
    g = shapely.box(0, 0, 120, 120)
    path = shapely.LineString([(60, -10), (60, 130)])
    building = {"ring": [[0, 0], [30, 0], [30, 30], [0, 30]]}
    road = {"pts": [[-10, 110], [130, 110]], "w": 6.0}
    args = ([park(1, g, leisure="park")], [], [path], [building], [road], CLIP)
    parks, trees, stats = P.build(*args)
    assert trees == P.build(*args)[1]                                      # same input, same trees
    assert 20 <= len(trees) <= 120 * 120 / P.SPACING ** 2                 # sparse: at most one per grid cell
    for t in trees:
        pt = shapely.Point(t["x"], t["z"])
        assert t["osm"] is False and g.contains(pt)
        assert abs(t["x"] - 60) >= P.PATH_GAP
        assert not (t["x"] < 30 + P.BUILDING_GAP and t["z"] < 30 + P.BUILDING_GAP)
        assert abs(t["z"] - 110) >= 3.0 + P.ROAD_GAP
    assert stats["trees_scatter"] == len(trees)


def test_paved_squares_get_no_scatter():
    parks, trees, _ = P.build([park(1, shapely.box(0, 0, 100, 100), place="square")], [], [], [], [], CLIP)
    assert len(parks) == 1 and trees == []


def test_tiny_parks_are_left_out():
    parks, _, stats = P.build([park(1, shapely.box(0, 0, 5, 5), leisure="park")], [], [], [], [], CLIP)
    assert parks == [] and stats["too_small"] == 1


def test_lindenhof_is_a_gravel_square_whatever_its_surface_tag():
    """The Lindenhof is gravel under its limes; OSM tags it unhewn_cobblestone (#1555, the maintainer's call)."""
    g = shapely.box(0, 0, 80, 80)
    parks, _, _ = P.build([park(P.LINDENHOF, g, place="square", surface="unhewn_cobblestone", name="Lindenhof")],
                          [], [], [], [], CLIP)
    assert parks[0]["ground"] == "gravel"
