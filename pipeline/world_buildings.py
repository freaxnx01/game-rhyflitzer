"""Buildings: OSM footprints along the main roads, all big ones and all public ones (#761), height, roof type, palette."""
from __future__ import annotations

import math
import re
from collections import Counter

import shapely
from shapely.strtree import STRtree
from shapely.validation import make_valid

MAIN = {"trunk", "trunk_link", "primary", "primary_link", "secondary", "secondary_link", "tertiary", "tertiary_link"}
NEAR_GENERATED = MAIN | {"residential", "living_street", "unclassified", "service"}
SKIP = {"roof", "carport", "construction", "ruins"}
PUBLIC = {"train_station", "church", "chapel", "public", "civic", "government", "school", "kindergarten", "transportation"}   # #761: kept wherever they stand
FLOORS = {"house": 2, "detached": 2, "semidetached_house": 2, "residential": 2, "yes": 2, "terrace": 2,
          "apartments": 4, "farm": 1.5, "barn": 1.5, "commercial": 3, "retail": 3, "office": 3,
          "school": 3, "garage": 1, "garages": 1, "shed": 1}
FIXED = {"industrial": 9.0, "warehouse": 9.0, "church": 12.0, "chapel": 12.0}
FLOOR_H = 3.0
ROOF_SHARE = 0.8        # an OSM height includes the roof; walls get 80 %

# #1316: OSM roof:shape / colour / material tags a generated house is drawn from. The client knows gable, hipped
# and flat; gambrel, half-hipped and saltbox become a gable, pyramidal and mansard a hipped roof, skillion a flat one.
ROOF_KIND = {"gabled": "gable", "half-hipped": "gable", "gambrel": "gable", "saltbox": "gable",
             "hipped": "hipped", "pyramidal": "hipped", "mansard": "hipped", "flat": "flat", "skillion": "flat"}
NAMED = {"white": "#f2f0ea", "grey": "#9a9a96", "gray": "#9a9a96", "black": "#2e2e30", "red": "#9a3a2a",
         "brown": "#7a5a3e", "beige": "#e3d6b8", "yellow": "#e8d48a", "green": "#6f8a5a", "blue": "#5a7898", "orange": "#d08a4a"}
FACADE_MATERIAL = {"wood": "#a0703c", "brick": "#a5523a", "stone": "#bdb5a6", "concrete": "#c4c2bc",
                   "glass": "#9fb4c0", "metal": "#b8bec4"}
ROOF_MATERIAL = {"solar_panels": "#23303f", "metal": "#7d858c", "copper": "#5f9a86", "slate": "#4a4f55",
                 "concrete": "#9aa0a8", "gravel": "#9a958c", "grass": "#6f8a4a", "wood": "#6e5236", "eternit": "#6c6f72"}


def roof_tag(tags):
    return ROOF_KIND.get((tags.get("roof:shape") or "").strip().lower())


def roof_rise(tags):
    rh = _num(tags.get("roof:height"))
    if rh:
        return rh
    lv = _num(tags.get("roof:levels"))
    return lv * FLOOR_H if lv else None


FLATS = {"apartments", "residential", "dormitory"}   # #2563: people live there, so never a hall's cladding
FARM = {"farm", "farmhouse", "barn", "farm_auxiliary", "cowshed", "stable"}


def start_year(tags):
    """#2563: the year OSM's start_date names, when it names one (2007, 2007-05-01, 1973..1974, ~1950, 1960s)."""
    m = re.match(r"\s*~?\s*(\d{4})(?!\d)", tags.get("start_date") or "")
    return int(m.group(1)) if m else None


def kind_keys(tags):
    """#2563: what OSM knows about the building's kind: gy (year), flats, farm -- each key only when OSM says it."""
    out = {}
    year = start_year(tags)
    if year:
        out["gy"] = year
    if tags.get("building") in FLATS:
        out["flats"] = True
    if tags.get("building") in FARM:
        out["farm"] = True
    return out


