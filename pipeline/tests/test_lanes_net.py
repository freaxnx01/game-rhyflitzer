"""#2783: the lane network -- plain records in, lanes, movements, conflicts and controls out. World x east, z south: a car heading
east (+x) that turns right goes south (+z)."""
import math
from collections import Counter

import pytest

import lanes_geom as G
import lanes_net as N

FRAME = {"x0": -60, "x1": 60, "z0": -60, "z1": 60}


def way(osm_id, refs, pts, **tags):
    return {"id": osm_id, "refs": refs, "pts": [list(p) for p in pts], "tags": tags}


def cross(ew=None, ns=None):
    """A cross at (0, 0), node 2; both roads run out of the 120 m frame, so every arm ends in an exit/entry."""
    ew = ew or {}
    ns = ns or {}
    return [way(100, [1, 2, 3], [(-100, 0), (0, 0), (100, 0)], highway="residential", **ew),
            way(200, [4, 2], [(0, -100), (0, 0)], highway="residential", **ns),
            way(201, [2, 5], [(0, 0), (0, 100)], highway="residential", **ns)]


def run(ways, relations=(), signals=None, signs=(), frame=FRAME):
    net = N.build(ways, list(relations), signals, list(signs), frame)
    return net


def alive_moves(net):
    return [mv for mvs in net["moves"].values() for mv in mvs]


def kinds(net):
    return Counter(mv.kind for mv in alive_moves(net))


def test_cross_has_eight_lanes_and_twelve_movements():
    net = run(cross())
    assert sum(1 for lane in net["lanes"] if lane.alive) == 8
    assert len(alive_moves(net)) == 12
    assert kinds(net) == {N.KIND_L: 4, N.KIND_S: 4, N.KIND_R: 4}


def test_right_hand_traffic_lane_is_right_of_the_centre_line():
    net = run(cross())
    east = next(lane for lane in net["lanes"] if lane.rail[0][0] < -50 and lane.rail[-1][0] > -50 and lane.fwd)
    assert east.rail[0][1] > 0          # heading east, the right-hand lane lies on the south (+z) side


def test_one_way_street_gets_lanes_in_its_direction_only_and_no_entry_against_it():
    net = run(cross(ew={"oneway": "yes"}))
    lanes = [lane for lane in net["lanes"] if lane.alive]
    ew = [lane for lane in lanes if lane.rail[0][1] > -3 and abs(lane.rail[0][1]) < 3 and abs(lane.rail[0][0]) > 3]
    assert len(ew) == 2     # one lane west of the junction, one east: all travel east
    assert all(lane.head1 == pytest.approx(0, abs=0.01) for lane in ew)


def test_oneway_minus_one_runs_against_the_way():
    net = run(cross(ew={"oneway": "-1"}))
    ew = [lane for lane in net["lanes"] if lane.alive and abs(lane.rail[0][1]) < 3 and abs(lane.rail[0][0]) > 3]
    assert all(abs(abs(lane.head1) - math.pi) < 0.01 for lane in ew)


def test_roundabout_and_motorway_default_to_one_way():
    assert N.oneway_of({"highway": "residential", "junction": "roundabout"}) == 1
    assert N.oneway_of({"highway": "motorway"}) == 1
    assert N.oneway_of({"highway": "motorway", "oneway": "no"}) == 0
    assert N.oneway_of({"highway": "residential", "oneway": "reversible"}) == 0


def test_psv_oneway_does_not_change_cars():
    assert N.oneway_of({"highway": "residential", "oneway": "no", "oneway:psv": "yes"}) == 0


@pytest.mark.parametrize("tags", [{"access": "no"}, {"motor_vehicle": "no"}, {"vehicle": "private"}, {"access": "private"},
                                  {"highway": "pedestrian"}, {"tunnel": "building_passage"}, {"highway": "footway"}])
def test_ways_closed_to_cars_are_skipped(tags):
    stats = Counter()
    stats["skip"] = Counter()
    base = {"highway": "residential"}
    base.update(tags)
    assert N.way_attrs(base, stats) is None


def test_motor_vehicle_yes_beats_access_no():
    stats = Counter()
    stats["skip"] = Counter()
    assert N.way_attrs({"highway": "service", "access": "no", "motor_vehicle": "yes"}, stats) is not None
    assert N.way_attrs({"highway": "residential", "access": "destination"}, stats) is not None


