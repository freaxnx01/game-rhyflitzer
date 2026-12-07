"""Rectified facade photos from Mapillary street-level images (#1367).

For each building along one street of one Gemeinde, find the Mapillary image that sees its street facade best and
cut a rectified (front-on) facade image from it. Run from a maintainer session with MAPILLARY_TOKEN set; never in CI.

Steps (`run`): fetch image metadata per bbox tile (cached) -> pick each building's street facade (the footprint edge
facing the nearest street axis) -> score every image against every facade (share of facade sample points inside the
image and not hidden behind another footprint, view angle to the facade normal, distance, pixels per metre) -> keep the
best per facade -> download it (cached) -> rectify by projecting a grid on the facade plane through the image's
camera model (OpenSfM perspective with radial distortion k1, k2; a homography would ignore the distortion) -> write
an HTML review sheet and a JSON of results. Decisions (accept / reject / another image id) live in a committed JSON
next to this file and win over the automatic choice on a re-run.

Camera pose: Mapillary's altitude is not reliable, so the camera sits CAM_HEIGHT over the terrain under it; its
computed_rotation tilts about +3 deg up on the Sisseln sequences (2019 dashcams), which put every facade outline too
low. The camera is levelled to the yaw of computed_rotation instead (checked by eye on the 2026-12-04 test run).
Positions are a few metres off, so before cutting, the pose is searched in a small box (along / across the heading,
yaw) for the best brightness step across the projected wall outline; a fit at the box edge is a runaway onto a
neighbour and is dropped. The crop is the wall from the ground to the eaves; a gable triangle is only reported
(gameGableEnd), because the game's ridge direction is often wrong on near-square houses.
Occlusion: footprints (other buildings) by sight lines, vegetation (hedges, trees) by the share of green hues.
Images: Mapillary, CC BY-SA 4.0 (https://www.mapillary.com/terms); crops are derived works and stay CC BY-SA.
"""
from __future__ import annotations

import argparse
import hashlib
import html
import json
import math
import os
import sys
from dataclasses import dataclass, replace
from pathlib import Path

import numpy as np

API = "https://graph.mapillary.com/images"
FIELDS = ("id,thumb_2048_url,computed_geometry,computed_compass_angle,computed_rotation,camera_parameters,"
          "camera_type,captured_at,is_pano,creator,width,height,sequence")
MAX_TILE_DEG2 = 0.009      # API limit is 0.01 deg2 per bbox
API_LIMIT = 2000           # results per call; a full answer means "split the tile"

CAM_HEIGHT = 1.4           # m over the terrain: a dashcam behind the windscreen
MIN_FACADE = 4.0           # m: shorter footprint edges are not a street facade
STREET_REACH = 40.0        # m: a facade further from the street axis than this is not on the street
CAM_REACH = 45.0           # m: images further from the facade centre are not candidates
GRID_U, GRID_V = 12, 6     # facade sample points for the visibility share
ACCEPT_SCORE = 0.45        # auto-accept at or above (and ACCEPT_VISIBLE, ACCEPT_COVERAGE); else review
ACCEPT_VISIBLE = 0.8       # share of the facade inside the image and not behind another footprint
ACCEPT_COVERAGE = 0.9      # share of the rectified crop that has source pixels
ACCEPT_GREEN = 0.25        # at most this share of vegetation pixels in the crop (hedges, trees in front)
VEG_HUE = (55.0, 200.0)    # deg: yellow-green to blue-green; dark hedges keep their hue when excess green fails
VEG_MIN_SAT = 0.18
VEG_MIN_VAL = 0.06
MIN_SCORE = 0.08           # no candidate at all below this
ACCEPT_ANGLE = 70.0        # deg to the facade normal; more oblique views never rectified well
GABLE_ROOFS = {"gable"}    # roofs with a gable triangle over the end walls (hipped roofs have none)
GABLE_MIN_RISE = 0.6       # m: a lower ridge is a flat roof in the game too
ALIGN_ALONG = np.arange(-4.0, 4.01, 0.5)     # m along the camera's heading (GPS error runs mostly along the road)
ALIGN_LATERAL = np.arange(-1.5, 1.51, 0.5)   # m across it
ALIGN_YAW = np.arange(-2.0, 2.01, 0.5)       # deg
ALIGN_PRIOR = 0.15         # fit penalty at the edge of the search box; keeps the pose near Mapillary's without edges
ALIGN_MIN_GAIN = 1.3       # the aligned fit must beat the unaligned one by this factor to be used
ALIGN_STEP = 8             # px to either side of the outline for the brightness step
OUT_PX_PER_M = 40          # rectified crop resolution
OUT_MAX_PX = 1024


# ---------- geometry ----------

