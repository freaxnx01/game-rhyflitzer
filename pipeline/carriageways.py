"""#2808: where a motorway carriageway of the Zürich frame really lies and how wide it is -> data/carriageways.json (CWY1).

swissTLM3D draws the axis of a motorway along the inner edge of its carriageway, beside the median: over the whole frame the lane
middle OSM maps lies 1.9, 3.9, 5.4 and 7.4 m to its right for 1, 2, 3 and 4 lanes, which is n * LANE / 2 + LEFT. That gives both
rules here:

- width: a carriageway is its inner margin, `lanes` lanes and a hard shoulder wide (`width_of`), not one width for the class;
- place: a lane middle that lies on the wrong side of its own inner edge, or closer to it than its lanes need by more than
  TOLERANCE, is moved to the right until they fit; the move fades out along the road (FADE) and along the ramps that hang on it
  (RAMP_FADE), so every shared node stays shared.

    python pipeline/carriageways.py fetch --pbf build/cut.osm.pbf --meta build/meta.json   # once: the inner edges from swisstopo
    python pipeline/carriageways.py build --pbf build/cut.osm.pbf --meta build/meta.json --out poc/webgpu-zuerich/data/carriageways.json
    python pipeline/carriageways.py apply --carriageways poc/webgpu-zuerich/data/carriageways.json --world build/world.json --out build/world-cw.json

`apply` goes between `osm.py world` and `tools/tile-world.mjs` (or, for the committed tiles, `tools/reroad-tiles.mjs`);
`lanes_osm.py --carriageways` reads the same file, so the lanes and the asphalt cannot drift apart.
"""
from __future__ import annotations

import argparse
import heapq
import json
import math
import sys
from collections import defaultdict
from pathlib import Path

import lanes_geom as G

LANE = 3.5            # m: a lane of the city's motorways (the OSM lane middles fit n * 3.5 / 2 + 0.25 from the inner edge)
LEFT = 0.25           # m between the inner edge and the first lane
RIGHT = 2.5           # m of hard shoulder
SHIFT = (RIGHT - LEFT) / 2     # m the middle of the asphalt lies right of the middle of the lanes
TOLERANCE = 1.0       # m a lane middle may lie too close to the inner edge before it is moved
FADE = 0.04           # m per m: how fast a move fades out along the motorway
RAMP_FADE = 0.12      # m per m: the same along a ramp
SAMPLE = 20.0         # m: a moved way gets a point at least this often, so it bends with the inner edge
REACH = 16.0          # m a lane middle may lie beside its inner edge
SAME_WAY = 0.9        # cos of the angle to it
EDGES = Path(__file__).with_name("tlm_motorways_zuerich.json")
API = "https://api3.geo.admin.ch/rest/services/all/MapServer/identify"
LAYER = "ch.swisstopo.swisstlm3d-strassen"
AUTOBAHN = 2          # the layer's `objektart` of a motorway
CELL = 200.0          # m: one request of `fetch`
FORMAT = "CWY1"
SOURCE = "Motorway edges: swissTLM3D © swisstopo"


def lanes_of(tags) -> int:
    """The lanes of a motorway way; the default of the lane bake (2) without a count."""
    value = tags.get("lanes", "")
    return min(4, int(value)) if value.isdigit() and int(value) >= 1 else 2


def lanes_width(n: int) -> float:
    return n * LANE


def width_of(n: int) -> float:
    return LEFT + n * LANE + RIGHT


def room(n: int) -> float:
    """How far right of its inner edge the middle of `n` lanes lies."""
    return LEFT + n * LANE / 2


# ---------------------------------------------------------------------------------------------------------------- geometry


def _segments(edges):
    for pts in edges:
        for k, (a, b) in enumerate(zip(pts, pts[1:])):
            length = math.dist(a, b)
            if length > 0:
                yield a, b, ((b[0] - a[0]) / length, (b[1] - a[1]) / length), length, k == 0, k == len(pts) - 2