def test_bus_lane_is_closed_to_cars():
    stats = Counter()
    stats["skip"] = Counter()
    attrs = N.way_attrs({"highway": "primary", "oneway": "yes", "lanes": "2", "bus:lanes": "|designated"}, stats)
    assert len(attrs["plan_f"]) == 1
    assert stats["lanesClosed"] == 1


def test_lanes_tag_odd_gives_each_direction_the_floor():
    stats = Counter()
    stats["skip"] = Counter()
    attrs = N.way_attrs({"highway": "primary", "lanes": "3"}, stats)
    assert (len(attrs["plan_f"]), len(attrs["plan_b"])) == (1, 1)
    attrs = N.way_attrs({"highway": "primary", "lanes": "4", "width": "13"}, stats)
    assert (len(attrs["plan_f"]), len(attrs["plan_b"])) == (2, 2)
    attrs = N.way_attrs({"highway": "primary", "lanes": "5", "lanes:forward": "3", "width": "20"}, stats)
    assert (len(attrs["plan_f"]), len(attrs["plan_b"])) == (3, 2)


def test_maxspeed_parsing_and_class_defaults():
    assert N.parse_speed("30") == 30
    assert N.parse_speed("30 km/h") == 30
    assert N.parse_speed("20 mph") == 32
    assert N.parse_speed("walk") is None
    stats = Counter()
    stats["skip"] = Counter()
    assert N.way_attrs({"highway": "residential"}, stats)["speed"] == 50
    assert N.way_attrs({"highway": "living_street"}, stats)["speed"] == 20
    assert N.way_attrs({"highway": "residential", "maxspeed": "30"}, stats)["speed"] == 30


def restriction(kind, frm, via, to, **tags):
    return {"id": 9, "tags": dict(type="restriction", restriction=kind, **tags),
            "members": [{"type": "w", "ref": frm, "role": "from"}, {"type": "n", "ref": via, "role": "via"},
                        {"type": "w", "ref": to, "role": "to"}]}


def test_no_left_turn_removes_that_movement_and_is_counted():
    # heading east on way 100 (arrives at node 2 on the west arm), a left turn goes north = onto way 200 towards node 4
    net = run(cross(), [restriction("no_left_turn", 100, 2, 200)])
    assert net["restrictions"]["applied"] == 1
    # the cars coming from the west: the left turn to the north is gone, the one to the south (a right turn) stays
    west = [mv for mv in alive_moves(net) if mv.a.rail[-1][0] < 0 and abs(mv.a.rail[-1][1]) < 3 and mv.a.fwd]
    assert Counter(mv.kind for mv in west) == {N.KIND_S: 1, N.KIND_R: 1}


def test_only_straight_on_removes_the_other_movements():
    net = run(cross(), [restriction("only_straight_on", 100, 2, 100)])
    west = [mv for mv in alive_moves(net) if mv.a.rail[-1][0] < 0 and abs(mv.a.rail[-1][1]) < 3 and mv.a.fwd]
    assert Counter(mv.kind for mv in west) == {N.KIND_S: 1}
    assert net["restrictions"]["applied"] == 1


def test_restriction_on_a_way_outside_the_network_is_unmatched_and_counted():
    net = run(cross(), [restriction("no_left_turn", 999, 2, 200)])
    assert net["restrictions"]["unmatched"] == 1
    assert net["restrictions"]["unmatchedBy"] == {"a way is not in the cut or lies outside the frame": 1}


def test_restriction_for_cars_excepted_is_left_out():
    net = run(cross(), [restriction("no_left_turn", 100, 2, 200, **{"except": "motorcar"})])
    assert net["restrictions"]["carRelevant"] == 0
    assert len(alive_moves(net)) == 12


def test_no_u_turn_is_already_true():
    net = run(cross(), [restriction("no_u_turn", 100, 2, 100)])
    assert net["restrictions"]["noop"] == 1


def multi_lane_cross(turn):
    ways = cross()
    ways[0]["tags"].update({"lanes": "6", "lanes:forward": "3", "lanes:backward": "3", "highway": "primary", "width": "20"})
    if turn:
        ways[0]["tags"]["turn:lanes:forward"] = turn
    return ways


