"""Facade photos from Mapillary (#1367): geometry, scoring and the cached fetch, no network."""
import json
import math

import numpy as np
import pytest

import facades as F


def level_camera(pos, yaw_deg, focal=0.6, k1=0.0, k2=0.0, w=2048, h=1152):
    """A level camera at game pos looking along compass yaw (0 = north = -z)."""
    R = F.level(F.rodrigues([0.0, 0.0, 0.0]))     # identity has fwd = up; level() needs a real yaw
    yaw = math.radians(yaw_deg)
    z = np.array([math.sin(yaw), math.cos(yaw), 0.0])
    x = np.array([math.cos(yaw), -math.sin(yaw), 0.0])
    R = np.stack([x, np.cross(z, x), z])
    return F.Camera(np.asarray(pos, float), R, focal, k1, k2, w, h)


def test_rodrigues_rotates_a_quarter_turn_about_up():
    R = F.rodrigues([0, 0, math.pi / 2])
    assert np.allclose(R @ [1, 0, 0], [0, 1, 0])


def test_level_keeps_yaw_and_drops_pitch():
    pitched = F.rodrigues([math.radians(5), 0, 0]) @ np.stack(
        [[1, 0, 0], [0, 0, -1], [0, 1, 0]]).astype(float)       # looking north, tilted
    L = F.level(pitched)
    fwd = L.T @ [0, 0, 1]
    assert abs(fwd[2]) < 1e-9
    fwd_p = pitched.T @ [0, 0, 1]
    assert math.atan2(fwd[0], fwd[1]) == pytest.approx(math.atan2(fwd_p[0], fwd_p[1]))
    assert np.allclose(L @ L.T, np.eye(3))


def test_project_point_ahead_lands_in_the_image_centre():
    cam = level_camera([0, 1.4, 0], 0)                # looking north = -z
    px, ok = cam.project([[0, 1.4, -20]])
    assert ok[0]
    assert px[0] == pytest.approx([(2048 - 1) / 2, (1152 - 1) / 2])


def test_project_point_to_the_east_lands_right_and_lower_point_lands_lower():
    cam = level_camera([0, 1.4, 0], 0)
    px, _ = cam.project([[5, 1.4, -20], [0, 0.0, -20]])
    assert px[0, 0] > 1024
    assert px[1, 1] > 576


def test_point_behind_the_camera_is_not_ok():
    cam = level_camera([0, 1.4, 0], 0)
    _, ok = cam.project([[0, 1.4, 20]])
    assert not ok[0]


def test_ring_edges_normals_point_outward_for_either_winding():
    square = [[0, 0], [10, 0], [10, 10], [0, 10]]
    for ring in (square, square[::-1]):
        for a, b, n in F.ring_edges(ring):
            mid = (a + b) / 2
            assert n @ (mid - np.array([5, 5])) > 0


def test_merge_collinear_joins_a_small_jog():
    ring = [[0, 0], [5, 0.2], [10, 0], [10, 10], [0, 10]]
    edges = F.merge_collinear(F.ring_edges(ring))
    assert len(edges) == 4
    assert any(np.allclose(e[0], [0, 0]) and np.allclose(e[1], [10, 0]) for e in edges)


def test_street_facade_is_the_edge_facing_the_street():
    house = {"ring": [[0, 0], [10, 0], [10, 8], [0, 8]]}
    street = [np.array([[-50.0, 15.0], [50.0, 15.0]])]       # street along z = 15, south of the house
    a, b, n = F.street_facade(house, street)
    assert np.allclose(n, [0, 1])
    assert {tuple(a), tuple(b)} == {(0.0, 8.0), (10.0, 8.0)}


def test_street_facade_none_when_the_street_is_far():
    house = {"ring": [[0, 0], [10, 0], [10, 8], [0, 8]]}
    assert F.street_facade(house, [np.array([[-50.0, 500.0], [50.0, 500.0]])]) is None


def test_segments_block_sees_a_wall_in_between():
    wall = np.array([[-1.0, 5.0, 1.0, 5.0]])
    q = np.array([[0.0, 10.0], [5.0, 10.0]])
    assert F.segments_block(np.array([0.0, 0.0]), q, wall).tolist() == [True, False]


