"""#2808: the rules that place a motorway carriageway beside its surveyed inner edge and give it the width of its lanes."""
import math

import pytest

import carriageways as C

# x east, z south: travelling east (+x), right is +z
BOX = (0, -50, 100, 50)
EDGE_EAST = [[0.0, 0.0], [1000.0, 0.0]]
EDGE_WEST = [[1000.0, -1.5], [0.0, -1.5]]


def way(ident, pts, refs=None, **tags):
    return {"id": ident, "refs": refs or [ident * 1000 + k for k in range(len(pts))], "pts": [list(p) for p in pts],
            "tags": {"highway": "motorway", "oneway": "yes", **tags}}


def test_width_is_lanes_and_shoulders():
    assert [C.width_of(n) for n in (1, 2, 3, 4)] == [6.25, 9.75, 13.25, 16.75]


def test_a_carriageway_that_fits_beside_its_edge_stays():
    ways = [way(1, [(0, 5.4), (1000, 5.4)], lanes="3"), way(2, [(1000, -5.4), (0, -5.4)], lanes="2")]
    assert C.moves(ways, [EDGE_EAST, EDGE_WEST]) == {}


def test_a_lane_middle_beyond_its_own_inner_edge_moves_right_until_the_lanes_fit():
    ways = [way(1, [(0, -4), (500, -4), (1000, -4)], lanes="2")]
    shift = C.moves(ways, [EDGE_EAST])
    assert shift[1001] == pytest.approx((0, 4 + C.room(2)))
    line = C.build(ways, [EDGE_EAST])["ways"]["1"]["pts"]
    assert all(abs(z - C.room(2)) < 0.02 for _x, z in line)


def test_a_way_drawn_against_its_travel_direction_is_read_the_right_way_round():
    ways = [way(1, [(1000, -4), (500, -4), (0, -4)], lanes="2", oneway="-1")]
    row = C.build(ways, [EDGE_EAST])["ways"]["1"]
    assert row["pts"][0][0] < row["pts"][-1][0]
    back = C.apply_to_ways(ways, {"ways": {"1": row}, "lane": C.LANE})[0]
    assert back["pts"][0][0] > back["pts"][-1][0]
    assert back["refs"][0] == ways[0]["refs"][0]


def test_the_move_fades_out_along_the_road_and_shared_nodes_stay_shared():
    first = way(1, [(0, -2), (200, -2)], refs=[1, 2], lanes="2")
    second = way(2, [(200, -2), (900, 3.5)], refs=[2, 3], lanes="2")
    doc = C.build([first, second], [[[0.0, 0.0], [210.0, 0.0]]])
    a, b = doc["ways"]["1"], doc["ways"]["2"]
    assert a["pts"][-1] == b["pts"][0]
    assert b["pts"][-1] == [900, 3.5]
    steps = [abs((q[1] - p[1]) / (q[0] - p[0])) for p, q in zip(b["pts"], b["pts"][1:])]
    assert max(steps) < C.FADE + 0.02


def test_a_ramp_follows_the_node_it_hangs_on_and_keeps_its_other_end():
    main = way(1, [(0, -2), (500, -2), (1000, -2)], refs=[1, 2, 3], lanes="2")
    ramp = way(2, [(500, -2), (560, 20), (640, 60)], refs=[2, 8, 9], highway="motorway_link", lanes="1")
    row = C.build([main, ramp], [EDGE_EAST])["ways"]["2"]
    assert row["pts"][0] == pytest.approx([500, C.room(2)])
    assert row["pts"][-1] == [640, 60]


def test_a_street_at_the_end_of_the_motorway_joins_its_asphalt():
    main = way(1, [(0, 4), (500, 4)], refs=[1, 2], lanes="2")
    street = way(2, [(500, 4), (560, 4)], refs=[2, 8], highway="primary")
    doc = C.build([main, street], [EDGE_EAST])
    assert "pts" not in doc["ways"]["2"]                        # the lanes fit, so nothing of the network moves
    assert doc["ways"]["2"]["road"][0] == doc["ways"]["1"]["road"][-1]
    world = {"roads": [{"id": 2, "cls": "primary", "w": 9.0, "pts": [[500, 4], [530, 4]]}, {"id": 2, "cls": "primary", "w": 9.0, "pts": [[530, 4], [560, 4]]}]}
    first, second = C.apply_to_world(world, [main, street], doc, (0, -50, 600, 50))["roads"]
    assert first["pts"][0] == [500, 5.1]
    assert first["pts"][-1] == [530, 4]
    assert second["pts"] == [[530, 4], [560, 4]]


def test_two_motorways_that_meet_at_an_angle_share_the_point_of_their_asphalt():
    ways = [way(1, [(0, 5), (100, 5)], refs=[1, 2], lanes="2"), way(2, [(100, 5), (200, 35)], refs=[2, 3], lanes="3")]
    rows = C.build(ways, [])["ways"]
    assert rows["1"]["road"][-1] == rows["2"]["road"][0]


def test_a_road_of_the_opposite_direction_is_no_edge():
    assert C.moves([way(1, [(0, 3), (1000, 3)], lanes="2")], [EDGE_WEST]) == {}


def test_the_world_gets_the_width_the_cross_section_and_the_middle_of_the_asphalt():
    ways = [way(1, [(0, 5), (100, 5)], lanes="2")]
    world = {"roads": [
        {"id": 1, "cls": "motorway", "w": 14.0, "lanes": 2, "bridge": True, "pts": [[0, 5], [100, 5]], "tlm": [[0.0, 7], [100.0, 8]]},
        {"id": 7, "cls": "residential", "w": 5.5, "pts": [[0, 0], [9, 0]]}]}
    road, other = C.apply_to_world(world, ways, C.build(ways, [EDGE_EAST]), BOX)["roads"]
    assert (road["w"], road["cw"]) == (9.75, [0.25, 3.5, 2.5])
    assert road["pts"] == [[0, 6.1], [100, 6.1]]
    assert road["tlm"] == [[0.0, 7], [100.0, 8]]
    assert other == world["roads"][1]


def test_the_lane_bake_takes_the_width_of_the_lanes():
    ways = [way(1, [(0, 5), (100, 5)], lanes="3")]
    assert C.apply_to_ways(ways, C.build(ways, [EDGE_EAST]))[0]["laneWidth"] == 10.5
    assert math.isclose(C.lanes_width(3), 10.5)


def test_a_way_that_leaves_the_frame_altogether_is_an_error_not_a_missing_road():
    ways = [way(1, [(0, 5), (100, 5)], lanes="2")]
    world = {"roads": [{"id": 1, "cls": "motorway", "w": 14.0, "pts": [[0, 5], [100, 5]]}]}
    with pytest.raises(ValueError, match="way 1"):
        C.apply_to_world(world, ways, C.build(ways, [EDGE_EAST]), (500, 500, 600, 600))


def test_frame_box_is_the_lv95_box_around_the_origin():
    meta = {"origin": {"E": 2683375.01, "N": 1247374.999}, "bbox": {"lv95": [2676000.0, 1243500.0, 2687500.0, 1251000.0]}}
    assert C.frame_box(meta) == (-7375, -3625, 4125, 3875)
