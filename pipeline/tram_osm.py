"""#2412: the tram rails of the Zürich PoC frame -> data/tram.json (TRM1).

OSM `railway=tram` ways -- not over a bridge, not in a tunnel, not depot `service` track: Zürich's trams are metre
gauge and run set into the pavement, so the game lays the rails onto its street ribbons where they reach them and on
the ground everywhere else. Input: a regional cut of the Swiss extract (`osmium extract -b ... -s simple`, nodes
before ways as osmium orders them); output world x/z of the frame (data/meta.json).

    python pipeline/tram_osm.py --pbf build/cut.osm.pbf --meta build/meta.json --out poc/webgpu-zuerich/data/tram.json
"""
from __future__ import annotations

import argparse
import json
import math
import sys
from pathlib import Path

from stations_osm import to_world


def tram_way(tags) -> bool:
    """A way the game lays rails on: railway=tram, not over a bridge, not in a tunnel, not depot service track."""
    if tags.get("railway") != "tram":
        return False
    if tags.get("bridge", "no") != "no" or tags.get("tunnel", "no") != "no":
        return False
    return not tags.get("service")


def world_frame(meta: dict) -> list:
    """The frame's box in world x/z: `[x0, z0, x1, z1]` of meta["bbox"]["lv95"] around meta["origin"]."""
    e0, n0, e1, n1 = meta["bbox"]["lv95"]
    origin = meta["origin"]
    return [e0 - origin["E"], -(n1 - origin["N"]), e1 - origin["E"], -(n0 - origin["N"])]


def tram_ways(ways: list, frame: list) -> list:
    """The drawn ways as `[[[x, z], ...], ...]` in world metres rounded to 0.1 m: railway=tram, no bridge/tunnel/
    service, at least one point in the frame -- the whole way, not just the part inside (the JS clips per tile)."""
    out = []
    for way in ways:
        if not tram_way(way["tags"]):
            continue
        if not any(frame[0] <= x <= frame[2] and frame[1] <= z <= frame[3] for x, z in way["pts"]):
            continue
        out.append([[round(x, 1), round(z, 1)] for x, z in way["pts"]])
    return out


def read_tram(pbf: Path, meta: dict) -> list:
    """The tram ways of the extract, in world metres of the frame."""
    import osmium
    from pyproj import Transformer

    transformer = Transformer.from_crs("EPSG:4326", "EPSG:2056", always_xy=True)
    origin = meta["origin"]
    frame = world_frame(meta)
    ways = []
    processor = osmium.FileProcessor(str(pbf)).with_locations().with_filter(osmium.filter.KeyFilter("railway"))
    for obj in processor:
        if not obj.is_way() or not tram_way(obj.tags):
            continue
        pts = [to_world(n.location.lon, n.location.lat, origin, transformer) if n.location.valid() else None
               for n in obj.nodes]
        if None in pts:
            continue
        ways.append({"id": obj.id, "pts": pts, "tags": dict(obj.tags)})
    return tram_ways(ways, frame)


def _km(ways: list) -> float:
    return sum(math.dist(a, b) for way in ways for a, b in zip(way, way[1:])) / 1000


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--pbf", required=True, type=Path)
    parser.add_argument("--meta", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args(argv)
    ways = read_tram(args.pbf, json.loads(args.meta.read_text(encoding="utf-8")))
    ways.sort(key=lambda pts: (pts[0][0], pts[0][1]))
    args.out.write_text(json.dumps({"format": "TRM1", "ways": ways}, indent=1) + "\n", encoding="utf-8")
    print(f"{len(ways)} tram ways, {_km(ways):.1f} km -> {args.out}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
