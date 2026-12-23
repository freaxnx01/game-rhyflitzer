import importlib.util
import math
import pathlib

SCRIPT = pathlib.Path(__file__).resolve().parent.parent / ".claude/skills/facade-refs/scripts/viewpoints.py"
spec = importlib.util.spec_from_file_location("viewpoints", SCRIPT)
vp = importlib.util.module_from_spec(spec)
spec.loader.exec_module(vp)

LAT0, LON0 = 47.55, 7.95
M_LAT = 110540.0
M_LON = 111320.0 * math.cos(math.radians(LAT0))


def to_ll(x, y):
    return (LAT0 + y / M_LAT, LON0 + x / M_LON)


def square(rotation_deg=0.0, half=10.0):
    """Square whose wall normals are at rotation, rotation+90, ... (compass degrees)."""
    ring = []
    for corner in (-45, 45, 135, 225):
        b = math.radians(corner + rotation_deg)
        r = half * math.sqrt(2)
        ring.append(to_ll(r * math.sin(b), r * math.cos(b)))
    return ring


def angle_diff(a, b):
    return abs((a - b + 180) % 360 - 180)


def test_sides_square_rotated_350():
    result = vp.sides(square(rotation_deg=-10))
    assert set(result) == {"N", "E", "S", "W"}
    assert angle_diff(result["N"]["normal_deg"], 350) < 1
    assert angle_diff(result["E"]["normal_deg"], 80) < 1


def test_sides_ignores_stub_edges():
    # 20 x 10 rectangle whose north wall has a 0.5 m notch in the middle
    pts = [(-10, -5), (-10, 5), (-0.25, 5), (-0.25, 5.5), (0.25, 5.5), (0.25, 5), (10, 5), (10, -5)]
    ring = [to_ll(x, y) for x, y in pts]
    result = vp.sides(ring)
    assert result["N"]["length_m"] > 9
    assert result["W"]["length_m"] > 9


def test_sides_winding_independent():
    ring = square()
    ccw = vp.sides(ring)
    cw = vp.sides(list(reversed(ring)))
    for side in "NESW":
        assert angle_diff(ccw[side]["normal_deg"], cw[side]["normal_deg"]) < 1e-6
    closed = vp.sides(ring + [ring[0]])
    assert set(closed) == set("NESW")


def road(y, x0=-40, x1=40):
    return [to_ll(x, y) for x in range(x0, x1 + 1, 10)]


def test_viewpoint_none_when_no_way_in_front():
    south_wall = vp.sides(square())["S"]
    assert vp.viewpoint(south_wall, [road(y=40)]) is None


def test_viewpoint_none_when_too_far():
    south_wall = vp.sides(square())["S"]
    assert vp.viewpoint(south_wall, [road(y=-80)]) is None


def test_viewpoint_heading_points_at_wall():
    south_wall = vp.sides(square())["S"]
    result = vp.viewpoint(south_wall, [road(y=-25)])
    assert result is not None
    assert angle_diff(result["heading"], 0) < 5
    assert 10 <= result["dist_m"] <= 40
    assert result["pitch"] == 10


def test_streetview_url_wraps_and_clamps():
    url = vp.streetview_url({"lat": 47.5, "lon": 7.9, "heading": -10, "pitch": 10, "fov": 150})
    assert url.startswith("https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=47.500000,7.900000")
    assert "heading=350" in url
    assert "fov=100" in url
    low = vp.streetview_url({"lat": 47.5, "lon": 7.9, "heading": 361, "pitch": 10, "fov": 5})
    assert "heading=1" in low and "fov=30" in low
