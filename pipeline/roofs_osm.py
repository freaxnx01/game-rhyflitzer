"""#2853: the free-standing roofs of the Zürich PoC frame -> a raw list for tools/open-roofs.mjs (ORF0).

OSM `building=roof` areas -- the Bellevue rotunda, tram and bus shelters, petrol station canopies, platform and bicycle
roofs -- which the world build skips (world_buildings.SKIP). Each becomes its outline (and the holes a kiosk stands
in), a kind from its own tags or from what it stands at (a fuel station, a stop platform, a train platform, bicycle
parking), and a height: the OSM `height` tag, else measured from swissSURFACE3D minus swissALTI3D when both rasters are
given (the median of the samples on the roof; none where most samples see the ground or a tree crown hangs over it).
Roofs underground are left out. Input: a regional cut of the Swiss extract (`osmium extract -b ... -s simple`); output
world x/z of the frame (data/meta.json, data/index.json `frame`).

    python pipeline/roofs_osm.py --pbf build/cut.osm.pbf --meta build/meta.json --index poc/webgpu-zuerich/data/index.json \
        --dsm pipeline/cache/swisssurface3d --dtm pipeline/cache/swissalti3d --out build/open-roofs-osm.json
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from collections import Counter
from pathlib import Path

import numpy as np

from stations_osm import to_world

PLAIN, STOP, FUEL, PLATFORM, BIKE = 0, 1, 2, 3, 4
KIND_NAMES = ("plain", "stop", "fuel", "platform", "bike")

NEAR_FUEL = 15.0        # m: a roof this close to an amenity=fuel node or area is its canopy
NEAR_PLATFORM = 2.0     # m: a roof this close to a platform stands on it
NEAR_BIKE = 1.0         # m: a roof this close to a bicycle parking covers it
ON_ROOF = 1.8           # m over the ground: a surface sample at least this high saw the roof, not the ground
ROOF_SHARE = 0.5        # share of the samples that must have seen the roof
MAX_SPREAD = 2.5        # m between the 10th and 90th percentile of the roof samples: more is a tree crown or a pitch
MIN_SAMPLES = 6
SHRINK = 0.3            # m: stay off the roof edge (0.5 m raster)


def _neg(value) -> bool:
    try:
        return float(value) < 0
    except (TypeError, ValueError):
        return False


def underground(tags) -> bool:
    """A roof in a tunnel or below the ground: nothing of it shows from the street."""
    return (tags.get("tunnel") == "yes" or tags.get("location") == "underground"
            or _neg(tags.get("layer")) or _neg(tags.get("level")))


def roof_kind(tags, near: set) -> int:
    """The kind of a roof from its own tags, else from what it stands at (`near`: 'fuel', 'train', 'stop', 'bike')."""
    if tags.get("amenity") == "fuel" or "fuel" in near:
        return FUEL
    if "train" in near:
        return PLATFORM
    if (tags.get("shelter_type") == "public_transport" or tags.get("public_transport") == "platform"
            or "stop" in near):
        return STOP
    if tags.get("amenity") == "bicycle_parking" or "bicycle_parking" in tags or "bike" in near:
        return BIKE
    return PLAIN


def tagged_height(tags) -> float | None:
    """The OSM `height` in metres, None without a readable one (levels say nothing about an open roof)."""
    match = re.fullmatch(r"\s*(\d+(?:\.\d+)?)\s*m?\s*", tags.get("height") or "")
    return float(match.group(1)) if match else None


def roof_height(vals, ground: float) -> float | None:
    """The roof's height over `ground` from surface samples inside its outline: the median of those on the roof, None
    with too few samples, when most saw the ground (glass, or built after the flight), or when they spread too far."""
    if len(vals) < MIN_SAMPLES:
        return None
    roof = vals[vals - ground >= ON_ROOF]
    if len(roof) < ROOF_SHARE * len(vals):
        return None
    if np.percentile(roof, 90) - np.percentile(roof, 10) > MAX_SPREAD:
        return None
    return round(float(np.median(roof)) - ground, 1)


def _ring(points) -> list:
    ring = [[round(x, 1), round(z, 1)] for x, z in points]
    return ring[:-1] if len(ring) > 1 and ring[0] == ring[-1] else ring


def roof_row(osm_id: str, kind: int, ring, holes, height, source, layer: int) -> dict:
    """One raw roof: `{id, k, ring, holes?, h?, hsrc?, layer?}`, world x/z rounded to 0.1 m, rings open."""
    row = {"id": osm_id, "k": kind, "ring": _ring(ring)}
    if holes:
        row["holes"] = [_ring(hole) for hole in holes]
    if height is not None:
        row["h"] = height
        row["hsrc"] = source
    if layer:
        row["layer"] = layer
    return row


def in_frame(ring, frame: dict) -> bool:
    """Whether the outline's centre (the mean of its points) lies in the frame."""
    x = sum(p[0] for p in ring) / len(ring)
    z = sum(p[1] for p in ring) / len(ring)
    return frame["x0"] <= x <= frame["x1"] and frame["z0"] <= z <= frame["z1"]


