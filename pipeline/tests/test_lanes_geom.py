"""#2783: the plane geometry of the lane network. The golden vectors in tests/fixtures/lanes-geom-golden.json are what the node test
(tests/poc-zuerich-lane-geom.test.mjs) checks the JS twin against; this test keeps the file equal to what lanes_geom.py computes."""
import json
import math
from pathlib import Path

import pytest

import lanes_geom as G

GOLDEN = Path(__file__).resolve().parents[2] / "tests" / "fixtures" / "lanes-geom-golden.json"
CENTRE = [(0.0, 0.0), (30.0, 0.0), (60.0, 15.0), (80.0, 40.0), (80.0, 90.0)]


def vectors():
    rails = []
    for forward in (True, False):
        for offset in (-1.5, 0.0, 1.4, 3.25):
            rail = G.lane_rail(CENTRE, forward, offset, 4.0, 6.5)
            rails.append({"forward": forward, "offset": offset, "trimStart": 4.0, "trimEnd": 6.5, "rail": [[round(x, 6), round(z, 6)] for x, z in rail]})
    curve = G.bezier_points((0.0, 0.0), 0.0, (10.0, 8.0), math.pi / 2)
    return {
        "centre": [list(p) for p in CENTRE],
        "rails": rails,
        "bezier": {"p0": [0, 0], "th0": 0.0, "p3": [10, 8], "th3": math.pi / 2, "points": [[round(x, 6), round(z, 6)] for x, z in curve]},
        "offsets": [{"index": i, "nThis": n, "nOther": o, "w": w, "offset": round(G.lane_offset(i, n, o, w), 6)}
                    for (i, n, o, w) in [(0, 1, 1, 5.5), (0, 2, 2, 9.0), (1, 2, 2, 9.0), (1, 3, 0, 9.0), (0, 1, 0, 4.0), (2, 4, 3, 14.0)]],
        "trim": [[round(x, 6), round(z, 6)] for x, z in G.trim_polyline(list(CENTRE), 10.0, 12.0)],
    }


def test_golden_vectors_are_current():
    assert json.loads(GOLDEN.read_text(encoding="utf-8")) == vectors()


def test_right_hand_offset_of_a_line_heading_east_lies_south():
    rail = G.offset_polyline([(0, 0), (10, 0)], 2.0)
    assert rail == [(0, 2.0), (10, 2.0)]


def test_trim_cuts_both_ends_by_arc_length():
    out = G.trim_polyline([(0, 0), (10, 0), (10, 10)], 3, 4)
    assert out[0] == pytest.approx((3, 0)) and out[-1] == pytest.approx((10, 6))


def test_trim_longer_than_the_line_keeps_the_middle():
    out = G.trim_polyline([(0, 0), (4, 0)], 5, 5)
    assert G.length_of(out) == pytest.approx(0.2, abs=1e-6)


def test_bezier_leaves_and_arrives_with_the_given_headings():
    pts = G.bezier_points((0, 0), 0.0, (10, 10), math.pi / 2)
    assert pts[0] == (0, 0) and pts[-1] == pytest.approx((10, 10))
    assert math.atan2(pts[1][1] - pts[0][1], pts[1][0] - pts[0][0]) == pytest.approx(0, abs=0.2)
    assert math.atan2(pts[-1][1] - pts[-2][1], pts[-1][0] - pts[-2][0]) == pytest.approx(math.pi / 2, abs=0.2)


def test_lane_offsets_two_way_and_one_way():
    assert G.lane_offset(0, 1, 1, 5.5) == pytest.approx(1.375)
    assert G.lane_offset(0, 2, 0, 9.0) == pytest.approx(-1.875)
    assert G.lane_offset(1, 2, 0, 9.0) == pytest.approx(1.875)