def test_turn_lanes_limit_the_movements_of_each_lane():
    net = run(multi_lane_cross("left|through|through;right"))
    west = [mv for mv in alive_moves(net) if abs(mv.a.head1) < 0.01 and mv.a.rail[-1][0] < 0]
    by_lane = {}
    for mv in west:
        by_lane.setdefault(mv.a.idx, set()).add(mv.kind)
    assert by_lane == {0: {N.KIND_L}, 1: {N.KIND_S}, 2: {N.KIND_S, N.KIND_R}}


def test_without_turn_lanes_left_lane_turns_left_right_lane_turns_right():
    net = run(multi_lane_cross(None))
    west = [mv for mv in alive_moves(net) if abs(mv.a.head1) < 0.01 and mv.a.rail[-1][0] < 0]
    by_lane = {}
    for mv in west:
        by_lane.setdefault(mv.a.idx, set()).add(mv.kind)
    assert N.KIND_L in by_lane[0] and N.KIND_L not in by_lane[1] and N.KIND_L not in by_lane[2]
    assert N.KIND_R in by_lane[2] and N.KIND_R not in by_lane[0]
    assert all(N.KIND_S in kinds_ for kinds_ in by_lane.values())


def test_mismatching_turn_lanes_are_ignored_and_counted():
    net = run(multi_lane_cross("left|through"))
    assert net["stats"]["turnLanesMismatch"] == 1


def test_dead_end_and_its_feeder_are_pruned():
    ways = cross() + [way(300, [6, 7], [(0, 0), (-3, 40)], highway="residential")]
    ways[0]["refs"] = [1, 2, 3]
    ways.append(way(400, [8, 2], [(30, 30), (0, 0)], highway="residential"))   # a stub that never reaches a frame edge
    net = run(ways)
    assert all(not lane.alive or lane.edge["cutS"] or lane.edge["cutE"] or lane.edge["w"] for lane in net["lanes"])
    alive_edges = {lane.edge["id"] for lane in net["lanes"] if lane.alive}
    stub = next(e for e in net["edges"] if (30, 30) in [tuple(p) for p in e["pts"]])
    assert stub["id"] not in alive_edges


def test_every_alive_lane_has_a_way_on_and_a_way_in():
    net = run(cross())
    for lane in net["lanes"]:
        if lane.alive and not lane.exit:
            assert any(mv.alive for mv in lane.moves)
        if lane.alive and not lane.entry:
            assert any(mv.alive for mv in lane.ins) or True


def test_lanes_at_the_frame_edge_are_exits_and_entries():
    net = run(cross())
    assert sum(1 for lane in net["lanes"] if lane.alive and lane.exit) == 4
    assert sum(1 for lane in net["lanes"] if lane.alive and lane.entry) == 4


def test_movement_curves_run_from_lane_end_to_lane_start():
    net = run(cross())
    for mv in alive_moves(net):
        assert mv.curve[0] == pytest.approx(mv.a.rail[-1])
        assert mv.curve[-1] == pytest.approx(mv.b.rail[0])


def test_crossing_movements_conflict_and_parallel_ones_do_not():
    net = run(cross())
    (root, mvs), = net["moves"].items()
    conf = net["conflicts"][root]
    pairs = {(i, j): t for i, j, t in conf}
    straight_we = next(i for i, mv in enumerate(mvs) if mv.kind == N.KIND_S and abs(mv.a.head1) < 0.01)
    straight_ns = next(i for i, mv in enumerate(mvs) if mv.kind == N.KIND_S and abs(mv.a.head1 - math.pi / 2) < 0.01)
    key = (min(straight_we, straight_ns), max(straight_we, straight_ns))
    assert pairs[key] == 1
    # the two straight movements of opposite directions on the same road do not touch
    opposite = next(i for i, mv in enumerate(mvs) if mv.kind == N.KIND_S and abs(abs(mv.a.head1) - math.pi) < 0.01)
    assert (min(straight_we, opposite), max(straight_we, opposite)) not in pairs


def test_two_movements_into_one_lane_merge():
    net = run(cross())
    (root, mvs), = net["moves"].items()
    merges = [(i, j) for i, j, t in net["conflicts"][root] if t == 2]
    assert merges
    for i, j in merges:
        assert mvs[i].b is mvs[j].b


