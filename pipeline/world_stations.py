"""#1619: the railway stations of a generated world -- platforms, canopies, the station building, the name board.

A station is recognisable from the road: a platform slab from `railway=platform` ways, the `building=roof` canopies
that touch a platform (kept despite world_buildings.SKIP), the station building in the Hochrhein look and a board
with its name. Only stations with a platform or a station building get an entry; nothing here is solid.
"""
from __future__ import annotations

import math
from collections import Counter

import shapely

import stations_osm
import world_buildings

NEAR_STATION = 300.0     # m: a platform without its station's name joins the nearest station node
NEAR_PLATFORM = 2.0      # m: a building=roof this close to a kept platform is its canopy
NEAR_BUILDING = 150.0    # m: a building=train_station this close to the node is the station building
STRIP = 1.5              # m: half width of the strip an open platform way becomes
MIN_AREA = 20.0          # m2: a platform under this is dropped, like a building
WALL = "#e0d8c8"         # the Hochrhein station's colours (game.js stationAt)
ROOF = "#5a4a48"


def _stations(named_nodes, clip) -> dict:
    """The station and halt nodes inside the clip, one per name (the lowest id wins)."""
    best: dict[str, object] = {}
    for n in named_nodes:
        if stations_osm.classify(n.tags) not in ("Bahnhof", "Haltestelle"):
            continue
        if not clip.covers(shapely.Point(n.x, n.z)):
            continue
        known = best.get(n.tags["name"])
        if known is None or n.id < known.id:
            best[n.tags["name"]] = n
    return best


def _neg(s) -> bool:
    try:
        return float(s) < 0
    except (TypeError, ValueError):
        return False


def _underground(tags) -> bool:
    return (tags.get("tunnel") == "yes" or tags.get("location") == "underground"
            or _neg(tags.get("layer")) or _neg(tags.get("level")))


def _nearest(stations, x, z, radius):
    best, bd = None, radius
    for st in stations.values():
        d = math.hypot(st.x - x, st.z - z)
        if d < bd or (d == bd and (best is None or st.id < best.id)):
            best, bd = st, d
    return best


def _ring(poly) -> list:
    """The polygon's outer ring, simplified by 0.3 m, rounded to 0.1 m, not closed."""
    s = poly.simplify(0.3)
    return [[round(x, 1), round(z, 1)] for x, z in s.exterior.coords[:-1]]


def _platforms(ways, stations, clip, stats):
    """The kept platform polygons, per station name: [(name, poly)], largest first per station."""
    kept: dict[str, list] = {}
    for w in ways:
        t = w.tags
        if t.get("railway") != "platform":
            continue
        if _underground(t):
            stats["platform_underground"] += 1
            continue
        poly = world_buildings._clean(shapely.Polygon(w.line.coords) if w.line.is_ring else w.line.buffer(STRIP, cap_style="flat"))
        if poly is None:
            stats["platform_degenerate"] += 1
            continue
        if poly.area < MIN_AREA:
            stats["platform_small"] += 1
            continue
        c = poly.centroid
        if not clip.covers(c):
            stats["platform_outside"] += 1
            continue
        owner = stations.get(t.get("name")) or _nearest(stations, c.x, c.y, NEAR_STATION)
        if owner is None:
            stats["platform_no_station"] += 1
            continue
        kept.setdefault(owner.tags["name"], []).append(poly)
    for polys in kept.values():
        polys.sort(key=lambda p: -p.area)
    return kept


def _roofs(areas, kept, stats):
    """The building=roof areas within NEAR_PLATFORM of a kept platform: [(station name, ring, rect)]."""
    out = []
    for a in areas:
        if a.tags.get("building") != "roof":
            continue
        poly = world_buildings._clean(a.geom)
        if poly is None:
            continue
        for name, polys in kept.items():
            if any(p.distance(poly) <= NEAR_PLATFORM for p in polys):
                out.append((name, _ring(poly), world_buildings.roof(poly)[1]))
                break
    stats["roofs"] = len(out)
    return out


def _building(areas, buildings, station, used, stats):
    """The world building record of the nearest unused building=train_station area, within NEAR_BUILDING."""
    train = {a.id for a in areas if a.tags.get("building") == "train_station"}
    best, bd = None, NEAR_BUILDING
    for rec in buildings:
        if rec["id"] in train and rec["id"] not in used:
            d = math.hypot(rec["rect"][0] - station.x, rec["rect"][1] - station.z)
            if d < bd:
                best, bd = rec, d
    if best is None:
        return None
    used.add(best["id"])
    best.setdefault("fc", WALL)
    best.setdefault("rc", ROOF)
    stats["buildings"] += 1
    return best


def _board(polys, building):
    """Where the name board goes: on the station building's long faces, else free-standing on the largest platform."""
    if building is not None:
        cx, cz, w, d, angle = building["rect"]
        return {"x": round(cx, 1), "z": round(cz, 1), "rot": round(angle, 4), "w": max(3, min(9, w - 1)), "off": round(d / 2, 1)}
    r = world_buildings.roof(polys[0])[1]
    inside = polys[0].covers(shapely.Point(r[0], r[1]))
    p = shapely.Point(r[0], r[1]) if inside else polys[0].representative_point()
    return {"x": round(p.x, 1), "z": round(p.y, 1), "rot": round(r[4], 4), "w": 9.0, "off": 0.0}


def build(named_nodes, ways, areas, buildings, clip) -> tuple[list, dict]:
    """The world file's `stations` entries and their build stats (sorted by name, largest platform first)."""
    stats = Counter()
    stations = _stations(named_nodes, clip)
    kept = _platforms(ways, stations, clip, stats)
    roofs = _roofs(areas, kept, stats)
    out = []
    used = set()
    for name in sorted(stations):
        node = stations[name]
        polys = kept.get(name, [])
        building = _building(areas, buildings, node, used, stats)
        if not polys and building is None:
            stats["bare"] += 1
            continue
        entry = {"n": name, "x": round(node.x, 1), "z": round(node.z, 1),
                 "platforms": [_ring(p) for p in polys],
                 "roofs": [{"ring": ring, "rect": rect} for st, ring, rect in roofs if st == name],
                 "board": _board(polys, building)}
        if building is not None:
            entry["b"] = building["id"]
        out.append(entry)
    return out, dict(stats)
