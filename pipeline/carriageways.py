"""#2808: where a motorway carriageway of the Zürich frame really lies and how wide it is -> data/carriageways.json (CWY1).

swissTLM3D draws the axis of a motorway along the inner edge of its carriageway, beside the median: over the whole frame the lane
middle OSM maps lies 4.8, 5.6 and 7.4 m to its right for 2, 3 and 4 lanes (medians), where the lanes need n * LANE / 2 + LEFT, 3.75, 5.5
and 7.25 m. That gives both rules here:

- width: a carriageway is its inner margin, `lanes` lanes and a hard shoulder wide (`width_of`), not one width for the class;
- place: a lane middle that lies on the wrong side of its own inner edge, or closer to it than its lanes need by more than
  TOLERANCE, is moved to the right until they fit; the move fades out along the road (FADE) and along the ramps and streets that
  hang on it (RAMP_FADE), so every shared node stays shared.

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

LANE = 3.5            # m: a lane of the city's motorways (with LEFT it fits how far OSM's lane middles lie from the inner edge)
LEFT = 0.25           # m between the inner edge and the first lane
RIGHT = 2.5           # m of hard shoulder
SHIFT = (RIGHT - LEFT) / 2     # m the middle of the asphalt lies right of the middle of the lanes
TOLERANCE = 1.0       # m a lane middle may lie too close to the inner edge before it is moved
FADE = 0.04           # m per m: how fast a move fades out along the motorway
RAMP_FADE = 0.12      # m per m: the same along a ramp or a street that hangs on a moved node
RAMP_SAMPLE = 5.0     # m: such a road gets a point at least this often where it bends after the motorway
SIMPLIFY = 0.15       # m: the world's motorways are simplified by this (the other roads by 0.5 m, world_roads.py)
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


def moves(ways, edges):
    """{ref: (dx, dz)}: the motorway nodes (and the points `densify` puts between them) that move."""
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
    return vector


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


def _joined_moves(ways, vector):
    """The nodes of the other roads (ramps, streets) that hang on a moved motorway node: its move, faded out along the road to
    nothing before the road's own end."""
    out = {}
    for way in ways:
        if _is(way, "motorway") or len(way["pts"]) < 2 or not any(ref in vector for ref in way["refs"]):
            continue
        refs, pts = densify(list(way["refs"]), [tuple(p) for p in way["pts"]], RAMP_SAMPLE)
        for start, ref in enumerate(refs):
            if ref not in vector:
                continue
            for line, points in ((refs[start:], pts[start:]), (refs[start::-1], pts[start::-1])):
                _fade_along(line, points, vector, out)
    return out


def _fade_along(line, points, vector, out):
    total = G.length_of(points)
    move = vector[line[0]]
    if total <= 0 or math.hypot(*move) < 0.05:
        return
    reach, run = min(math.hypot(*move) / RAMP_FADE, total), 0.0
    for i in range(1, len(line)):
        run += math.dist(points[i - 1], points[i])
        share = 1 - run / reach
        if share <= 0.001 or line[i] in vector:
            return
        new = (move[0] * share, move[1] * share)
        out[line[i]] = max(out.get(line[i], (0.0, 0.0)), new, key=lambda v: math.hypot(*v))


def moved(refs, pts, shift, step=SAMPLE):
    """A line with its moves; where a stretch between two nodes moved it keeps the points `densify` put there, and the first one
    beside it that did not, so a move ends where it ends and not at the next node."""
    dense_refs, dense = densify(refs, pts, step)

    def shift_of(ref):
        d = shift.get(ref)
        return shift.get((ref[1], ref[0], round(1 - ref[2], 6))) if d is None and isinstance(ref, tuple) else d

    by = [shift_of(ref) for ref in dense_refs]
    out_refs, out = [], []
    for k, (ref, p) in enumerate(zip(dense_refs, dense)):
        if isinstance(ref, tuple) and not any(by[max(0, k - 1):k + 2]):
            continue
        out_refs.append(ref)
        out.append((p[0] + by[k][0], p[1] + by[k][1]) if by[k] else tuple(p))
    return out_refs, out


# ---------------------------------------------------------------------------------------------------------------- the document


def _rounded(line):
    return [[round(x, 2), round(z, 2)] for x, z in line]


