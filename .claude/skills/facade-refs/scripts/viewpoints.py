#!/usr/bin/env python3
"""Sides, Street View viewpoints and URLs for one OSM building footprint (stdlib only).

CLI: python3 viewpoints.py <osm-way-id | relation/<id>>
"""
import json
import math
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

OVERPASS = "https://overpass-api.de/api/interpreter"
USER_AGENT = "facade-refs-skill/1.0"
SIDE_ORDER = ("N", "E", "S", "W")
PITCH_DEG = 10
FOV_MARGIN = 1.1
SAMPLE_STEP_M = 1.0
MAX_OFF_AXIS_DEG = 60


class Projection:
    """Local equirectangular projection around a reference point (metres, x=east, y=north)."""

    def __init__(self, lat0, lon0):
        self.lat0, self.lon0 = lat0, lon0
        self.m_per_deg_lat = 110540.0
        self.m_per_deg_lon = 111320.0 * math.cos(math.radians(lat0))

    def to_xy(self, point):
        lat, lon = point
        return ((lon - self.lon0) * self.m_per_deg_lon, (lat - self.lat0) * self.m_per_deg_lat)

    def to_latlon(self, xy):
        x, y = xy
        return (self.lat0 + y / self.m_per_deg_lat, self.lon0 + x / self.m_per_deg_lon)


def _centroid(points):
    return (sum(p[0] for p in points) / len(points), sum(p[1] for p in points) / len(points))


def _bearing(dx, dy):
    return math.degrees(math.atan2(dx, dy)) % 360


def _side_of(bearing):
    return SIDE_ORDER[int(((bearing + 45) % 360) // 90)]


def _open_ring(ring):
    return ring[:-1] if len(ring) > 1 and ring[0] == ring[-1] else list(ring)


def _signed_area(xy):
    return sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(xy, xy[1:] + xy[:1])) / 2


def sides(ring):
    """Longest wall per orientation (N/E/S/W by outward normal); ring in lat/lon, any winding."""
    points = _open_ring(ring)
    proj = Projection(*_centroid(points))
    xy = [proj.to_xy(p) for p in points]
    ccw = _signed_area(xy) > 0
    result = {}
    for i, a in enumerate(xy):
        b = xy[(i + 1) % len(xy)]
        dx, dy = b[0] - a[0], b[1] - a[1]
        length = math.hypot(dx, dy)
        if length == 0:
            continue
        normal = _bearing(dy, -dx) if ccw else _bearing(-dy, dx)
        side = _side_of(normal)
        if side not in result or length > result[side]["length_m"]:
            result[side] = {"a": points[i], "b": points[(i + 1) % len(xy)],
                            "normal_deg": normal, "length_m": length}
    return result


def _densify(way_xy):
    for a, b in zip(way_xy, way_xy[1:]):
        steps = max(1, int(math.hypot(b[0] - a[0], b[1] - a[1]) / SAMPLE_STEP_M))
        for k in range(steps):
            t = k / steps
            yield (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)
    if way_xy:
        yield way_xy[-1]


def _fov_deg(length_m, dist_m):
    return 2 * math.degrees(math.atan(length_m / 2 / dist_m)) * FOV_MARGIN


def viewpoint(wall, ways, min_m=10, max_m=40):
    """Nearest way point in front of the wall within range, or None."""
    proj = Projection(*wall["a"])
    a, b = proj.to_xy(wall["a"]), proj.to_xy(wall["b"])
    mid = ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
    n_rad = math.radians(wall["normal_deg"])
    normal = (math.sin(n_rad), math.cos(n_rad))
    best = None
    for way in ways:
        for p in _densify([proj.to_xy(q) for q in way]):
            dx, dy = p[0] - mid[0], p[1] - mid[1]
            dist = math.hypot(dx, dy)
            if not min_m <= dist <= max_m:
                continue
            cos_off = (dx * normal[0] + dy * normal[1]) / dist
            if cos_off < math.cos(math.radians(MAX_OFF_AXIS_DEG)):
                continue
            if best is None or dist < best[0]:
                best = (dist, p)
    if best is None:
        return None
    dist, p = best
    lat, lon = proj.to_latlon(p)
    return {"lat": lat, "lon": lon, "heading": _bearing(mid[0] - p[0], mid[1] - p[1]),
            "pitch": PITCH_DEG, "fov": _fov_deg(wall["length_m"], dist), "dist_m": dist}


def streetview_url(vp):
    heading = round(vp["heading"]) % 360
    fov = round(min(100, max(30, vp["fov"])))
    return ("https://www.google.com/maps/@?api=1&map_action=pano"
            f"&viewpoint={vp['lat']:.6f},{vp['lon']:.6f}"
            f"&heading={heading}&pitch={round(vp['pitch'])}&fov={fov}")


def _overpass(query):
    data = urllib.parse.urlencode({"data": query}).encode()
    last_error = None
    for attempt in range(3):
        request = urllib.request.Request(OVERPASS, data=data, headers={"User-Agent": USER_AGENT})
        try:
            with urllib.request.urlopen(request, timeout=60) as response:
                return json.load(response)["elements"]
        except urllib.error.HTTPError as error:
            last_error = error
            time.sleep(2 * (attempt + 1))
    raise last_error


def _latlon_list(geometry):
    return [(g["lat"], g["lon"]) for g in geometry]


def outer_ring(element):
    """Footprint ring of a way, or the largest outer member of a relation/multipolygon."""
    if element["type"] == "way":
        return _latlon_list(element["geometry"])
    outers = [m for m in element.get("members", []) if m.get("role") == "outer" and m.get("geometry")]
    if not outers:
        raise ValueError("relation has no outer ring with geometry")
    return _latlon_list(max(outers, key=lambda m: len(m["geometry"]))["geometry"])


def fetch_footprint(osm_ref):
    kind, _, ident = osm_ref.rpartition("/")
    kind = kind or "way"
    elements = _overpass(f"[out:json];{kind}({int(ident)});out geom;")
    if not elements:
        raise ValueError(f"OSM {kind} {ident} not found")
    return outer_ring(elements[0])


def fetch_ways(center, radius_m=60):
    query = f'[out:json];way(around:{radius_m},{center[0]},{center[1]})["highway"];out geom;'
    return [_latlon_list(e["geometry"]) for e in _overpass(query) if e.get("geometry")]


def build_report(osm_ref):
    ring = fetch_footprint(osm_ref)
    ways = fetch_ways(_centroid(_open_ring(ring)))
    report = {"osm": osm_ref, "ways_nearby": len(ways), "sides": {}}
    for side, wall in sides(ring).items():
        point = viewpoint(wall, ways)
        report["sides"][side] = {
            "normal_deg": round(wall["normal_deg"], 1),
            "length_m": round(wall["length_m"], 1),
            "viewpoint": point and {k: round(v, 6) if k in ("lat", "lon") else round(v, 1)
                                    for k, v in point.items()},
            "url": point and streetview_url(point),
            "note": None if point else "no viewpoint (no public way 10-40 m in front)",
        }
    return report


def main(argv):
    if len(argv) != 2:
        sys.exit("usage: viewpoints.py <osm-way-id | relation/<id>>")
    print(json.dumps(build_report(argv[1]), indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main(sys.argv)