def _hex(v):
    v = (v or "").strip().lower()
    if re.fullmatch(r"#[0-9a-f]{3}", v):
        return "#" + "".join(c * 2 for c in v[1:])
    return v if re.fullmatch(r"#[0-9a-f]{6}", v) else NAMED.get(v)


def colours(tags):
    out = {"fc": _hex(tags.get("building:colour")) or FACADE_MATERIAL.get(tags.get("building:material", "")),
           "rc": _hex(tags.get("roof:colour")) or ROOF_MATERIAL.get(tags.get("roof:material", ""))}
    return {k: v for k, v in out.items() if v}


def _num(s):
    m = re.match(r"\s*([0-9]+(?:[.,][0-9]+)?)", s or "")
    return float(m.group(1).replace(",", ".")) if m else None


def height(tags, rise=None, kind=None) -> float:
    """Wall height. A tagged roof rise comes off an OSM height only when a pitched roof draws it (#1381)."""
    h = _num(tags.get("height"))
    if h:
        if not rise:
            return round(h * ROOF_SHARE, 2)
        return round(h, 2) if kind == "flat" else round(max(2.5, h - rise), 2)
    lv = _num(tags.get("building:levels"))
    if lv:
        return lv * FLOOR_H
    b = tags.get("building", "yes")
    if b in FIXED:
        return FIXED[b]
    return FLOORS.get(b, 2) * FLOOR_H


def roof(poly):
    r = poly.minimum_rotated_rectangle
    c = list(r.exterior.coords)
    e1 = (c[1][0] - c[0][0], c[1][1] - c[0][1]); e2 = (c[2][0] - c[1][0], c[2][1] - c[1][1])
    l1, l2 = math.hypot(*e1), math.hypot(*e2)
    long_edge, w, d = (e1, l1, l2) if l1 >= l2 else (e2, l2, l1)
    angle = math.atan2(long_edge[1], long_edge[0])
    cx, cz = r.centroid.x, r.centroid.y
    rect = [round(cx, 2), round(cz, 2), round(w, 2), round(d, 2), round(angle, 4)]
    fill = poly.area / r.area if r.area else 0
    return ("gable" if poly.area < 250 and fill > 0.85 else "flat"), rect


def _clean(geom):
    g = geom if geom.is_valid else make_valid(geom)
    if g.geom_type == "MultiPolygon":
        g = max(g.geoms, key=lambda p: p.area)
    if g.geom_type != "Polygon":
        return None
    g = shapely.Polygon(g.exterior)                  # holes dropped (spec)
    return g if g.is_valid and g.area > 0 and len(set(g.exterior.coords)) >= 3 else None


def _natural(s):
    m = re.match(r"(\d+)(.*)", s)
    return (int(m.group(1)), m.group(2)) if m else (math.inf, s)


def join_numbers(nums):
    """OSM house numbers -> one label: distinct, natural order; several -> 'first–last' (#12). A ';' list counts as several."""
    u = sorted({p.strip() for n in nums for p in (n or "").split(";") if p.strip()}, key=_natural)
    if not u:
        return None
    return u[0] if len(u) == 1 else f"{u[0]}–{u[-1]}"


ON_OUTLINE = 0.2                                     # m: a node this close to a footprint counts as on it


def nodes_per_polygon(polys, addr_nodes):
    """Address nodes per footprint: inside or on the outline (≤ 0.2 m); a node touching several footprints goes to the nearest centroid."""
    out = [[] for _ in polys]
    if not polys or not addr_nodes:
        return out
    pts = [shapely.Point(n.x, n.z) for n in addr_nodes]
    hits = {}
    for ni, pi in zip(*STRtree(polys).query(pts, predicate="dwithin", distance=ON_OUTLINE)):
        hits.setdefault(int(ni), []).append(int(pi))
    for ni, cand in hits.items():
        best = min(cand, key=lambda i: polys[i].centroid.distance(pts[ni]))
        out[best].append(addr_nodes[ni])
    return out