def _layer(tags) -> int:
    try:
        return int(float(tags.get("layer", 0)))
    except (TypeError, ValueError):
        return 0


def _context_kind(tags) -> str | None:
    """What a non-roof object says about the roofs beside it: 'fuel', 'train', 'stop', 'bike' or None."""
    if tags.get("amenity") == "fuel":
        return "fuel"
    if tags.get("amenity") == "bicycle_parking":
        return "bike"
    if tags.get("railway") == "platform" and tags.get("train") != "no" and tags.get("tram") != "yes" and tags.get("bus") != "yes":
        return "train"
    if tags.get("railway") == "platform" or tags.get("highway") == "platform" or tags.get("public_transport") == "platform":
        return "stop"
    return None


class _Heights:
    """swissSURFACE3D minus swissALTI3D under an outline; the rasters are opened per km tile as they are asked for."""

    def __init__(self, dsm_dir: Path, dtm_dir: Path):
        self.dirs = {"dsm": dsm_dir, "dtm": dtm_dir}
        self.open = {}

    def _tile(self, which: str, east: float, north: float):
        key = (which, int(east // 1000), int(north // 1000))
        if key not in self.open:
            import rasterio
            found = sorted(self.dirs[which].glob(f"*_{key[1]}-{key[2]}_*.tif"))
            self.open[key] = rasterio.open(found[-1]) if found else None
        return self.open[key]

    def measure(self, polygon) -> float | None:
        """The height of the roof `polygon` (LV95) over the terrain under its centre, None where the rasters do not say."""
        from rasterio.features import geometry_mask
        from rasterio.windows import from_bounds
        centre = polygon.representative_point()
        dsm, dtm = self._tile("dsm", centre.x, centre.y), self._tile("dtm", centre.x, centre.y)
        if dsm is None or dtm is None:
            return None
        inner = polygon.buffer(-SHRINK)
        if inner.is_empty:
            inner = polygon
        window = from_bounds(*inner.bounds, transform=dsm.transform).round_offsets().round_lengths()
        if window.width < 1 or window.height < 1:
            return None
        arr = dsm.read(1, window=window, boundless=True, fill_value=np.nan).astype("float64")
        mask = geometry_mask([inner], out_shape=arr.shape, transform=dsm.window_transform(window), invert=True, all_touched=True)
        ground = float(next(dtm.sample([(centre.x, centre.y)]))[0])
        vals = arr[mask]
        return roof_height(vals[np.isfinite(vals)], ground)

    def close(self):
        for dataset in self.open.values():
            if dataset is not None:
                dataset.close()


def read_roofs(pbf: Path, meta: dict, frame: dict, heights: _Heights | None = None) -> tuple[list, Counter]:
    """The raw roofs of the extract inside `frame`, sorted by id, and what was left out or measured."""
    import osmium
    import shapely
    import shapely.wkb
    from pyproj import Transformer

    transformer = Transformer.from_crs("EPSG:4326", "EPSG:2056", always_xy=True)
    origin = meta["origin"]
    factory = osmium.geom.WKBFactory()

    def world(geometry):
        def convert(lonlat):
            east, north = transformer.transform(lonlat[:, 0], lonlat[:, 1])
            return np.column_stack([east - origin["E"], -(north - origin["N"])])
        return shapely.transform(geometry, convert)

    roofs, context = [], {"fuel": [], "train": [], "stop": [], "bike": []}
    keys = osmium.filter.KeyFilter("building", "amenity", "railway", "highway", "public_transport")
    for obj in osmium.FileProcessor(str(pbf)).with_locations().with_areas(keys).with_filter(keys):
        tags = dict(obj.tags)
        is_roof = tags.get("building") == "roof"
        kind = None if is_roof else _context_kind(tags)
        try:
            if obj.is_area():
                if is_roof:
                    for polygon in world(shapely.wkb.loads(factory.create_multipolygon(obj))).geoms:
                        roofs.append((("w" if obj.from_way() else "r") + str(obj.orig_id()), tags, polygon))
                elif kind:
                    context[kind].append(world(shapely.wkb.loads(factory.create_multipolygon(obj))))
            elif obj.is_node() and kind:
                context[kind].append(shapely.Point(*to_world(obj.lon, obj.lat, origin, transformer)))
            elif obj.is_way() and kind and not obj.is_closed():
                context[kind].append(world(shapely.wkb.loads(factory.create_linestring(obj))))
        except (RuntimeError, osmium.InvalidLocationError):
            continue

    reach = {"fuel": NEAR_FUEL, "train": NEAR_PLATFORM, "stop": NEAR_PLATFORM, "bike": NEAR_BIKE}
    trees = {name: shapely.STRtree(shapes) for name, shapes in context.items()}
    stats, rows, seen = Counter(), [], Counter()
    for osm_id, tags, polygon in roofs:
        ring = list(polygon.exterior.coords)
        if not in_frame(ring, frame):
            stats["outside"] += 1
            continue
        if underground(tags):
            stats["underground"] += 1
            continue
        near = {name for name, tree in trees.items() if len(tree.query(polygon, predicate="dwithin", distance=reach[name]))}
        kind = roof_kind(tags, near)
        height, source = tagged_height(tags), "osm"
        if height is None and heights is not None:
            lv95 = shapely.transform(polygon, lambda xz: np.column_stack([xz[:, 0] + origin["E"], origin["N"] - xz[:, 1]]))
            height, source = heights.measure(lv95), "dsm"
        seen[osm_id] += 1
        unique = osm_id if seen[osm_id] == 1 else f"{osm_id}.{seen[osm_id]}"
        rows.append(roof_row(unique, kind, ring, [list(hole.coords) for hole in polygon.interiors], height,
                             source if height is not None else None, _layer(tags)))
        stats[KIND_NAMES[kind]] += 1
        stats["height-" + (source if height is not None else "none")] += 1
    rows.sort(key=lambda row: row["id"])
    return rows, stats


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--pbf", required=True, type=Path)
    parser.add_argument("--meta", required=True, type=Path)
    parser.add_argument("--index", required=True, type=Path, help="data/index.json: its `frame` bounds the roofs")
    parser.add_argument("--dsm", type=Path, help="directory of swissSURFACE3D raster tiles")
    parser.add_argument("--dtm", type=Path, help="directory of swissALTI3D tiles")
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args(argv)
    meta = json.loads(args.meta.read_text(encoding="utf-8"))
    frame = json.loads(args.index.read_text(encoding="utf-8"))["frame"]
    heights = _Heights(args.dsm, args.dtm) if args.dsm and args.dtm else None
    try:
        rows, stats = read_roofs(args.pbf, meta, frame, heights)
    finally:
        if heights:
            heights.close()
    args.out.write_text(json.dumps({"format": "ORF0", "roofs": rows}, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"{len(rows)} roofs -> {args.out}: {dict(sorted(stats.items()))}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
