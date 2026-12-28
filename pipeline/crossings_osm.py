"""#1902: the zebra crossings of the Zürich PoC frame -> data/crossings.json (CRX1).

OSM `highway=crossing` nodes with zebra or marked stripes, or signalled without any markings tag (#1578; Swiss Fussgängerstreifen) on ways the game draws as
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

# The stripes as poc/webgpu-zuerich/js/zuerich-crossing-marks.js lays them (STRIPE): 0.5 m bars with 0.5 m gaps,
# 3.0 m along the road axis, over the road width minus a 0.3 m margin each side.
STRIPE_WIDTH, STRIPE_GAP, STRIPE_LENGTH, STRIPE_MARGIN = 0.5, 0.5, 3.0, 0.3
# #2408: two crossings merge when their axes differ by at most this many degrees, their centres lie less than one stripe
# length apart along the axis, and their stripe bands overlap or leave less than one regular gap between them.
MERGE_AXIS_DEG = 20
MERGE_ALONG = STRIPE_LENGTH
MERGE_BAND_GAP = STRIPE_GAP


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
    # #1578: a signalled crossing nobody tagged with markings still carries stripes in Zürich -- checked against SWISSIMAGE:
    # 9 of 12 sampled nodes lie on or beside yellow stripes. Only an explicit crossing:markings (no, dots ...) says otherwise.
    if tags.get("crossing") == "traffic_signals" and markings is None:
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


def stripe_band(width: float) -> float:
    """How far across the road a crossing's stripes reach: the bars that fit in the width minus the margins."""
    count = math.floor((width - 2 * STRIPE_MARGIN) / (STRIPE_WIDTH + STRIPE_GAP))
    return max(0.0, count * STRIPE_WIDTH + (count - 1) * STRIPE_GAP)


def _axis_gap(a: float, b: float) -> float:
    """Degrees between two road axes (0..179, so 179 and 1 are 2 apart)."""
    return abs((a - b + 90) % 180 - 90)


def _frame(record) -> tuple:
    """The crossing's axis and the direction across it, as unit vectors in x/z."""
    rad = math.radians(record[2])
    return (math.cos(rad), math.sin(rad)), (-math.sin(rad), math.cos(rad))


def _offsets(ref, record) -> tuple:
    """Where `record`'s centre lies from `ref`'s: (along `ref`'s axis, across it)."""
    axis, lateral = _frame(ref)
    dx, dz = record[0] - ref[0], record[1] - ref[1]
    return dx * axis[0] + dz * axis[1], dx * lateral[0] + dz * lateral[1]


def _overlap(a, b) -> bool:
    """Whether two crossings' stripe bands overlap or nearly touch (#2408): one set of stripes over the other."""
    if _axis_gap(a[2], b[2]) > MERGE_AXIS_DEG:
        return False
    ref = a if a[3] >= b[3] else b
    along, across = _offsets(ref, b if ref is a else a)
    band_gap = abs(across) - (stripe_band(a[3]) + stripe_band(b[3])) / 2
    return abs(along) < MERGE_ALONG and band_gap < MERGE_BAND_GAP


def _clusters(records: list) -> list:
    """The records grouped by overlap, transitively (a chain of three side by side is one group), in input order."""
    parent = list(range(len(records)))

    def root(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for i in range(len(records)):
        for j in range(i + 1, len(records)):
            near = abs(records[i][0] - records[j][0]) < 20 and abs(records[i][1] - records[j][1]) < 20
            if near and _overlap(records[i], records[j]):
                parent[root(j)] = root(i)
    groups: dict[int, list] = {}
    for i, record in enumerate(records):
        groups.setdefault(root(i), []).append(record)
    return list(groups.values())


def _merged(group: list) -> list:
    """One crossing over a group: the widest one's axis, across the union of the ways' widths, centred along on the mean."""
    ref = max(group, key=lambda record: record[3])
    offsets = [_offsets(ref, record) for record in group]
    low = min(across - record[3] / 2 for (_, across), record in zip(offsets, group))
    high = max(across + record[3] / 2 for (_, across), record in zip(offsets, group))
    along = sum(a for a, _ in offsets) / len(offsets)
    across = (low + high) / 2
    axis, lateral = _frame(ref)
    x = ref[0] + axis[0] * along + lateral[0] * across
    z = ref[1] + axis[1] * along + lateral[1] * across
    return [round(x, 1), round(z, 1), ref[2], round(high - low, 1), min(record[4] for record in group)]


def merge_overlapping(records: list) -> list:
    """The crossings with every group whose stripe bands overlap (#2408) made one, a lone crossing passed as it is."""
    return [group[0] if len(group) == 1 else _merged(group) for group in _clusters(records)]


def crossing_records(nodes: list, ways: list) -> list:
    """`[x, z, deg, width, kind]` per crossing node on a drivable way (x/z rounded to 0.1 m, the wider way wins), crossings
    whose stripes would overlap merged into one (merge_overlapping).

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
    return merge_overlapping(out)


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