def rodrigues(v):
    """Angle-axis vector -> 3x3 rotation matrix."""
    v = np.asarray(v, float)
    t = float(np.linalg.norm(v))
    if t < 1e-12:
        return np.eye(3)
    k = v / t
    K = np.array([[0, -k[2], k[1]], [k[2], 0, -k[0]], [-k[1], k[0], 0]])
    return np.eye(3) + math.sin(t) * K + (1 - math.cos(t)) * K @ K


@dataclass
class Camera:
    """OpenSfM perspective camera. World frame: game x (east), game y (up), game z (south)."""
    pos: np.ndarray           # (x, y, z) game metres
    R: np.ndarray             # ENU -> camera (x right, y down, z forward)
    focal: float              # normalised by max(width, height)
    k1: float
    k2: float
    width: int
    height: int

    def to_cam(self, pts):
        p = np.atleast_2d(np.asarray(pts, float)) - self.pos
        enu = np.stack([p[:, 0], -p[:, 2], p[:, 1]], axis=1)     # game (x, y, z) -> (east, north, up)
        return enu @ self.R.T

    def project(self, pts):
        """Game points -> (pixels (n, 2), in_front (n,)). Pixels follow the width x height of the camera."""
        c = self.to_cam(pts)
        front = c[:, 2] > 0.1
        z = np.where(front, c[:, 2], 1.0)
        x, y = c[:, 0] / z, c[:, 1] / z
        r2 = x * x + y * y
        d = 1 + self.k1 * r2 + self.k2 * r2 * r2
        size = max(self.width, self.height)
        u = self.focal * d * x * size + (self.width - 1) / 2
        v = self.focal * d * y * size + (self.height - 1) / 2
        # radial distortion folds back past its maximum; those points are not really in the image
        fold = r2 > self.max_r2()
        return np.stack([u, v], axis=1), front & ~fold

    def max_r2(self):
        """r^2 where the distortion polynomial stops growing (beyond it the model folds back)."""
        rs = np.linspace(0, 4, 4001)
        g = rs * (1 + self.k1 * rs ** 2 + self.k2 * rs ** 4)
        i = int(np.argmax(np.diff(g) <= 0)) if np.any(np.diff(g) <= 0) else len(rs) - 1
        return float(rs[i] ** 2)

    def inside(self, px, ok):
        return ok & (px[:, 0] >= 0) & (px[:, 0] <= self.width - 1) & (px[:, 1] >= 0) & (px[:, 1] <= self.height - 1)


def grid_north_offset(frame, lon, lat):
    """Angle (rad) from true north to grid north (LV95 meridian convergence) at a point, clockwise positive."""
    x0, z0 = frame.to_game(lon, lat)
    x1, z1 = frame.to_game(lon, lat + 0.001)
    return math.atan2(x1 - x0, -(z1 - z0))


def camera_from_image(img, frame, ground_y):
    """Camera for one Mapillary image record; None if it lacks what the model needs."""
    if img.get("camera_type") != "perspective" or img.get("is_pano") or not img.get("computed_rotation"):
        return None
    params = img.get("camera_parameters") or []
    if len(params) < 3:
        return None
    lon, lat = img["computed_geometry"]["coordinates"]
    x, z = frame.to_game(lon, lat)
    R = level(rodrigues(img["computed_rotation"]))
    conv = grid_north_offset(frame, lon, lat)
    # rotate grid ENU onto true ENU: a grid vector is the true vector turned by conv about up
    c, s = math.cos(conv), math.sin(conv)
    G = np.array([[c, s, 0], [-s, c, 0], [0, 0, 1]])
    pos = np.array([float(x), ground_y(float(x), float(z)) + CAM_HEIGHT, float(z)])
    w, h = int(img.get("width") or 2048), int(img.get("height") or 1152)
    scale = 2048 / max(w, h)                        # the thumbnail we download is 2048 on its long side
    return Camera(pos, R @ G, float(params[0]), float(params[1]), float(params[2]),
                  round(w * scale), round(h * scale))


def level(R):
    """The rotation of a level camera (no pitch, no roll) with the same yaw as R (ENU -> camera)."""
    fwd = R.T @ np.array([0.0, 0.0, 1.0])
    yaw = math.atan2(fwd[0], fwd[1])
    z = np.array([math.sin(yaw), math.cos(yaw), 0.0])
    x = np.array([math.cos(yaw), -math.sin(yaw), 0.0])
    return np.stack([x, np.cross(z, x), z])


def ring_edges(ring):
    """Closed footprint ring -> list of (p0, p1, outward unit normal) in game x/z."""
    pts = [tuple(p) for p in ring]
    if pts[0] == pts[-1]:
        pts = pts[:-1]
    area = sum(pts[i][0] * pts[(i + 1) % len(pts)][1] - pts[(i + 1) % len(pts)][0] * pts[i][1] for i in range(len(pts)))
    out = []
    for i in range(len(pts)):
        a, b = np.array(pts[i], float), np.array(pts[(i + 1) % len(pts)], float)
        d = b - a
        n = np.array([d[1], -d[0]]) if area > 0 else np.array([-d[1], d[0]])
        ln = float(np.linalg.norm(n))
        if ln > 1e-9:
            out.append((a, b, n / ln))
    return out