def _asphalt_lines(lines):
    """{way id: line}: the middle of the asphalt for {way id: (refs, middle of the lanes)}, SHIFT to the right; where two motorways
    meet at a node both get the mean of their two points, so their ribbons and decks still join."""
    drawn = {ident: [list(p) for p in G.offset_polyline([tuple(p) for p in line], SHIFT)] for ident, (_refs, line) in lines.items()}
    at = defaultdict(list)
    for ident, (refs, _line) in lines.items():
        for k in (0, len(refs) - 1):
            at[refs[k]].append((ident, k))
    for places in at.values():
        points = [drawn[ident][k] for ident, k in places]
        if len(points) > 1 and all(math.dist(p, points[0]) < 2 * SHIFT for p in points):
            mean = [sum(p[0] for p in points) / len(points), sum(p[1] for p in points) / len(points)]
            for ident, k in places:
                drawn[ident][k] = mean
    return drawn


def build(ways, edges):
    """The CWY1 document, metres. Per motorway (in its direction of travel) `lanes`, `road`, the middle of its asphalt, and where it
    was moved `pts`, the middle of its lanes, with `refs`, the OSM nodes of those points (0: a point between two nodes). Per other
    road that hangs on one and follows it (in OSM's direction) `road` and, where the lanes follow too, `pts` and `refs`."""
    shift = moves(ways, edges)
    raw = {way["id"]: _forward(way) for way in ways if _is(way, "motorway") and len(way["pts"]) >= 2}
    lines = {ident: moved(refs, pts, shift) for ident, (refs, pts) in raw.items()}
    asphalt = _asphalt_lines(lines)
    rows, drawn = {}, {}
    for way in ways:
        ident = way["id"]
        if ident not in raw:
            continue
        refs, line = lines[ident]
        row = {"lanes": lanes_of(way["tags"]), "road": _rounded(asphalt[ident])}
        if any(ref in shift for ref in refs):
            row |= {"refs": _nodes(refs), "pts": _rounded(line),
                    "moved": round(max(math.hypot(*shift.get(ref, (0, 0))) for ref in refs), 1)}
        rows[str(ident)] = row
        places = dict(zip(*raw[ident]))
        for ref, p in zip(refs, asphalt[ident]):
            if ref in places:
                drawn[ref] = (p[0] - places[ref][0], p[1] - places[ref][1])
    for key, field in (("pts", shift), ("road", drawn)):
        joined = {**_joined_moves(ways, field), **field}
        for way in ways:
            if way["id"] in raw or not any(ref in field for ref in way["refs"]):
                continue
            refs, line = moved(list(way["refs"]), [tuple(p) for p in way["pts"]], joined, RAMP_SAMPLE)
            row = rows.setdefault(str(way["id"]), {})
            row[key] = _rounded(line)
            if key == "pts":
                row["refs"] = _nodes(refs)
    return {"format": FORMAT, "source": SOURCE, "lane": LANE, "left": LEFT, "right": RIGHT, "ways": rows}


def _nodes(refs):
    return [ref if not isinstance(ref, tuple) else 0 for ref in refs]


def apply_to_ways(ways, doc):
    """The OSM ways of the lane bake with the document's lines; `laneWidth` is the width the lanes of a motorway take together."""
    out = []
    for way in ways:
        row = doc["ways"].get(str(way["id"]))
        if row is None:
            out.append(way)
            continue
        way = dict(way)
        if "pts" in row:
            back = "lanes" in row and way["tags"].get("oneway") in ("-1", "reverse")
            refs, pts = (row["refs"][::-1], row["pts"][::-1]) if back else (row["refs"], row["pts"])
            # a point between two nodes gets a number no node and no cut of the lane bake (-1, -2, ...) has
            way["refs"] = [ref or -(way["id"] * 10_000 + k) for k, ref in enumerate(refs)]
            way["pts"] = [list(p) for p in pts]
        if "lanes" in row:
            way["laneWidth"] = lanes_width(row["lanes"])
        out.append(way)
    return out


def apply_to_world(world: dict, ways, doc: dict, box) -> dict:
    """world.json with its motorways, and the roads that hang on them, laid where the document has them."""
    import shapely
    raw = {str(way["id"]): way for way in ways}
    clip = shapely.box(*box)
    done, roads = set(), []
    for road in world["roads"]:
        key = str(road["id"])
        row = doc["ways"].get(key)
        if row is None:
            roads.append(road)
        elif "lanes" not in row:
            roads.append(_bent(road, raw[key]["pts"], row["road"]))
        elif key not in done:      # a motorway the frame cut in two: the first piece brings them all
            done.add(key)
            pieces = _relaid(road, row, clip, doc)
            if not pieces:
                raise ValueError(f"way {key} is not in the frame any more")
            roads += pieces
    return {**world, "roads": roads}


