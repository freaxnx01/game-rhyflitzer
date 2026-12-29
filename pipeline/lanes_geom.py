"""#2783: the plane geometry of the lane network -- offset lines, trims, the Bezier a movement follows.

World x east, z south, heading th = atan2(dz, dx); the right-hand side of a travel direction t is (-t.z, t.x).
Every function here has a twin in `poc/webgpu-zuerich/js/zuerich-lane-geom.js`; `tests/test_lanes_geom.py` writes golden vectors
that the node test reads, so the two stay equal. Pure: no shapely, no osmium.
"""
from __future__ import annotations

import math

MITER_FLOOR = 0.35      # 1 + cos of the turn angle is never taken below this: a sharp bend does not shoot the offset line away
HANDLE = 0.38           # a movement's Bezier handles are this fraction of the chord: 0.552 R / (R sqrt 2) for a quarter turn
LANE_MIN = 2.2          # m: the narrowest lane the geometry makes (twin in zuerich-lane-geom.js)
LANE_MAX = 3.75         # m: the widest (#2787: motorway lanes are 3.75 m, not the 3.25 m of a town street)
CURVE_STEPS = 16        # samples of a movement curve (also its arc-length table)


def unit(dx: float, dz: float):
    length = math.hypot(dx, dz)
    return (dx / length, dz / length) if length > 1e-9 else (1.0, 0.0)


def length_of(pts) -> float:
    return sum(math.hypot(b[0] - a[0], b[1] - a[1]) for a, b in zip(pts, pts[1:]))


def trim_polyline(pts, start: float, end: float):
    """The part of `pts` from arc length `start` to `length - end`. A line shorter than both trims keeps its middle 0.2 m."""
    total = length_of(pts)
    s0, s1 = start, total - end
    if s1 - s0 < 0.2:
        mid = total / 2
        s0, s1 = max(0.0, mid - 0.1), min(total, mid + 0.1)
    out, run = [], 0.0
    for a, b in zip(pts, pts[1:]):
        seg = math.hypot(b[0] - a[0], b[1] - a[1])
        if seg <= 0:
            continue
        lo, hi = run, run + seg
        run = hi
        if hi <= s0 or lo >= s1:
            continue
        t0 = max(0.0, (s0 - lo) / seg)
        t1 = min(1.0, (s1 - lo) / seg)
        p = (a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0)
        q = (a[0] + (b[0] - a[0]) * t1, a[1] + (b[1] - a[1]) * t1)
        if not out:
            out.append(p)
        elif math.hypot(p[0] - out[-1][0], p[1] - out[-1][1]) > 1e-6:
            out.append(p)
        out.append(q)
    return out if len(out) >= 2 else [pts[0], pts[-1]]


def offset_polyline(pts, d: float):
    """`pts` moved `d` m to the right of the travel direction (negative: to the left); mitred at the vertices."""
    if abs(d) < 1e-9 or len(pts) < 2:
        return [tuple(p) for p in pts]
    normals = []
    for a, b in zip(pts, pts[1:]):
        t = unit(b[0] - a[0], b[1] - a[1])
        normals.append((-t[1], t[0]))
    out = []
    for i, p in enumerate(pts):
        if i == 0:
            n = normals[0]
            out.append((p[0] + n[0] * d, p[1] + n[1] * d))
        elif i == len(pts) - 1:
            n = normals[-1]
            out.append((p[0] + n[0] * d, p[1] + n[1] * d))
        else:
            na, nb = normals[i - 1], normals[i]
            denom = max(1.0 + na[0] * nb[0] + na[1] * nb[1], MITER_FLOOR)
            out.append((p[0] + (na[0] + nb[0]) * d / denom, p[1] + (na[1] + nb[1]) * d / denom))
    return out


def lane_rail(centre, forward: bool, offset: float, trim_start: float, trim_end: float):
    """The rail of one lane: the edge centre line (stored along its first-to-last order) in travel order, cut by the trims at
    the lane's own start and end, then moved `offset` m to the right. `trim_start`/`trim_end` are the edge's, by edge end."""
    line = list(centre) if forward else list(reversed(centre))
    lo, hi = (trim_start, trim_end) if forward else (trim_end, trim_start)
    return offset_polyline(trim_polyline(line, lo, hi), offset)


def lane_widths(w: float, n_this: int, n_other: int) -> float:
    """The width of a lane on a carriageway `w` m wide: two-way roads share it between both sides."""
    n = max(n_this, n_other, 1)
    span = w / 2 if n_other > 0 and n_this > 0 else w
    return max(LANE_MIN, min(LANE_MAX, span / n))


def lane_offset(index: int, n_this: int, n_other: int, w: float) -> float:
    """Signed offset (right positive) of lane `index` (0 = leftmost in travel direction) from the edge centre line."""
    lw = lane_widths(w, n_this, n_other)
    if n_other > 0:
        return (index + 0.5) * lw
    return (index - (n_this - 1) / 2) * lw


def heading_at_end(rail) -> float:
    a, b = rail[-2], rail[-1]
    return math.atan2(b[1] - a[1], b[0] - a[0])


def heading_at_start(rail) -> float:
    a, b = rail[0], rail[1]
    return math.atan2(b[1] - a[1], b[0] - a[0])


def wrap(angle: float) -> float:
    return (angle + math.pi) % (2 * math.pi) - math.pi


def bezier_points(p0, th0: float, p3, th3: float, steps: int = CURVE_STEPS):
    """The cubic Bezier from `p0` leaving with heading `th0` to `p3` arriving with heading `th3`: handles of HANDLE of the chord."""
    chord = math.hypot(p3[0] - p0[0], p3[1] - p0[1])
    k = HANDLE * chord
    p1 = (p0[0] + math.cos(th0) * k, p0[1] + math.sin(th0) * k)
    p2 = (p3[0] - math.cos(th3) * k, p3[1] - math.sin(th3) * k)
    out = []
    for i in range(steps + 1):
        t = i / steps
        u = 1 - t
        out.append((u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
                    u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1]))
    return out