def merge_collinear(edges, tol_deg=12.0):
    """Join consecutive edges that turn less than tol_deg (OSM rings carry small jogs along one wall)."""
    if not edges:
        return edges
    out = [list(edges[0])]
    for a, b, n in edges[1:]:
        pa, pb, pn = out[-1]
        if math.degrees(math.acos(float(np.clip(pn @ n, -1, 1)))) < tol_deg and np.allclose(pb, a):
            d = b - pa
            nn = np.array([d[1], -d[0]]) / np.linalg.norm(d)
            out[-1] = [pa, b, nn if nn @ pn > 0 else -nn]
        else:
            out.append([a, b, n])
    return [tuple(e) for e in out]


def point_segment_dist(p, polyline):
    """Distance and nearest point from p to a polyline."""
    best, bq = float("inf"), None
    for a, b in zip(polyline[:-1], polyline[1:]):
        a, b = np.asarray(a, float), np.asarray(b, float)
        d = b - a
        t = float(np.clip((p - a) @ d / max(d @ d, 1e-12), 0, 1))
        q = a + t * d
        dist = float(np.linalg.norm(p - q))
        if dist < best:
            best, bq = dist, q
    return best, bq


def street_facade(building, street_lines):
    """The footprint edge that faces the street: long, close to a street axis, normal pointing at it."""
    best, best_score = None, -1.0
    for a, b, n in merge_collinear(ring_edges(building["ring"])):
        length = float(np.linalg.norm(b - a))
        if length < MIN_FACADE:
            continue
        mid = (a + b) / 2
        dist, q = min((point_segment_dist(mid, line) for line in street_lines), key=lambda t: t[0])
        if dist > STREET_REACH or q is None:
            continue
        to_street = (q - mid) / max(dist, 1e-9)
        facing = float(n @ to_street)
        if facing < 0.5:
            continue
        score = facing * min(length, 20.0) / (1.0 + dist / 10.0)
        if score > best_score:
            best, best_score = (a, b, n), score
    return best


def facade_grid(a, b, y0, h, nu=GRID_U, nv=GRID_V):
    """Sample points on the facade rectangle (cell centres), shape (nv, nu, 3)."""
    us = (np.arange(nu) + 0.5) / nu
    vs = (np.arange(nv) + 0.5) / nv
    U, V = np.meshgrid(us, vs)
    x = a[0] + (b[0] - a[0]) * U
    z = a[1] + (b[1] - a[1]) * U
    y = y0 + h * (1 - V)
    return np.stack([x, y, z], axis=-1)


def segments_block(p, q, segs):
    """For each sight line p -> q[i] (2D), True if it crosses any segment in segs (n, 4) strictly before q."""
    if len(segs) == 0:
        return np.zeros(len(q), bool)
    r = q - p                                            # (m, 2)
    s0, s = segs[:, :2], segs[:, 2:] - segs[:, :2]       # (k, 2)
    denom = r[:, None, 0] * s[None, :, 1] - r[:, None, 1] * s[None, :, 0]
    qp = s0[None, :, :] - p
    with np.errstate(divide="ignore", invalid="ignore"):
        t = (qp[..., 0] * s[None, :, 1] - qp[..., 1] * s[None, :, 0]) / denom
        u = (qp[..., 0] * r[:, None, 1] - qp[..., 1] * r[:, None, 0]) / denom
    hit = (np.abs(denom) > 1e-9) & (t > 0.0) & (t < 0.97) & (u >= 0) & (u <= 1)
    return hit.any(axis=1)


# ---------- scoring ----------

def score_view(cam, facade, y0, h, blockers):
    """Score one camera against one facade; None if it cannot see it at all."""
    a, b, n = facade
    mid = (a + b) / 2
    cam2 = cam.pos[[0, 2]]
    to_cam = cam2 - mid
    dist = float(np.linalg.norm(to_cam))
    if dist > CAM_REACH or dist < 2.0 or float(n @ to_cam) <= 0:
        return None
    angle = math.degrees(math.acos(float(np.clip(n @ to_cam / dist, -1, 1))))
    grid = facade_grid(a, b, y0, h).reshape(-1, 3)
    px, ok = cam.project(grid)
    inside = cam.inside(px, ok)
    if not inside.any():
        return None
    blocked = segments_block(cam2, grid[:, [0, 2]], blockers)
    vis = inside & ~blocked
    visible = float(vis.mean())
    if visible < 0.2:
        return None
    # pixels per metre along the facade at its centre
    width = float(np.linalg.norm(b - a))
    pc, okc = cam.project(np.array([[mid[0] - (b - a)[0] * 0.05, y0 + h / 2, mid[1] - (b - a)[1] * 0.05],
                                    [mid[0] + (b - a)[0] * 0.05, y0 + h / 2, mid[1] + (b - a)[1] * 0.05]]))
    ppm = float(np.linalg.norm(pc[1] - pc[0]) / (0.1 * width)) if okc.all() else 0.0
    frontal = math.cos(math.radians(angle))
    sharp = min(1.0, ppm / 30.0)
    score = visible * (0.35 + 0.65 * frontal) * (0.4 + 0.6 * sharp)
    return {"score": round(score, 3), "visible": round(visible, 2), "blocked": round(float((inside & blocked).mean()), 2),
            "angle": round(angle, 1), "dist": round(dist, 1), "ppm": round(ppm, 1)}