def _relaid(road, row, clip, doc):
    """A motorway, cut from its new line the way world_roads.py cuts a road: simplified, then clipped at the frame."""
    import shapely
    extra = {"w": doc["left"] + row["lanes"] * doc["lane"] + doc["right"], "cw": [doc["left"], doc["lane"], doc["right"]]}
    cut = shapely.LineString(row["road"]).simplify(SIMPLIFY, preserve_topology=False).intersection(clip)
    parts = [cut] if cut.geom_type == "LineString" else list(cut.geoms)
    return [_with_line({**road, **extra}, road, part.coords) for part in parts if not part.is_empty and part.length >= 1.0]


def _bent(road, before, after):
    """Another road: its own points keep their place where the way did not move, and follow it where it did. Its pieces and its
    direction (a oneway=-1 way lies turned round in the world) stay."""
    import shapely
    old, new = shapely.LineString(before), shapely.LineString(after)
    if len(before) == len(after) and old.equals_exact(new, 0.02):
        return road
    # the points of the new line and how far along the way each lay before: `moved` keeps the nodes in order, so both run alike
    along = [old.project(shapely.Point(p)) for p in after]
    ends = [old.project(shapely.Point(road["pts"][k])) for k in (0, -1)]
    a, b = min(ends), max(ends)
    keep = {round(old.project(shapely.Point(p)), 2): p for p in road["pts"]}

    def moved_by(s):
        for k in range(1, len(along)):
            if along[k] >= s and along[k] > along[k - 1]:
                t = (s - along[k - 1]) / (along[k] - along[k - 1])
                q = [after[k - 1][i] + (after[k][i] - after[k - 1][i]) * t for i in (0, 1)]
                p = old.interpolate(s)
                return q[0] - p.x, q[1] - p.y
        p = old.interpolate(s)
        return after[-1][0] - p.x, after[-1][1] - p.y

    line = []
    for s in sorted(set(keep) | {round(v, 2) for v in along if a < v < b}):
        dx, dz = moved_by(s)
        if s not in keep and math.hypot(dx, dz) < 0.05:
            continue
        x, z = keep.get(s) or old.interpolate(s).coords[0]
        if not line or math.dist(line[-1], (x + dx, z + dz)) > 0.3 or s in keep:
            line.append((x + dx, z + dz))
    return _with_line(road, road, line[::-1] if ends[0] > ends[1] else line)


def _with_line(new, old, line):
    new = {**new, "pts": [[round(x, 1), round(z, 1)] for x, z in line]}
    before, after = G.length_of(old["pts"]), G.length_of(new["pts"])
    if "tlm" in old and before > 0:     # the deck heights go by arc length
        new["tlm"] = [[round(s * after / before, 1), y] for s, y in old["tlm"]]
    return new


# ---------------------------------------------------------------------------------------------------------------- reading


def frame_box(meta: dict):
    """The frame in world metres, (x0, z0, x1, z1)."""
    west, south, east, north = meta["bbox"]["lv95"]
    e0, n0 = round(meta["origin"]["E"]), round(meta["origin"]["N"])
    return west - e0, n0 - north, east - e0, n0 - south


def read_ways(pbf: Path, meta: dict):
    import lanes_osm
    ways, _signs, _relations = lanes_osm.read(pbf, meta)
    return ways


def fetch(ways, meta, get):
    """The inner edges along the motorways: `get(params)` answers one identify request of the swisstopo API (its JSON)."""
    e0, n0 = meta["origin"]["E"], meta["origin"]["N"]
    cells = set()
    for way in ways:
        if not _is(way, "motorway"):
            continue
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
        print(f"{len(doc['ways'])} ways, {len(far)} motorways moved (m): {far} -> {args.out}", file=sys.stderr)
    else:
        world = json.loads(args.world.read_text(encoding="utf-8"))
        _dump(apply_to_world(world, ways, json.loads(args.carriageways.read_text(encoding="utf-8")),
                             frame_box(meta)), args.out)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