def _assign_numbers(recs, own, per_poly, stats):
    for rec, mine, nodes in zip(recs, own, per_poly):
        addr, src = (mine, "addr_own") if mine else (join_numbers([n.number for n in nodes]), "addr_node")
        if addr:
            rec["addr"] = addr
            stats[src] += 1


def _pick_street(streets):
    """The most common node street; ties go to the alphabetically first."""
    c = Counter(s for s in streets if s)
    return min(c, key=lambda s: (-c[s], s)) if c else None


def _assign_streets(recs, own, per_poly, stats):
    for rec, mine, nodes in zip(recs, own, per_poly):
        if "addr" not in rec:
            continue                                   # only numbered buildings carry a street (#557)
        street = mine or _pick_street(n.street for n in nodes)
        if street:
            rec["st"] = street
            stats["street_own" if mine else "street_node"] += 1


def build(areas, roads, clip, house_dist=30.0, big_area=1000.0, exclude_ids=frozenset(), industrial=(), keep_all=(), addr_nodes=(), keep_ids=frozenset(), near_classes=MAIN):
    main = [shapely.LineString(r["pts"]) for r in roads if r["cls"] in near_classes and len(r["pts"]) >= 2]
    tree = STRtree(main) if main else None
    sites = shapely.unary_union(list(industrial)) if industrial else None
    quarters = shapely.unary_union(list(keep_all)) if keep_all else None   # areas where every house is kept, near a main road or not
    out, polys, own, own_street, stats = [], [], [], [], Counter()
    for a in areas:
        t = a.tags
        if "building" not in t or t["building"] == "no":
            continue
        if t["building"] in SKIP:
            stats["skipped_type"] += 1
            continue
        if a.id in exclude_ids:
            stats["excluded_landmark"] += 1
            continue
        p = _clean(a.geom)
        if p is None:
            stats["degenerate"] += 1
            continue
        if p.area < 20:
            stats["too_small"] += 1
            continue
        if not clip.contains(p.centroid):
            continue
        keep_every = house_dist is None   # #1555: no street rule (the Zürich PoC keeps every building)
        near = keep_every or (tree is not None and len(tree.query(p, predicate="dwithin", distance=house_dist)) > 0)
        in_quarter = not near and quarters is not None and quarters.contains(p.centroid)
        listed = not near and not in_quarter and a.id in keep_ids     # named landmark kept by id (#46)
        public = not near and not in_quarter and not listed and t["building"] in PUBLIC   # #761: stations, churches, schools …
        if not near and not in_quarter and not listed and not public and (big_area <= 0 or p.area < big_area):
            continue
        kind, rect = roof(p)
        tagged = roof_tag(t)
        if tagged == "flat" or (tagged and p.area / (rect[2] * rect[3]) > 0.85):
            kind = tagged
        pal = "industrial" if sites is not None and sites.contains(p.centroid) else "village"
        ring = [[round(x, 1), round(z, 1)] for x, z in p.exterior.coords[:-1]]
        rise = roof_rise(t)
        rec = {"id": a.id, "h": height(t, rise, kind), "roof": kind, "palette": pal, "rect": rect, "ring": ring,
               **colours(t), **kind_keys(t)}
        if rise and kind != "flat":
            rec["rh"] = round(rise, 1)
        out.append(rec); polys.append(p); own.append(join_numbers([t.get("addr:housenumber", "")]))
        own_street.append(t.get("addr:street", "").strip())
        stats["kept_all" if keep_every else "kept_near" if near else "kept_area" if in_quarter else "kept_landmark" if listed else "kept_public" if public else "kept_big"] += 1
    per_poly = nodes_per_polygon(polys, addr_nodes)
    _assign_numbers(out, own, per_poly, stats)
    _assign_streets(out, own_street, per_poly, stats)
    return out, dict(stats)