def rank_candidates(cams, facade, y0, h, blockers, top=3):
    out = []
    for img, cam in cams:
        s = score_view(cam, facade, y0, h, blockers)
        if s and s["score"] >= MIN_SCORE:
            out.append({"id": img["id"], **s, "captured_at": img.get("captured_at"),
                        "creator": (img.get("creator") or {}).get("username")})
    out.sort(key=lambda c: (-c["score"], -(c["captured_at"] or 0)))
    return out[:top]


# ---------- rectification ----------

def game_gable_end(building, facade):
    """True if the game draws a gable triangle over this wall: a gable roof whose ridge (along rect[2], as in
    index.html gable()) runs across the wall. Reported only, not cut: on near-square houses the game's ridge is
    often turned by 90 deg against the real one (Hauptstrasse 11, 29), so a cut triangle would show sky."""
    if building.get("roof") not in GABLE_ROOFS or float(building.get("rh") or 0.0) < GABLE_MIN_RISE:
        return False
    a, b, _ = facade
    angle = building["rect"][4]
    ridge = np.array([math.cos(angle), math.sin(angle)])
    along = (b - a) / np.linalg.norm(b - a)
    return abs(float(along @ ridge)) < 0.5


def rectify(image, cam, facade, y0, h, px_per_m=OUT_PX_PER_M, max_px=OUT_MAX_PX):
    """Front-on wall image (H, W, 3) uint8, ground to eaves, sampled from image (h, w, 3) uint8 through the camera.

    Pixels outside the source image are black; the mask (H, W) says which are real."""
    a, b, _ = facade
    width = float(np.linalg.norm(b - a))
    scale = min(px_per_m, max_px / max(width, h))
    W, H = max(8, round(width * scale)), max(8, round(h * scale))
    px, ok = cam.project(facade_grid(a, b, y0, h, W, H).reshape(-1, 3))
    ok = cam.inside(px, ok)
    return bilinear(image, px, ok).reshape(H, W, 3), ok.reshape(H, W)


def green_share(crop, mask):
    """Share of the real crop pixels that are vegetation (excess green), a stand-in occlusion check for hedges
    and trees, which the footprints don't know."""
    if not mask.any():
        return 0.0
    c = crop[mask].astype(np.float64) / 255.0
    mx, mn = c.max(axis=1), c.min(axis=1)
    span = np.where(mx > mn, mx - mn, 1.0)
    r, g, b = c[:, 0], c[:, 1], c[:, 2]
    hue = np.select([mx == r, mx == g], [(g - b) / span % 6, (b - r) / span + 2], (r - g) / span + 4) * 60.0
    sat = np.where(mx > 0, (mx - mn) / np.where(mx > 0, mx, 1.0), 0.0)
    veg = (hue > VEG_HUE[0]) & (hue < VEG_HUE[1]) & (sat > VEG_MIN_SAT) & (mx > VEG_MIN_VAL)
    return float(veg.mean())


def bilinear(image, px, ok):
    hgt, wid = image.shape[:2]
    u = np.clip(px[:, 0], 0, wid - 1.001)
    v = np.clip(px[:, 1], 0, hgt - 1.001)
    i, j = np.floor(u).astype(int), np.floor(v).astype(int)
    fu, fv = (u - i)[:, None], (v - j)[:, None]
    img = image.astype(np.float32)
    top = img[j, i] * (1 - fu) + img[j, i + 1] * fu
    bot = img[j + 1, i] * (1 - fu) + img[j + 1, i + 1] * fu
    out = top * (1 - fv) + bot * fv
    out[~ok] = 0
    return out.astype(np.uint8)


def outline_lines(facade, y0, h, steps=24):
    """The wall outline in 3D as polylines: bottom, right side, eaves, left side."""
    a, b, _ = facade
    t = np.linspace(0, 1, steps)
    at = lambda u, y: (a[0] + (b[0] - a[0]) * u, y, a[1] + (b[1] - a[1]) * u)
    bottom = [at(s, y0) for s in t]
    side_b = [at(1.0, y0 + h * s) for s in t]
    top_edge = [at(s, y0 + h) for s in t[::-1]]
    side_a = [at(0.0, y0 + h * (1 - s)) for s in t]
    return [np.array(x) for x in (bottom, side_b, top_edge, side_a)]


