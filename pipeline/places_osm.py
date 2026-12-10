"""#1551: named OSM places (Zoo etc.) for the jump directory of the tiled Zürich PoC -> places.json.

Ids are n<node>, w<way>, r<relation>; a way or relation is placed at the centroid of its area. Output is world x/z of the
frame in meta.json (same `to_world` as stations_osm.py). Exits 1 naming every id the cut does not contain.

    python pipeline/places_osm.py --pbf cut.osm.pbf --meta meta.json --ids r9344765 w377214522 n7780852122 --out places.json
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from stations_osm import to_world


def _key(obj) -> str | None:
    if obj.is_node():
        return f"n{obj.id}"
    if obj.is_area():
        return f"w{obj.orig_id()}" if obj.from_way() else f"r{obj.orig_id()}"
    return None


def read_places(pbf: Path, meta: dict, ids: list[str]) -> list[dict]:
    """The requested places in the order of `ids`; ids the cut lacks are left out."""
    import osmium
    import shapely.wkb
    from pyproj import Transformer

    transformer = Transformer.from_crs("EPSG:4326", "EPSG:2056", always_xy=True)
    wanted, fab, found = set(ids), osmium.geom.WKBFactory(), {}
    for obj in osmium.FileProcessor(str(pbf)).with_locations().with_areas():
        key = _key(obj)
        if key not in wanted or key in found:
            continue
        if obj.is_node():
            if not obj.location.valid():
                continue
            lon, lat = obj.location.lon, obj.location.lat
        else:
            lon, lat = shapely.wkb.loads(fab.create_multipolygon(obj), hex=True).centroid.coords[0]
        x, z = to_world(lon, lat, meta["origin"], transformer)
        found[key] = {"osm": key, "name": obj.tags.get("name", ""), "x": round(x, 1), "z": round(z, 1)}
    return [found[i] for i in ids if i in found]


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--pbf", required=True, type=Path)
    parser.add_argument("--meta", required=True, type=Path)
    parser.add_argument("--ids", required=True, nargs="+")
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args(argv)
    places = read_places(args.pbf, json.loads(args.meta.read_text(encoding="utf-8")), args.ids)
    missing = [i for i in args.ids if i not in {p["osm"] for p in places}]
    if missing:
        print(f"not found in {args.pbf}: {' '.join(missing)}", file=sys.stderr)
        return 1
    args.out.write_text(json.dumps({"places": places}, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"{len(places)} places -> {args.out}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
