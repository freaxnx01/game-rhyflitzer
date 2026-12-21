import shapely

import world_rail as RL
from osm_read import Way

CLIP = shapely.box(-1000, -1000, 1000, 1000)


def way(i, tags, pts):
    return Way(i, tags, shapely.LineString(pts))


def test_track_stays_rail_and_bridge_moves_to_rail_bridges():
    rail, bridges = RL.build([way(1, {"railway": "rail"}, [(0, 0), (100.04, 0)]),
                              way(2, {"railway": "rail", "bridge": "yes", "layer": "1"}, [(100.04, 0), (130, 0)])], CLIP)
    assert rail == [[[0.0, 0.0], [100.0, 0.0]]]
    assert bridges == [{"pts": [[100.0, 0.0], [130.0, 0.0]], "layer": 1}]


def test_missing_layer_on_a_bridge_is_1_and_explicit_layer_is_kept():
    _, bridges = RL.build([way(1, {"railway": "rail", "bridge": "viaduct"}, [(0, 0), (10, 0)]),
                           way(2, {"railway": "rail", "bridge": "yes", "layer": "2"}, [(0, 50), (10, 50)])], CLIP)
    assert sorted(b["layer"] for b in bridges) == [1, 2]


def test_bridge_pieces_sharing_an_endpoint_merge_per_layer():
    _, bridges = RL.build([way(1, {"railway": "rail", "bridge": "yes"}, [(0, 0), (16, 0)]),
                           way(2, {"railway": "rail", "bridge": "yes"}, [(16, 0), (34, 2)]),
                           way(3, {"railway": "rail", "bridge": "yes"}, [(0, 7), (34, 9)])], CLIP)
    assert len(bridges) == 2
    assert [[0.0, 0.0], [16.0, 0.0], [34.0, 2.0]] in [b["pts"] for b in bridges]


def test_non_rail_and_outside_ways_are_ignored():
    rail, bridges = RL.build([way(1, {"railway": "disused"}, [(0, 0), (10, 0)]),
                              way(2, {"highway": "primary"}, [(0, 0), (10, 0)]),
                              way(3, {"railway": "rail", "bridge": "yes"}, [(5000, 0), (5010, 0)])], CLIP)
    assert rail == [] and bridges == []


def test_bridge_no_is_a_track():
    rail, bridges = RL.build([way(1, {"railway": "rail", "bridge": "no"}, [(0, 0), (10, 0)])], CLIP)
    assert len(rail) == 1 and bridges == []


def test_construction_with_usage_main_or_branch_is_a_track():
    rail, _ = RL.build([way(1, {"railway": "construction", "usage": "main"}, [(0, 0), (10, 0)]),
                        way(2, {"railway": "construction", "usage": "branch"}, [(0, 20), (10, 20)])], CLIP)
    assert rail == [[[0.0, 0.0], [10.0, 0.0]], [[0.0, 20.0], [10.0, 20.0]]]


def test_construction_rail_tag_is_a_track():
    rail, _ = RL.build([way(1, {"railway": "construction", "construction": "rail"}, [(0, 0), (10, 0)])], CLIP)
    assert len(rail) == 1


def test_construction_without_a_hint_and_proposed_stay_out():
    rail, bridges = RL.build([way(1, {"railway": "construction"}, [(0, 0), (10, 0)]),
                              way(2, {"railway": "construction", "usage": "industrial"}, [(0, 5), (10, 5)]),
                              way(3, {"railway": "proposed", "usage": "main"}, [(0, 9), (10, 9)])], CLIP)
    assert rail == [] and bridges == []


def test_construction_bridge_goes_to_rail_bridges():
    rail, bridges = RL.build([way(1, {"railway": "construction", "usage": "main", "bridge": "yes"}, [(0, 0), (30, 0)])], CLIP)
    assert rail == [] and bridges == [{"pts": [[0.0, 0.0], [30.0, 0.0]], "layer": 1}]