def outline_px(cam, facade, y0, h):
    """The facade's outline in image pixels (a distorted polyline), for the review sheet."""
    px, ok = cam.project(np.concatenate(outline_lines(facade, y0, h)))
    return [(float(p[0]), float(p[1])) for p, k in zip(px, ok) if k]


# ---------- pose refinement ----------

def smoothed_gray(image, k=3):
    """Box-blurred brightness of an RGB image (float32), for edge_fit."""
    g = image.astype(np.float32).mean(axis=2)
    c = np.pad(np.pad(g, k, mode="edge").cumsum(0).cumsum(1), ((1, 0), (1, 0)))
    n = 2 * k + 1
    return (c[n:, n:] - c[:-n, n:] - c[n:, :-n] + c[:-n, :-n]) / (n * n)


def edge_fit(cam, lines, gray):
    """Mean brightness step across the projected outline (sides and eaves), measured ALIGN_STEP px to either side:
    high when the outline separates wall from sky, roof or neighbour. A step over a few pixels, not the local
    gradient, so window frames and shutters inside the wall don't pull the outline onto themselves.

    The bottom line is left out: parked cars, hedges and kerbs make it the least reliable edge."""
    hgt, wid = gray.shape
    total, count, n_all = 0.0, 0, 0
    for line in lines[1:]:
        px, ok = cam.project(line)
        ok = cam.inside(px, ok)
        n_all += len(line)
        if ok.sum() < 2:
            continue
        d = np.gradient(px, axis=0)
        norm = np.linalg.norm(d, axis=1)
        normal = np.stack([-d[:, 1], d[:, 0]], axis=1) / np.where(norm > 0, norm, 1.0)[:, None]
        side = lambda k: gray[np.clip((px[:, 1] + k * normal[:, 1]).round().astype(int), 0, hgt - 1),
                              np.clip((px[:, 0] + k * normal[:, 0]).round().astype(int), 0, wid - 1)]
        step = np.abs(side(ALIGN_STEP) - side(-ALIGN_STEP))
        total += float(step[ok].sum())
        count += int(ok.sum())
    return total / count if count >= 0.5 * n_all else 0.0


def moved(cam, along, lateral, dyaw_deg):
    """The camera shifted along / across its heading (m) and turned by dyaw (deg, clockwise seen from above)."""
    fwd = cam.R.T @ np.array([0.0, 0.0, 1.0])
    heading = np.array([fwd[0], fwd[1]]) / max(float(np.hypot(fwd[0], fwd[1])), 1e-9)
    right = np.array([heading[1], -heading[0]])
    east, north = along * heading + lateral * right
    t = math.radians(dyaw_deg)
    turn = np.array([[math.cos(t), math.sin(t), 0], [-math.sin(t), math.cos(t), 0], [0, 0, 1]])
    return replace(cam, pos=cam.pos + np.array([east, 0.0, -north]), R=cam.R @ turn)


def align(cam, lines, gray):
    """Search a small box of pose offsets for the best outline-to-edge fit; returns (camera, info)."""
    base = edge_fit(cam, lines, gray)
    best, best_val = (0.0, 0.0, 0.0), base
    for along in ALIGN_ALONG:
        for lateral in ALIGN_LATERAL:
            for dyaw in ALIGN_YAW:
                prior = (along / ALIGN_ALONG[-1]) ** 2 + (lateral / ALIGN_LATERAL[-1]) ** 2 + (dyaw / ALIGN_YAW[-1]) ** 2
                val = edge_fit(moved(cam, along, lateral, dyaw), lines, gray) * (1 - ALIGN_PRIOR * prior / 3)
                if val > best_val:
                    best, best_val = (float(along), float(lateral), float(dyaw)), val
    runaway = abs(best[0]) >= ALIGN_ALONG[-1]           # the best fit at the box edge: chasing another house
    used = best_val > 0 and best_val >= ALIGN_MIN_GAIN * base and not runaway
    info = {"along": best[0], "lateral": best[1], "yaw": best[2], "fit0": round(float(base), 1),
            "fit": round(float(best_val), 1), "runaway": bool(runaway),
            "used": bool(used)}
    return (moved(cam, *best) if used else cam), info


# ---------- Mapillary I/O ----------

def tiles(bbox, max_deg2=MAX_TILE_DEG2):
    w, s, e, n = bbox
    if (e - w) * (n - s) <= max_deg2:
        return [bbox]
    mx, my = (w + e) / 2, (s + n) / 2
    return [t for q in ((w, s, mx, my), (mx, s, e, my), (w, my, mx, n), (mx, my, e, n)) for t in tiles(q, max_deg2)]


