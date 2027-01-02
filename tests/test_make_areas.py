"""#2645: the nightly patrol's area lists (tools/nightly-patrol/make_areas.py and the committed areas-*.json)."""
import importlib.util
import json
import math
from pathlib import Path

import pytest

TOOLS = Path(__file__).resolve().parents[1] / "tools/nightly-patrol"
SPEC = importlib.util.spec_from_file_location("make_areas", TOOLS / "make_areas.py")
make_areas = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(make_areas)
CONFIG = {"cell": 600, "radius": 400, "min_metres": 1000, "start": (0, 0), "min_width": 3, "skip": {"footway"}}


def road(pts, cls="residential", **more):
    return {"id": 1, "cls": cls, "w": 6, "pts": pts, **more}


def test_build_areas_skipsCellsWithHardlyAnyRoad():
    roads = [road([[10, 10], [510, 10]]), road([[1210, 10], [1210, 1510]])]
    assert [(a["cx"], a["metres"]) for a in make_areas.build_areas(roads, CONFIG)] == [(1210, 1500)]


def test_build_areas_footwaysAndNarrowLanesDoNotCount():
    roads = [road([[0, 0], [900, 0]], cls="footway"), road([[0, 50], [900, 50]], w=2)]
    assert make_areas.build_areas(roads, CONFIG) == []


def test_build_areas_centreIsOnTheRoadClosestToTheCellMiddle():
    roads = [road([[10, 100], [590, 100]]), road([[10, 500], [590, 500]]), road([[0, 0], [0, 590]])]
    [area] = make_areas.build_areas(roads, {**CONFIG, "min_metres": 100})
    assert area["cx"] == 300 and area["cz"] in (100, 500)


def test_build_areas_awkwardRoadsOnlyWhenNothingElseIsThere():
    bridge = road([[0, 300], [590, 300]], bridge=True)
    plain = road([[10, 10], [590, 10]])
    [with_both] = make_areas.build_areas([bridge, plain], {**CONFIG, "min_metres": 100})
    assert with_both["cz"] == 10
    [bridge_only] = make_areas.build_areas([bridge], {**CONFIG, "min_metres": 100})
    assert bridge_only["cz"] == 300


def test_build_areas_sortedByDistanceFromTheStart():
    roads = [road([[3010, 10], [3010, 1500]]), road([[1210, 10], [1210, 1500]])]
    assert [a["cx"] for a in make_areas.build_areas(roads, CONFIG)] == [1210, 3010]


def test_render_isValidJson_withOneAreaPerLine():
    text = make_areas.render({"game": "x", "areas": [{"cx": 1, "cz": 2, "metres": 3}, {"cx": 4, "cz": 5, "metres": 6}]})
    assert json.loads(text)["areas"][1]["cz"] == 5 and len(text.splitlines()) == 4


def test_road_document_keeps_only_drivable():
    roads = [road([[0, 0], [9, 0]]), road([[0, 5], [9, 5]], cls="footway"), road([[0, 7], [9, 7]], w=2)]
    assert make_areas.road_document("x", roads, CONFIG) == {"game": "x", "roads": [[0, 0, 9, 0]]}


def test_road_document_rounds_and_flattens():
    assert make_areas.road_document("x", [road([[0.4, 1.6], [10, 2]])], CONFIG)["roads"] == [[0, 2, 10, 2]]


def test_simplify_keepsCornersAndDropsPointsNearTheLine():
    assert make_areas.simplify([(0, 0), (50, 1), (100, 0), (100, 100)]) == [(0, 0), (100, 0), (100, 100)]


def square(x, z, size):
    return [[x, z], [x + size, z], [x + size, z + size], [x, z + size]]


@pytest.mark.parametrize("turn", [1, -1])
def test_ground_document_holeRunsAgainstItsOuterRing_whateverTheSourceDoes(turn):
    lake = {"kind": "water", "rings": [square(0, 0, 200)[::turn], square(50, 50, 50)[::turn]]}
    [outer, hole] = make_areas.ground_document("x", {"water": [lake], "forests": [], "fields": [], "streams": []})["water"]
    areas = [make_areas.ring_area(list(zip(ring[::2], ring[1::2]))) for ring in (outer, hole)]
    assert areas == [40000, -2500]


def test_ground_document_sortsFieldsAndLeavesOutTheTinyOnes():
    fields = [{"kind": kind, "ring": square(0, 0, size)} for kind, size in (("pasture", 100), ("maize", 100), ("maize", 10))]
    streams = [{"pts": [[0, 0], [5, 9]]}]
    made = make_areas.ground_document("x", {"water": [], "forests": [], "fields": fields, "streams": streams})
    assert (len(made["meadow"]), len(made["crop"]), made["stream"]) == (1, 1, [[0, 0, 5, 9]])


@pytest.mark.parametrize("game", ["zuerich", "hochrhein"])
def test_committed_ground_isWhatTheWorldDataGives(game):
    world = make_areas.zuerich_world() if game == "zuerich" else make_areas.hochrhein_world()
    committed = json.loads((TOOLS / f"ground-{game}.json").read_text(encoding="utf-8"))
    assert committed == make_areas.ground_document(game, world), f"run make_areas.py {game} again"


@pytest.mark.parametrize("game", ["zuerich", "hochrhein"])
def test_committed_list_isWhatTheRoadDataGives_andEveryCentreLiesOnADrivableRoad(game):
    config = make_areas.ZUERICH if game == "zuerich" else make_areas.HOCHRHEIN
    roads = make_areas.zuerich_roads() if game == "zuerich" else make_areas.hochrhein_roads()
    committed = json.loads((TOOLS / f"areas-{game}.json").read_text(encoding="utf-8"))
    assert committed == json.loads(make_areas.render(make_areas.document(game, roads))), f"run make_areas.py {game} again"
    committed_roads = json.loads((TOOLS / f"roads-{game}.json").read_text(encoding="utf-8"))
    assert committed_roads == make_areas.road_document(game, roads, config), f"run make_areas.py {game} again"
    drivable = [r for r in roads if make_areas.drivable(r, config)]
    for area in committed["areas"][:: max(1, len(committed["areas"]) // 25)]:   # a sample: the check is a distance to every road
        near = min(math.dist((area["cx"], area["cz"]), make_areas.nearest_on_segment(a, b, (area["cx"], area["cz"])))
                   for r in drivable for a, b in zip(r["pts"], r["pts"][1:]))
        assert near < 1.5, area