class EdgeIndex:
    """The inner edges in a grid of REACH cells."""

    def __init__(self, edges):
        self._cells = defaultdict(list)
        for seg in _segments(edges):
            (ax, az), (bx, bz) = seg[0], seg[1]
            for i in range(int(min(ax, bx) // REACH) - 1, int(max(ax, bx) // REACH) + 2):
                for j in range(int(min(az, bz) // REACH) - 1, int(max(az, bz) // REACH) + 2):
                    self._cells[i, j].append(seg)

    def offset(self, p, direction, want: float):
        """How far right of its own inner edge `p` lies (negative: left of it), of several edges the one that fits `want` best;
        None where none runs along `direction` within REACH."""
        best = None
        for a, b, t, length, first, last in self._cells.get((int(p[0] // REACH), int(p[1] // REACH)), ()):
            if t[0] * direction[0] + t[1] * direction[1] < SAME_WAY:
                continue
            dx, dz = p[0] - a[0], p[1] - a[1]
            along = dx * t[0] + dz * t[1]
            if (along < 0 and first) or (along > length and last) or along < -1 or along > length + 1:
                continue
            side = dx * -t[1] + dz * t[0]
            if abs(side) <= REACH and (best is None or abs(side - want) < abs(best - want)):
                best = side
        return best


def _direction(pts, i):
    a, b = pts[max(0, i - 1)], pts[min(len(pts) - 1, i + 1)]
    return G.unit(b[0] - a[0], b[1] - a[1])


def _forward(way):
    """The way in its direction of travel: (refs, pts)."""
    against = way["tags"].get("oneway") in ("-1", "reverse")
    refs, pts = list(way["refs"]), [tuple(p) for p in way["pts"]]
    return (refs[::-1], pts[::-1]) if against else (refs, pts)


def densify(refs, pts, step: float):
    """Points between the nodes so that none are more than `step` apart; a new point's ref is (ref before, ref after, share)."""
    out_refs, out = [refs[0]], [pts[0]]
    for ra, rb, a, b in zip(refs, refs[1:], pts, pts[1:]):
        n = max(1, math.ceil(math.dist(a, b) / step))
        for k in range(1, n):
            t = k / n
            out_refs.append((ra, rb, round(t, 6)))
            out.append((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t))
        out_refs.append(rb)
        out.append(b)
    return out_refs, out


# ---------------------------------------------------------------------------------------------------------------- the moves


def _is(way, cls):
    return way["tags"].get("highway") == cls


def moves(ways, edges, frame=None):
    """{ref: (dx, dz)}: the nodes (and the points `densify` puts between them) that move, over the motorways and their ramps."""
    index = EdgeIndex(edges)
    lines = [(way, *densify(*_forward(way), SAMPLE)) for way in ways if _is(way, "motorway") and len(way["pts"]) >= 2]
    need, right = {}, defaultdict(lambda: [0.0, 0.0])
    for way, refs, pts in lines:
        want = room(lanes_of(way["tags"]))
        for i, (ref, p) in enumerate(zip(refs, pts)):
            t = _direction(pts, i)
            right[ref][0] -= t[1]
            right[ref][1] += t[0]
            offset = index.offset(p, t, want)
            short = 0.0 if offset is None else want - offset
            # the smaller of the two needs where the lane count changes at a shared node
            need[ref] = min(need.get(ref, math.inf), short)
    placed = {ref: short for ref, short in need.items() if short > TOLERANCE}
    graph = defaultdict(list)
    for _way, refs, pts in lines:
        for ra, rb, a, b in zip(refs, refs[1:], pts, pts[1:]):
            graph[ra].append((rb, math.dist(a, b) * FADE))
            graph[rb].append((ra, math.dist(a, b) * FADE))
    size = _fade(placed, graph)
    vector = {ref: _scaled(right[ref], s) for ref, s in size.items()}
    return {**_ramp_moves(ways, vector), **vector}


def _scaled(direction, size):
    x, z = G.unit(*direction)
    return x * size, z * size


def _fade(sources, graph):
    """The least field over the graph that reaches every source and falls no faster than the edges' own costs."""
    size, queue = dict(sources), [(-s, str(ref), ref) for ref, s in sources.items()]
    heapq.heapify(queue)
    while queue:
        s, _key, ref = heapq.heappop(queue)
        if -s < size.get(ref, 0.0):
            continue
        for other, cost in graph[ref]:
            left = -s - cost
            if left > 0.05 and left > size.get(other, 0.0):
                size[other] = left
                heapq.heappush(queue, (-left, str(other), other))
    return size


def _ramp_moves(ways, vector):
    """The nodes of the ramps that hang on a moved node: its move, faded along the ramp to nothing before the ramp's other end."""
    ends = defaultdict(int)
    for way in ways:
        for ref in {way["refs"][0], way["refs"][-1]}:
            ends[ref] += 1
    out = {}
    for way in ways:
        if not _is(way, "motorway_link") or len(way["pts"]) < 2:
            continue
        refs, pts = _forward(way)
        total = G.length_of(pts)
        for line, points in ((refs, pts), (refs[::-1], pts[::-1])):
            move = vector.get(line[0])
            if not move:
                continue
            reach = min(math.hypot(*move) / RAMP_FADE, total)
            run = 0.0
            for i in range(1, len(line)):
                run += math.dist(points[i - 1], points[i])
                share = 1 - run / reach
                if share <= 0 or line[i] in vector:
                    break
                old = out.get(line[i], (0.0, 0.0))
                new = (move[0] * share, move[1] * share)
                out[line[i]] = max(old, new, key=lambda v: math.hypot(*v))
    return out


def moved(refs, pts, shift):
    """A line with its moves; where a stretch between two nodes moved it keeps the points `densify` put there."""
    dense_refs, dense = densify(refs, pts, SAMPLE)
    out_refs, out = [], []
    for ref, p in zip(dense_refs, dense):
        d = shift.get(ref)
        if d is None and isinstance(ref, tuple):
            d = shift.get((ref[1], ref[0], round(1 - ref[2], 6)))
        if isinstance(ref, tuple) and d is None:
            continue
        out_refs.append(ref)
        out.append((p[0] + d[0], p[1] + d[1]) if d else tuple(p))
    return out_refs, out


# ---------------------------------------------------------------------------------------------------------------- the document


def build(ways, edges):
    """The CWY1 document: per motorway its lanes and the middle line of them, per moved ramp its line; metres, travel direction."""
    shift = moves(ways, edges)
    rows = {}
    for way in ways:
        motorway = _is(way, "motorway")
        if not (motorway or _is(way, "motorway_link")) or len(way["pts"]) < 2:
            continue
        refs, pts = _forward(way)
        new_refs, line = moved(refs, pts, shift)
        changed = any(math.dist(p, q) > 0.05 for p, q in zip(line, pts)) or len(line) != len(pts)
        if not motorway and not changed:
            continue
        row = {"lanes": lanes_of(way["tags"])} if motorway else {}
        if changed:
            row["refs"] = [ref if not isinstance(ref, tuple) else 0 for ref in new_refs]
            row["pts"] = [[round(x, 2), round(z, 2)] for x, z in line]
            row["moved"] = round(max(math.hypot(*shift.get(ref, (0, 0))) for ref in new_refs), 1)
        rows[str(way["id"])] = row
    return {"format": FORMAT, "source": SOURCE, "lane": LANE, "left": LEFT, "right": RIGHT, "ways": rows}


def asphalt(line):
    """The middle of the asphalt (in travel direction) for the middle line of the lanes: the hard shoulder is on the right."""
    return G.offset_polyline(line, SHIFT)


def apply_to_ways(ways, doc):
    """The OSM ways of the lane bake with the document's lines; `cw` marks a motorway with its lanes' width."""
    out = []
    for way in ways:
        row = doc["ways"].get(str(way["id"]))
        if row is None:
            out.append(way)
            continue
        way = dict(way)
        if "pts" in row and len(way["refs"]) >= 2:
            back = way["tags"].get("oneway") in ("-1", "reverse")
            refs, pts = (row["refs"][::-1], row["pts"][::-1]) if back else (row["refs"], row["pts"])
            # a point between two nodes gets a number no node and no cut of the lane bake (-1, -2, ...) has
            way["refs"] = [ref or -(way["id"] * 10_000 + k) for k, ref in enumerate(refs)]
            way["pts"] = [list(p) for p in pts]
        if "lanes" in row:
            way["laneWidth"] = doc["lane"] * row["lanes"]
        out.append(way)
    return out


def apply_to_world(world: dict, ways, doc: dict, box) -> dict:
    """world.json with its motorways (and moved ramps) laid where the document has them. The world's lines are the OSM lines
    simplified by 0.5 m and cut at the frame `box` (x0, z0, x1, z1), so they are cut again from the new ones the same way."""
    import shapely
    raw = {str(way["id"]): way for way in ways}
    clip = shapely.box(*box)
    done, roads = set(), []
    for road in world["roads"]:
        key = str(road["id"])
        row = doc["ways"].get(key)
        if row is None:
            roads.append(road)
            continue
        if key in done:      # the frame cut it in two: the first piece brought them all
            continue
        done.add(key)
        pieces = _relaid(road, row, _forward(raw[key])[1], clip, doc)
        if not pieces:
            raise ValueError(f"way {key} is not in the frame any more")
        roads += pieces
    return {**world, "roads": roads}


def _relaid(road, row, line, clip, doc):
    import shapely
    if "pts" in row:
        line = [tuple(p) for p in row["pts"]]
    extra = {}
    if "lanes" in row:
        line = asphalt(line)
        width = doc["left"] + row["lanes"] * doc["lane"] + doc["right"]
        extra = {"w": width, "cw": [doc["left"], doc["lane"], doc["right"]]}
    cut = shapely.LineString(line).simplify(0.5 if "pts" not in row else 0.15, preserve_topology=False).intersection(clip)
    parts = [cut] if cut.geom_type == "LineString" else list(cut.geoms)
    out = []
    for part in parts:
        if part.is_empty or part.length < 1.0:
            continue
        new = {**road, **extra, "pts": [[round(x, 1), round(z, 1)] for x, z in part.coords]}
        old_length, length = G.length_of(road["pts"]), G.length_of(new["pts"])
        if "tlm" in road and old_length > 0:     # the deck heights go by arc length
            new["tlm"] = [[round(s * length / old_length, 1), y] for s, y in road["tlm"]]
        out.append(new)
    return out


# ---------------------------------------------------------------------------------------------------------------- reading


def frame_box(meta: dict):
    """The frame in world metres, (x0, z0, x1, z1)."""
    west, south, east, north = meta["bbox"]["lv95"]
    e0, n0 = round(meta["origin"]["E"]), round(meta["origin"]["N"])
    return west - e0, n0 - north, east - e0, n0 - south


def read_ways(pbf: Path, meta: dict):
    import lanes_osm
    ways, _signs, _relations = lanes_osm.read(pbf, meta)
    return [way for way in ways if way["tags"].get("highway") in ("motorway", "motorway_link")]


def fetch(ways, meta, get):
    """The inner edges along the motorways: `get(params)` answers one identify request of the swisstopo API (its JSON)."""
    e0, n0 = meta["origin"]["E"], meta["origin"]["N"]
    cells = set()
    for way in ways:
        _refs, pts = densify(way["refs"], [tuple(p) for p in way["pts"]], 20.0)
        cells |= {(int(x // CELL), int(z // CELL)) for x, z in pts}
    found = {}
    for i, j in sorted(cells):
        box = f"{e0 + i * CELL},{n0 - (j + 1) * CELL},{e0 + (i + 1) * CELL},{n0 - j * CELL}"
        offset = 0
        while True:
            rows = get({"geometry": box, "geometryType": "esriGeometryEnvelope", "geometryFormat": "geojson", "tolerance": 0,
                        "imageDisplay": "1000,1000,96", "mapExtent": box, "layers": f"all:{LAYER}", "sr": 2056,
                        "returnGeometry": "true", "limit": 200, "offset": offset})["results"]
            for row in rows:
                if row["properties"]["objektart"] == AUTOBAHN:
                    found[row["id"]] = row["geometry"]["coordinates"]
            if len(rows) < 200:
                break
            offset += 200
    lines = [[[round(p[0] - e0, 1), round(n0 - p[1], 1)] for p in part] for _id, parts in sorted(found.items()) for part in parts]
    return {"format": "TLE1", "source": SOURCE, "origin": {"E": e0, "N": n0}, "edges": lines}


def _get(params):
    import requests
    answer = requests.get(API, params=params, timeout=60)
    answer.raise_for_status()
    return answer.json()


def _dump(doc, path: Path):
    path.write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("step", choices=("fetch", "build", "apply"))
    parser.add_argument("--pbf", required=True, type=Path)
    parser.add_argument("--meta", required=True, type=Path)
    parser.add_argument("--edges", type=Path, default=EDGES)
    parser.add_argument("--carriageways", type=Path)
    parser.add_argument("--world", type=Path)
    parser.add_argument("--out", type=Path)
    args = parser.parse_args(argv)
    meta = json.loads(args.meta.read_text(encoding="utf-8"))
    ways = read_ways(args.pbf, meta)
    if args.step == "fetch":
        doc = fetch(ways, meta, _get)
        _dump(doc, args.edges)
        print(f"{len(doc['edges'])} inner edges -> {args.edges}", file=sys.stderr)
    elif args.step == "build":
        doc = build(ways, json.loads(args.edges.read_text(encoding="utf-8"))["edges"])
        _dump(doc, args.out)
        far = {k: r["moved"] for k, r in doc["ways"].items() if r.get("moved")}
        print(f"{len(doc['ways'])} ways, {len(far)} moved (m): {far} -> {args.out}", file=sys.stderr)
    else:
        world = json.loads(args.world.read_text(encoding="utf-8"))
        _dump(apply_to_world(world, ways, json.loads(args.carriageways.read_text(encoding="utf-8")),
                             frame_box(meta)), args.out)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