def fetch_images(bbox, cache, token, get):
    """All image records in bbox; API answers cached per tile. get(url, params, headers) -> parsed JSON."""
    out = {}
    queue = tiles(bbox)
    while queue:
        t = queue.pop()
        key = hashlib.sha1(json.dumps([round(c, 7) for c in t] + [FIELDS]).encode()).hexdigest()[:16]
        path = cache / "api" / f"{key}.json"
        if path.exists():
            data = json.loads(path.read_text())
        else:
            data = get(API, {"bbox": ",".join(f"{c:.7f}" for c in t), "fields": FIELDS, "limit": API_LIMIT},
                       {"Authorization": f"OAuth {token}"}).get("data", [])
            if len(data) >= API_LIMIT:
                data = {"split": True}            # remember the split, not the truncated answer
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(json.dumps(data))
        if isinstance(data, dict):
            w, s, e, n = t
            mx, my = (w + e) / 2, (s + n) / 2
            queue += [(w, s, mx, my), (mx, s, e, my), (w, my, mx, n), (mx, my, e, n)]
            continue
        out.update((d["id"], d) for d in data)
    return list(out.values())


def image_path(cache, img_id):
    return cache / "img" / f"{img_id}.jpg"


def download_image(img, cache, download):
    """The 2048 px thumbnail, cached by image id. download(url) -> bytes."""
    path = image_path(cache, img["id"])
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(download(img["thumb_2048_url"]))
    return path


# ---------- world ----------

def whole_world_polygon(world):
    """A box around every building: the Gemeinde of a frame that lies wholly inside it (#1485, Zürich Altstadt)."""
    from shapely.geometry import box
    xs = [b["rect"][0] for b in world["buildings"]]
    zs = [b["rect"][1] for b in world["buildings"]]
    return box(min(xs) - 1, min(zs) - 1, max(xs) + 1, max(zs) + 1)


def gemeinde_polygon(world, name):
    from shapely.geometry import LineString
    from shapely.ops import polygonize, unary_union
    if not world["boundaries"]:
        print(f"no Gemeinde boundary in the world: the whole frame counts as {name!r}", file=sys.stderr)
        return whole_world_polygon(world)
    lines = [LineString(b["pts"]) for b in world["boundaries"] if name in b["names"]]
    polys = list(polygonize(unary_union(lines)))
    if not polys:
        raise SystemExit(f"no closed boundary for Gemeinde {name!r}")
    return max(polys, key=lambda p: p.area)


def street_buildings(world, street, gemeinde):
    from shapely.geometry import Point
    poly = gemeinde_polygon(world, gemeinde)
    return [b for b in world["buildings"]
            if b.get("st") == street and poly.contains(Point(b["rect"][0], b["rect"][1]))]


def street_axes(world, street, near, reach=200.0):
    """Polylines of the roads named street that pass within reach of any of the given buildings."""
    centres = np.array([b["rect"][:2] for b in near])
    out = []
    for r in world["roads"]:
        if r.get("n") != street:
            continue
        pts = np.asarray(r["pts"], float)
        if np.min(np.linalg.norm(pts[:, None, :] - centres[None, :, :], axis=2)) < reach:
            out.append(pts)
    return out


def blocker_segments(world, centre, reach):
    segs = []
    for b in world["buildings"]:
        if np.hypot(b["rect"][0] - centre[0], b["rect"][1] - centre[1]) > reach:
            continue
        ring = b["ring"]
        for p, q in zip(ring, ring[1:] + ring[:1]):
            segs.append((p[0], p[1], q[0], q[1]))
    return np.array(segs, float).reshape(-1, 4)


def shrink_away(segs, facade, eps=0.3):
    """Drop the facade's own wall from the blockers (sight lines end on it)."""
    a, b, _ = facade
    keep = []
    for s in segs:
        p, q = s[:2], s[2:]
        if point_segment_dist(p, [a, b])[0] < eps and point_segment_dist(q, [a, b])[0] < eps:
            continue
        keep.append(s)
    return np.array(keep, float).reshape(-1, 4)


def bbox_lonlat(frame, buildings, margin):
    xs = [p[0] for b in buildings for p in b["ring"]]
    zs = [p[1] for b in buildings for p in b["ring"]]
    w, s = frame.game_to_lonlat(min(xs) - margin, max(zs) + margin)
    e, n = frame.game_to_lonlat(max(xs) + margin, min(zs) - margin)
    return (float(w), float(s), float(e), float(n))


def facade_id(b):
    return f"{b['id']}"


# ---------- run ----------

