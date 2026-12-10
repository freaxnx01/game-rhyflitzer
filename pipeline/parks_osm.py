#!/usr/bin/env python3
"""#1555: OSM parks and squares with their trees, as a sidecar for the Zürich PoC (tests/fixtures/poc-zuerich/parks.json).

    python parks_osm.py --pbf CUT.osm.pbf --world ../tests/fixtures/poc-zuerich/world.json \
        --out ../tests/fixtures/poc-zuerich/parks.json

A park is leisure=park, a public leisure=garden, or place=square; its ground is grass, gravel or paved (the
`surface` tag, else grass for parks and paved for squares). Trees: the park's mapped natural=tree nodes where it has
any, else a sparse deterministic scatter on a jittered grid, off paths, roads and buildings. Paved squares get only
their mapped trees. The game's worlds are not touched: this reads the same cut the world was built from and writes a
separate file. Licence: data (c) OpenStreetMap contributors, ODbL.
"""
from __future__ import annotations

import argparse
import json
import random
import sys
from collections import Counter
from pathlib import Path

import shapely
import shapely.wkb

SPACING = 14.0        # m between scattered trees (one per grid cell at most)
JITTER = 0.35         # share of SPACING a scattered tree moves off its grid point
PATH_GAP = 2.5        # m from a path centreline
ROAD_GAP = 2.0        # m from a road's edge
BUILDING_GAP = 3.0    # m from a building wall
MIN_AREA = 150.0      # m2: smaller parks are pocket greens, not drawn
GRAVEL = {"gravel", "fine_gravel", "compacted", "pebblestone", "dirt", "ground", "unpaved"}
GRASS = {"grass", "grass_paver"}
# The Lindenhof (OSM way 10594810) is a gravel terrace under lime trees; OSM tags it unhewn_cobblestone, which would
# draw it as grey pavement. The maintainer wants it to read as the tree-covered square it is (#1555).
LINDENHOF = 10594810
GROUND_BY_ID = {LINDENHOF: "gravel"}
PATHS = {"footway", "path", "pedestrian", "steps", "cycleway", "track", "bridleway", "service", "living_street"}


def classify(tags) -> tuple[str, str] | None:
    """(kind, ground) for a park or square area, else None."""
    if "building" in tags:
        return None
    leisure, surface = tags.get("leisure"), tags.get("surface", "")
    if leisure == "park" or (leisure == "garden" and tags.get("access") not in ("private", "no")):
        ground = "gravel" if surface in GRAVEL else "grass"
        return leisure, ground
    if tags.get("place") == "square":
        ground = "gravel" if surface in GRAVEL else "grass" if surface in GRASS else "paved"
        return "square", ground
    return None


def _ring(coords) -> list:
    return [[round(x, 1), round(z, 1)] for x, z in list(coords)[:-1]]


def _polygons(geom):
    return [g for g in getattr(geom, "geoms", [geom]) if isinstance(g, shapely.Polygon) and not g.is_empty]


def _keep_out(paths, buildings, roads) -> shapely.Geometry:
    parts = [p.buffer(PATH_GAP) for p in paths]
    parts += [shapely.Polygon(b["ring"]).buffer(BUILDING_GAP) for b in buildings if len(b["ring"]) >= 3]
    parts += [shapely.LineString(r["pts"]).buffer(r["w"] / 2 + ROAD_GAP) for r in roads if len(r["pts"]) >= 2]
    return shapely.unary_union(parts) if parts else shapely.Polygon()