def test_score_view_prefers_the_frontal_camera():
    facade = (np.array([0.0, 0.0]), np.array([10.0, 0.0]), np.array([0.0, 1.0]))
    empty = np.zeros((0, 4))
    front = level_camera([5, 1.4, 15], 0)                  # 15 m south, looking north at it
    oblique = level_camera([-12, 1.4, 12], 45)             # off to the side, looking north-east
    sf = F.score_view(front, facade, 0.0, 6.0, empty)
    so = F.score_view(oblique, facade, 0.0, 6.0, empty)
    assert sf["angle"] < 1 and sf["visible"] == 1.0
    assert so is None or sf["score"] > so["score"]


def test_score_view_none_from_behind_the_facade():
    facade = (np.array([0.0, 0.0]), np.array([10.0, 0.0]), np.array([0.0, 1.0]))
    cam = level_camera([5, 1.4, -15], 180)
    assert F.score_view(cam, facade, 0.0, 6.0, np.zeros((0, 4))) is None


def test_rectify_front_on_view_keeps_left_and_right():
    facade = (np.array([0.0, 0.0]), np.array([10.0, 0.0]), np.array([0.0, 1.0]))
    cam = level_camera([5, 3.0, 15], 0)
    img = np.zeros((1152, 2048, 3), np.uint8)
    img[:, 1024:, 0] = 255                                  # right half red
    crop, mask = F.rectify(img, cam, facade, 0.0, 6.0, px_per_m=10)
    assert mask.all()
    # looking north at a south-facing wall: its west end (a, x=0) is on the left
    assert crop[:, :45, 0].mean() < 10 and crop[:, 55:, 0].mean() > 245


def test_green_share_counts_vegetation_only_inside_the_mask():
    crop = np.zeros((10, 10, 3), np.uint8)
    crop[:, :5] = (40, 140, 40)                             # hedge
    crop[:, 5:] = (200, 200, 200)                           # wall
    mask = np.ones((10, 10), bool)
    assert F.green_share(crop, mask) == pytest.approx(0.5)
    mask[:, :5] = False
    assert F.green_share(crop, mask) == 0.0


def test_auto_status_needs_score_visibility_coverage_and_no_hedge():
    good = {"score": 0.7, "visible": 0.95}
    assert F.auto_status(good, 1.0, 0.0) == "accepted"
    assert F.auto_status(good, 1.0, 0.5) == "review"
    assert F.auto_status(good, 0.7, 0.0) == "review"
    assert F.auto_status({"score": 0.3, "visible": 1.0}, 1.0, 0.0) == "review"


def test_tiles_stay_under_the_api_area_limit():
    ts = F.tiles((7.90, 47.50, 8.03, 47.58))
    assert all((e - w) * (n - s) <= F.MAX_TILE_DEG2 for w, s, e, n in ts)
    assert sum((e - w) * (n - s) for w, s, e, n in ts) == pytest.approx(0.13 * 0.08)


def test_fetch_images_caches_and_splits_a_full_answer(tmp_path):
    calls = []

    def get(url, params, headers):
        calls.append(params["bbox"])
        n = F.API_LIMIT if len(calls) == 1 else 1
        return {"data": [{"id": f"{len(calls)}-{i}"} for i in range(n)]}

    bbox = (7.96, 47.55, 7.97, 47.555)
    imgs = F.fetch_images(bbox, tmp_path, "MLY|x", get)
    assert len(calls) == 5 and len(imgs) == 4               # full first answer -> four sub-tiles
    again = F.fetch_images(bbox, tmp_path, "MLY|x", lambda *a: pytest.fail("not cached"))
    assert sorted(i["id"] for i in again) == sorted(i["id"] for i in imgs)


def test_main_refuses_without_token(monkeypatch):
    monkeypatch.delenv("MAPILLARY_TOKEN", raising=False)
    with pytest.raises(SystemExit, match="MAPILLARY_TOKEN"):
        F.main([])