def run(world_path, mmh_path, street, gemeinde, cache, out, decisions_path, token):
    import requests
    from PIL import Image
    from geo import Frame
    from mmh import read_mmh, sample

    world = json.loads(Path(world_path).read_text())
    frame = Frame(world["origin"]["lat"], world["origin"]["lon"])
    hdr, heights = read_mmh(mmh_path)
    ground = lambda x, z: sample(hdr, heights, x, z)

    buildings = street_buildings(world, street, gemeinde)
    axes = street_axes(world, street, buildings)
    print(f"{len(buildings)} buildings on {street}, {gemeinde}; {len(axes)} street pieces", file=sys.stderr)

    session = requests.Session()
    def get(url, params, headers):
        r = session.get(url, params=params, headers=headers, timeout=60)
        r.raise_for_status()
        return r.json()
    def download(url):
        r = session.get(url, timeout=60)
        r.raise_for_status()
        return r.content

    images = fetch_images(bbox_lonlat(frame, buildings, CAM_REACH), cache, token, get)
    cams = [(img, c) for img in images if (c := camera_from_image(img, frame, ground))]
    by_id = {img["id"]: (img, c) for img, c in cams}
    print(f"{len(images)} images, {len(cams)} usable", file=sys.stderr)

    decisions = json.loads(Path(decisions_path).read_text()) if Path(decisions_path).exists() else {}
    out.mkdir(parents=True, exist_ok=True)
    results = []
    for b in sorted(buildings, key=lambda b: house_key(b.get("addr"))):
        results.append(process_building(b, world, axes, ground, cams, by_id, decisions, cache, out, download, Image))
    (out / "facades.json").write_text(json.dumps(results, indent=1))
    write_sheet(out, results, street, gemeinde)
    counts = {}
    for r in results:
        counts[r["status"]] = counts.get(r["status"], 0) + 1
    print(f"wrote {out / 'index.html'}: {counts}", file=sys.stderr)


def house_key(addr):
    digits = "".join(ch for ch in (addr or "") if ch.isdigit())
    return (int(digits[:4]) if digits else 10 ** 6, addr or "")


def process_building(b, world, axes, ground, cams, by_id, decisions, cache, out, download, Image):
    fid = facade_id(b)
    rec = {"building": b["id"], "addr": b.get("addr"), "use": b.get("use"), "h": b.get("h")}
    facade = street_facade(b, axes)
    if facade is None:
        return {**rec, "status": "off-street", "candidates": []}
    a, bb, n = facade
    y0 = min(ground(*a), ground(*bb))
    h = float(b.get("h") or 6.0) + (max(ground(*a), ground(*bb)) - y0)
    blockers = shrink_away(blocker_segments(world, (a + bb) / 2, CAM_REACH + 30), facade)
    cands = rank_candidates(cams, facade, y0, h, blockers)
    rec.update({"facade": [a.round(2).tolist(), bb.round(2).tolist()], "width": round(float(np.linalg.norm(bb - a)), 1),
                "wallHeight": round(h, 1), "candidates": cands})
    decision = decisions.get(fid, {})
    pick = decision.get("image") or (cands[0]["id"] if cands else None)
    if decision.get("status") == "rejected":
        return {**rec, "status": "rejected"}
    if not pick or pick not in by_id:
        return {**rec, "status": "no-image"}
    img, cam = by_id[pick]
    src = np.asarray(Image.open(download_image(img, cache, download)).convert("RGB"))
    cam = replace(cam, width=src.shape[1], height=src.shape[0])
    cam, aligned = align(cam, outline_lines(facade, y0, h), smoothed_gray(src))
    crop, real = rectify(src, cam, facade, y0, h)
    Image.fromarray(crop).save(out / f"{fid}.jpg", quality=90)
    draw_source(src, outline_px(cam, facade, y0, h), out / f"{fid}_src.jpg", Image)
    chosen = score_view(cam, facade, y0, h, blockers) or next((c for c in cands if c["id"] == pick), {})
    coverage = round(float(real.mean()), 2)
    green = round(green_share(crop, real), 2)
    status = decision.get("status") or auto_status(chosen, coverage, green)
    return {**rec, "status": status, "image": pick, "chosen": chosen, "coverage": coverage, "green": green,
            "gameGableEnd": game_gable_end(b, facade), "aligned": aligned,
            "creator": (img.get("creator") or {}).get("username"), "captured_at": img.get("captured_at"),
            "decided": bool(decision)}


def auto_status(chosen, coverage, green):
    sure = (chosen.get("score", 0) >= ACCEPT_SCORE and chosen.get("visible", 0) >= ACCEPT_VISIBLE
            and chosen.get("angle", 90) <= ACCEPT_ANGLE and coverage >= ACCEPT_COVERAGE and green <= ACCEPT_GREEN)
    return "accepted" if sure else "review"


def draw_source(src, outline, path, Image):
    from PIL import ImageDraw
    im = Image.fromarray(src)
    d = ImageDraw.Draw(im)
    if len(outline) > 1:
        d.line(outline + outline[:1], fill=(255, 40, 200), width=5)
    im.thumbnail((1024, 1024))
    im.save(path, quality=85)


