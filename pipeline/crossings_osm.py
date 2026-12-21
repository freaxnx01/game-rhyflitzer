"""#1902: the zebra crossings of the Zürich PoC frame -> data/crossings.json (CRX1).

OSM `highway=crossing` nodes with zebra or marked stripes (Swiss Fussgängerstreifen) on ways the game draws as
drivable road ribbons at ground level -- bridges and tunnels are left out, the stripes would not lie on their decks
or floors. A node mapped on two road ways becomes one crossing of the wider way. Input: a regional cut of the Swiss
extract (`osmium extract -b ... -s simple`, nodes before ways as osmium orders them); output world x/z of the frame
(data/meta.json).

    python pipeline/crossings_osm.py --pbf build/cut.osm.pbf --meta build/meta.json --out poc/webgpu-zuerich/data/crossings.json
"""
from __future__ import annotations

import argparse
import json
import math
import sys
from pathlib import Path

import world_roads
from stations_osm import to_world

ZEBRA, MARKED = 0, 1


def crossing_kind(tags) -> int | None:
    """0 = zebra, 1 = marked stripes, None for every other node (A5: zebra and marked are drawn the same)."""
    if tags.get("highway") != "crossing":
        return None
    if tags.get("crossing") == "zebra":
        return ZEBRA
    if tags.get("crossing") == "marked":
        return MARKED
    markings = tags.get("crossing:markings")
    if markings == "zebra":
        return ZEBRA
    if markings == "yes":
        return MARKED
    return None


def road_way(tags) -> bool:
    """A way the game draws as a road ribbon on the ground: drivable, not over a bridge, not in a tunnel."""
    if tags.get("bridge", "no") != "no" or tags.get("tunnel", "no") != "no":
        return False
    return world_roads.keep(tags)


def _axis_at(way: dict, k: int) -> int:
    """The road axis 0..179 at the way's node k: the chord through an interior node, the segment at an end."""
    pts = way["pts"]
    a = pts[k - 1] if k > 0 else pts[k]
    b = pts[k + 1] if k + 1 < len(pts) else pts[k]
    return round(math.degrees(math.atan2(b[1] - a[1], b[0] - a[0])) % 180)


def crossing_records(nodes: list, ways: list) -> list:
    """`[x, z, deg, width, kind]` per crossing node on a drivable way (x/z rounded to 0.1 m, the wider way wins).

    `nodes` are `{id, x, z, tags}` in world metres, `ways` `{id, refs, pts, tags}` with `pts` parallel to `refs`.
    """
    ways_at: dict[int, list] = {}
    for way in ways:
        for k, ref in enumerate(way["refs"]):
            ways_at.setdefault(ref, []).append((way, k))
    out = []
    for n in nodes:
        kind = crossing_kind(n["tags"])
        if kind is None:
            continue
        best = None
        for way, k in ways_at.get(n["id"], []):
            if not road_way(way["tags"]):
                continue
            record = [round(n["x"], 1), round(n["z"], 1), _axis_at(way, k), world_roads.width(way["tags"]), kind]
            if best is None or record[3] > best[3]:
                best = record
        if best is not None:
            out.append(best)
    return out


def read_crossings(pbf: Path, meta: dict) -> list:
    """The crossings of the extract, from the OSM nodes and the ways they lie on."""
    import osmium
    from pyproj import Transformer

    transformer = Transformer.from_crs("EPSG:4326", "EPSG:2056", always_xy=True)
    origin = meta["origin"]
    nodes, ways, candidates = [], [], set()
    processor = osmium.FileProcessor(str(pbf)).with_locations().with_filter(osmium.filter.KeyFilter("highway"))
    for obj in processor:
        if obj.is_node():
            if obj.tags.get("highway") != "crossing":
                continue
            x, z = to_world(obj.lon, obj.lat, origin, transformer)
            nodes.append({"id": obj.id, "x": x, "z": z, "tags": dict(obj.tags)})
            candidates.add(obj.id)
        elif obj.is_way() and any(n.ref in candidates for n in obj.nodes):
            pts = [to_world(n.location.lon, n.location.lat, origin, transformer) if n.location.valid() else None
                   for n in obj.nodes]
            if None in pts:
                continue
            ways.append({"id": obj.id, "refs": [n.ref for n in obj.nodes], "pts": pts, "tags": dict(obj.tags)})
    return crossing_records(nodes, ways)


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--pbf", required=True, type=Path)
    parser.add_argument("--meta", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args(argv)
    crossings = read_crossings(args.pbf, json.loads(args.meta.read_text(encoding="utf-8")))
    crossings.sort(key=lambda record: (record[0], record[1]))
    args.out.write_text(json.dumps({"format": "CRX1", "crossings": crossings}, indent=1) + "\n", encoding="utf-8")
    print(f"{len(crossings)} crossings -> {args.out}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