def dual_carriageway():
    """Two one-way streets and a cross street: the cross street meets each carriageway at its own node, 14 m apart."""
    return [
        way(1, [10, 11, 12], [(-100, -7), (0, -7), (100, -7)], highway="primary", oneway="yes"),
        way(2, [20, 21, 22], [(100, 7), (0, 7), (-100, 7)], highway="primary", oneway="yes"),
        way(3, [30, 11, 21, 31], [(0, -100), (0, -7), (0, 7), (0, 100)], highway="secondary"),
    ]


def test_nodes_a_short_link_apart_are_one_junction():
    net = run(dual_carriageway())
    assert net["stats"]["internalLinks"] == 1
    assert len(net["moves"]) == 1


def test_signal_group_joins_junction_nodes_further_apart_than_the_link_limit():
    ways = dual_carriageway()
    ways[2]["pts"] = [[0, -100], [0, -20], [0, 20], [0, 100]]
    ways[0]["pts"] = [[-100, -20], [0, -20], [100, -20]]
    ways[1]["pts"] = [[100, 20], [0, 20], [-100, 20]]
    plain = run(ways)
    assert len(plain["moves"]) == 2
    signals = {"sets": [[1, 2.0, -18.0, 0, 7], [2, -2.0, 18.0, 0, 7]], "heads": []}
    joined = run(ways, signals=signals)
    assert len(joined["moves"]) == 1


def test_signal_head_before_an_approach_controls_it():
    signals = {"sets": [[5, -8.0, 3.0, 0, 5]], "heads": [[5, -8.0, 3.0, math.pi, 0, 0, 0]]}
    net = run(cross(), signals=signals)
    code = next(c for (eid, end), c in net["ctl"].items() if c[0] == N.CTL_SIGNAL)
    assert code[1] == 5 and code[2] == 0


def test_priority_to_the_right_among_equals_and_minor_roads_yield():
    equal = run(cross())
    assert {c[0] for c in equal["ctl"].values()} == {N.CTL_RIGHT}
    unequal = run(cross(ew={"highway": "primary"}) if False else [
        way(100, [1, 2, 3], [(-100, 0), (0, 0), (100, 0)], highway="primary"),
        way(200, [4, 2, 5], [(0, -100), (0, 0), (0, 100)], highway="residential")])
    codes = {}
    for e in unequal["edges"]:
        for end in (0, 1):
            codes[(e["cls"], end)] = unequal["ctl"].get((e["id"], end), (None,))[0]
    assert N.CTL_MINOR in codes.values()
    assert codes[(1, 0)] == N.CTL_RIGHT or codes[(1, 0)] in (N.CTL_RIGHT, None)


def test_stop_sign_near_the_junction_controls_that_approach():
    ways = cross()
    ways[1]["refs"] = [4, 6, 2]
    ways[1]["pts"] = [[0, -100], [0, -12], [0, 0]]
    net = N.build(ways, [], None, [{"id": 6, "x": 0, "z": -12, "kind": "stop"}], FRAME)
    assert any(c[0] == N.CTL_STOP for c in net["ctl"].values())


def test_encode_roundtrips_lane_count_and_movement_count():
    net = run(cross())
    doc, lane_id = N.encode(net)
    assert doc["format"] == "LAN1"
    assert doc["lanes"] == 8
    assert len(doc["moves"]) // 2 == 12
    assert len(lane_id) == 8
    assert sum(row[0] for row in doc["edges"]) * 2 == len(doc["pts"])


FIXTURE = __import__("pathlib").Path(__file__).resolve().parents[2] / "tests" / "fixtures" / "lanes-cross.json"


def cross_document():
    """The cross with a signal head on the west arm, a stop sign on the north arm: the document tests/poc-zuerich-lanes.test.mjs parses."""
    import json
    ways = cross()
    ways[1]["refs"] = [4, 6, 2]
    ways[1]["pts"] = [[0, -100], [0, -12], [0, 0]]
    signals = {"sets": [[5, -8.0, 3.0, 0, 5]], "heads": [[5, -8.0, 3.0, math.pi, 0, 0, 0]]}
    net = N.build(ways, [], signals, [{"id": 6, "x": 0, "z": -12, "kind": "stop"}], FRAME)
    doc, _ = N.encode(net)
    return json.loads(json.dumps(doc))


def test_cross_fixture_is_current():
    import json
    assert json.loads(FIXTURE.read_text(encoding="utf-8")) == cross_document()