def align_note(aligned):
    if not aligned:
        return "align -"
    if not aligned["used"]:
        return "align kept (runaway)" if aligned.get("runaway") else f"align kept ({aligned['fit0']})"
    return (f"align {aligned['along']:+.1f}/{aligned['lateral']:+.1f} m {aligned['yaw']:+.1f}&deg; "
            f"({aligned['fit0']}&rarr;{aligned['fit']})")


def write_sheet(out, results, street, gemeinde):
    rows = []
    for r in results:
        c = r.get("chosen") or {}
        imgs = ""
        if r.get("image"):
            imgs = (f'<a href="{r["building"]}_src.jpg"><img class="src" src="{r["building"]}_src.jpg"></a>'
                    f'<a href="{r["building"]}.jpg"><img class="crop" src="{r["building"]}.jpg"></a>')
        alt = ", ".join(f'{x["id"]} ({x["score"]})' for x in r.get("candidates", [])[1:])
        date = ""
        if r.get("captured_at"):
            import datetime
            date = datetime.datetime.fromtimestamp(r["captured_at"] / 1000, datetime.UTC).strftime("%Y-%m-%d")
        rows.append(
            f'<tr class="{r["status"]}"><td><b>{html.escape(street)} {html.escape(str(r.get("addr") or ""))}</b><br>'
            f'OSM {r["building"]}<br>{html.escape(str(r.get("use") or ""))}<br>'
            f'facade {r.get("width", "-")} x {r.get("wallHeight", "-")} m<br><span class="st">{r["status"]}</span></td>'
            f'<td>{imgs}</td><td>score <b>{c.get("score", "-")}</b><br>visible {c.get("visible", "-")}<br>'
            f'blocked {c.get("blocked", "-")}<br>angle {c.get("angle", "-")}&deg;<br>dist {c.get("dist", "-")} m<br>'
            f'{c.get("ppm", "-")} px/m<br>coverage {r.get("coverage", "-")}<br>green {r.get("green", "-")}<br>'
            f'{align_note(r.get("aligned"))}{" game gable end" if r.get("gameGableEnd") else ""}<br>'
            f'img {html.escape(str(r.get("image") or "-"))}<br>{html.escape(str(r.get("creator") or ""))} {date}<br>'
            f'<small>alt: {html.escape(alt) or "-"}</small></td></tr>')
    page = f"""<!DOCTYPE html><html><head><meta charset="utf-8"><title>Facades {html.escape(street)} {html.escape(gemeinde)}</title>
<style>body{{font:13px system-ui;margin:1em;background:#f4f4f4}}table{{border-collapse:collapse}}
td{{border-bottom:1px solid #ccc;padding:6px;vertical-align:top}}img.src{{height:220px}}img.crop{{height:220px;margin-left:8px;background:#222}}
tr.accepted .st{{color:#080;font-weight:bold}}tr.review .st{{color:#b60;font-weight:bold}}tr.rejected .st,tr.no-image .st,tr.off-street .st{{color:#a00;font-weight:bold}}</style></head>
<body><h1>Facades: {html.escape(street)}, {html.escape(gemeinde)}</h1>
<p>Magenta = facade outline projected into the source image (ground to eaves). Right = rectified crop.
Images: Mapillary, CC BY-SA 4.0. Auto-accept at score &ge; {ACCEPT_SCORE}.</p>
<table>{''.join(rows)}</table></body></html>"""
    (out / "index.html").write_text(page)


def main(argv=None):
    here = Path(__file__).resolve().parent
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--world", default=str(here.parent / "data/world_hochrhein.json"))
    ap.add_argument("--mmh", default=str(here.parent / "data/terrain_hochrhein.mmh"))
    ap.add_argument("--street", default="Hauptstrasse")
    ap.add_argument("--gemeinde", default="Sisseln")
    ap.add_argument("--cache", default=str(here / "cache/mapillary"))
    ap.add_argument("--out", default=None, help="output folder (default cache/facades/<gemeinde>-<street>)")
    ap.add_argument("--decisions", default=None, help="committed decisions JSON (default facades_<gemeinde>.json)")
    args = ap.parse_args(argv)
    token = os.environ.get("MAPILLARY_TOKEN")
    if not token:
        raise SystemExit("MAPILLARY_TOKEN is not set (Passbolt resource c97a0094-2a65-404a-b581-1e8cab3f8ced)")
    slug = f"{args.gemeinde}-{args.street}".lower().replace(" ", "-")
    out = Path(args.out) if args.out else here / "cache/facades" / slug
    decisions = Path(args.decisions) if args.decisions else here / f"facades_{args.gemeinde.lower()}.json"
    run(args.world, args.mmh, args.street, args.gemeinde, Path(args.cache), out, decisions, token)


if __name__ == "__main__":
    main()