def scatter(area: shapely.Geometry, seed: int) -> list[tuple[float, float]]:
    """A jittered grid over `area`, SPACING apart, one point per cell at most; the same seed gives the same points."""
    if area.is_empty:
        return []
    rng = random.Random(seed)
    x0, z0, x1, z1 = area.bounds
    out = []
    i0, j0 = int(x0 // SPACING), int(z0 // SPACING)
    for i in range(i0, int(x1 // SPACING) + 1):
        for j in range(j0, int(z1 // SPACING) + 1):
            dx, dz = rng.uniform(-JITTER, JITTER), rng.uniform(-JITTER, JITTER)
            x, z = (i + 0.5 + dx) * SPACING, (j + 0.5 + dz) * SPACING
            if area.contains(shapely.Point(x, z)):
                out.append((round(x, 1), round(z, 1)))
    return out


def build(areas, tree_points, paths, buildings, roads, clip):
    """areas: osm_read.Area-like (id, tags, geom); tree_points: (x, z); paths: LineStrings; buildings and roads as in
    world.json. Returns (parks, trees, stats)."""
    stats, parks, trees = Counter(), [], []
    taken_trees: set = set()
    keep_out = None
    scattered = shapely.Polygon()
    tree_geoms = [shapely.Point(x, z) for x, z in tree_points]
    for a in sorted(areas, key=lambda a: a.id):
        kind_ground = classify(a.tags)
        if kind_ground is None:
            continue
        kind, ground = kind_ground[0], GROUND_BY_ID.get(a.id, kind_ground[1])
        geom = a.geom.intersection(clip) if a.geom.is_valid else a.geom.buffer(0).intersection(clip)
        if geom.area < MIN_AREA:
            stats["too_small" if not geom.is_empty else "outside"] += 1
            continue
        for poly in _polygons(geom):
            rec = {"id": a.id, "kind": kind, "ground": ground, "ring": _ring(poly.exterior.coords)}
            if poly.interiors:
                rec["holes"] = [_ring(r.coords) for r in poly.interiors]
            if a.tags.get("name"):
                rec["name"] = a.tags["name"]
            parks.append(rec)
        stats["parks"] += 1
        mapped = [i for i, pt in enumerate(tree_geoms) if geom.contains(pt)]
        if mapped:
            for i in mapped:
                if i not in taken_trees:
                    taken_trees.add(i)
                    trees.append({"x": round(tree_points[i][0], 1), "z": round(tree_points[i][1], 1), "osm": True})
                    stats["trees_osm"] += 1
            continue
        if ground == "paved":
            continue
        if keep_out is None:
            keep_out = _keep_out(paths, buildings, roads)
        free = geom.difference(keep_out).difference(scattered)
        scattered = scattered.union(geom)
        for x, z in scatter(free, a.id):
            trees.append({"x": x, "z": z, "osm": False})
            stats["trees_scatter"] += 1
    return parks, trees, dict(stats)


def read(pbf: Path, frame):
    """(areas, tree points, path lines) from a cut, in game coordinates."""
    import osmium
    from osm_read import Area, _to_game
    fab = osmium.geom.WKBFactory()
    areas, trees, paths = [], [], []
    fp = (osmium.FileProcessor(str(pbf)).with_locations()
          .with_areas(osmium.filter.KeyFilter("leisure", "place")))
    for o in fp:
        if o.is_node() and o.tags.get("natural") == "tree":
            x, z = frame.to_game(o.location.lon, o.location.lat)
            trees.append((float(x), float(z)))
        elif o.is_way() and o.tags.get("highway") in PATHS:
            try:
                paths.append(_to_game(frame, shapely.wkb.loads(fab.create_linestring(o))))
            except (RuntimeError, osmium.InvalidLocationError):
                continue
        elif o.is_area() and classify(dict(o.tags)):
            try:
                geom = shapely.wkb.loads(fab.create_multipolygon(o))
            except (RuntimeError, osmium.InvalidLocationError):
                continue
            areas.append(Area(o.orig_id(), o.from_way(), dict(o.tags), _to_game(frame, geom)))
    return areas, trees, paths


def main(argv=None) -> int:
    import geo
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--pbf", required=True, help="the cut the world was built from (frame plus 1 km)")
    ap.add_argument("--world", required=True, help="world.json: origin, clip, buildings and roads")
    ap.add_argument("--out", required=True)
    a = ap.parse_args(argv)
    world = json.loads(Path(a.world).read_text(encoding="utf-8"))
    frame = geo.Frame(world["origin"]["lat"], world["origin"]["lon"])
    x0, x1, z0, z1 = world["region"]["treeBox"]
    areas, tree_points, paths = read(Path(a.pbf), frame)
    parks, trees, stats = build(areas, tree_points, paths, world["buildings"], world["roads"], shapely.box(x0, z0, x1, z1))
    doc = {"source": "© OpenStreetMap contributors, ODbL", "parks": parks, "trees": trees}
    Path(a.out).write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"parks {len(parks)} polygons, trees {len(trees)}: {stats}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