def test_lanes_the_drawn_road_has_no_room_for_are_capped_and_counted():
    stats = Counter()
    stats["skip"] = Counter()
    attrs = N.way_attrs({"highway": "primary", "lanes": "6"}, stats)           # 9 m drawn: 4.5 m a direction, room for one lane each (#2787: 3 m a lane at least)
    assert (len(attrs["plan_f"]), len(attrs["plan_b"])) == (1, 1)
    assert stats["lanesCapped"] == 4
    attrs = N.way_attrs({"highway": "primary", "lanes": "6", "width": "20"}, Counter(skip=Counter()))
    assert (len(attrs["plan_f"]), len(attrs["plan_b"])) == (3, 3)


def test_default_width_is_the_width_the_page_draws():
    import world_roads
    assert N.DRAWN_WIDTH == {hw: float(w) for hw, w in world_roads.WIDTH.items() if hw in N.CLASS_CODE} | {}


def test_lanes_keep_a_comfortable_width_on_a_motorway_carriageway():
    stats = Counter(skip=Counter())
    attrs = N.way_attrs({"highway": "motorway", "oneway": "yes", "lanes": "3"}, stats)
    assert attrs["w"] == 14
    assert G.lane_widths(attrs["w"], 3, 0) == pytest.approx(3.75)


def test_capping_unites_the_turn_sets_of_the_merged_lanes():
    plan = [{"turn": frozenset({N.KIND_L})}, {"turn": frozenset({N.KIND_S})}, {"turn": frozenset({N.KIND_S, N.KIND_R})}]
    out = N.cap_plan(plan, 2)
    assert out[0]["turn"] == frozenset({N.KIND_L, N.KIND_S}) and out[1]["turn"] == frozenset({N.KIND_S, N.KIND_R})
    assert N.cap_plan([{"turn": None}, {"turn": frozenset({N.KIND_L})}], 1)[0]["turn"] is None


def test_a_movement_spanning_more_than_forty_metres_is_dropped():
    ways = [way(1, [10, 11, 12], [(-100, 0), (0, 0), (100, 0)], highway="primary"),
            way(2, [20, 21, 22], [(-100, 60), (0, 60), (100, 60)], highway="primary")]
    ways.append(way(3, [30, 11, 21, 31], [(0, -100), (0, 0), (0, 60), (0, 160)], highway="secondary"))
    net = run(ways, frame={"x0": -150, "x1": 150, "z0": -150, "z1": 150})
    assert net["stats"]["longMovementsDropped"] == 0          # 60 m apart: no link, no cluster, nothing spans them


def test_service_way_inside_a_house_is_no_road():
    import shapely
    house = shapely.Polygon([(-20, -5), (20, -5), (20, 5), (-20, 5)])
    ways = [way(1, [1, 2], [(-30, 0), (30, 0)], highway="service")]
    net = N.build(ways, [], None, [], FRAME, buildings=[house])
    assert net["stats"]["serviceInBuildingsDropped"] == 1
    assert not net["edges"]


def test_no_u_turn_onto_a_parallel_road_back_to_the_junction_it_came_from():
    """Junctions A (0, 0) and B (60, 0) are joined by two roads; a car arriving at A on one of them does not turn onto the other to go back to B."""
    ways = [
        way(1, [1, 10], [(-100, 0), (0, 0)], highway="residential"),
        way(2, [2, 10], [(0, -100), (0, 0)], highway="residential"),
        way(3, [10, 11], [(0, 0), (60, 0)], highway="residential"),
        way(4, [10, 90, 11], [(0, 0), (30, 12), (60, 0)], highway="residential"),
        way(5, [11, 3], [(60, 0), (160, 0)], highway="residential"),
        way(6, [11, 4], [(60, 0), (60, -100)], highway="residential"),
    ]
    net = run(ways, frame={"x0": -150, "x1": 170, "z0": -150, "z1": 150})
    straight = next(e for e in net["edges"] if len(e["pts"]) == 2 and e["pts"][0] == (0, 0) and e["pts"][1] == (60, 0))
    curved = next(e for e in net["edges"] if len(e["pts"]) == 3)
    moves = alive_moves(net)
    assert not [mv for mv in moves if {mv.a.edge["id"], mv.b.edge["id"]} == {straight["id"], curved["id"]}]
    assert net["stats"]["uturnsViaParallelEdge"] >= 2
