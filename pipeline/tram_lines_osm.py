"""#2685: Zürich tram lines and stops from OSM `route=tram` relations -> data/tram-lines.json (TRL1).

One line per kept relation variant, in driving direction, with its stops and bridge/tunnel spans. Unlike
tram_osm.py (the rails drawn into the pavement, #2412) this reads the *relations*, not the bare ways, so it
also covers the tram ways on bridges that tram_osm.py leaves out -- this cut puts moving trams on them, the
rails themselves are a later cut.

    python pipeline/tram_lines_osm.py --meta poc/webgpu-zuerich/data/meta.json \
        --out poc/webgpu-zuerich/data/tram-lines.json --fetch

Licence: data (c) OpenStreetMap contributors, ODbL.
"""
from __future__ import annotations

import argparse
import json
import math
import sys
import urllib.parse
import urllib.request
from collections import defaultdict
from pathlib import Path

from stations_osm import to_world
from tram_osm import world_frame

OVERPASS_URL = "https://overpass-api.de/api/interpreter"
USER_AGENT = "rhyflitzer-poc-tram-lines"
TIMEOUT = 120
MIN_LENGTH = 500.0       # m: a kept run shorter than this inside the frame is not a line
OVERLAP_SHARE = 0.5      # a variant is dropped once at least half its length repeats an already-kept run


def _query(bbox: tuple[float, float, float, float]) -> str:
    west, south, east, north = bbox
    box = f"{south},{west},{north},{east}"
    return (
        "[out:json][timeout:90];\n"
        f"relation[type=route][route=tram]({box})->.r;\n"
        f"(.r; way(r.r); node[railway=tram_stop]({box}););\n"
        "out body;\n"
        "way(r.r); >; out skel qt;"
    )


def fetch_overpass(bbox: tuple[float, float, float, float]) -> dict:
    """The raw Overpass JSON for the frame's tram route relations, their ways and tram-stop nodes."""
    data = urllib.parse.urlencode({"data": _query(bbox)}).encode("utf-8")
    request = urllib.request.Request(OVERPASS_URL, data=data, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(request, timeout=TIMEOUT) as response:
        return json.loads(response.read().decode("utf-8"))


def parse_overpass(data: dict, project) -> tuple[list, dict, dict]:
    """Overpass `elements` -> `(relations, ways, nodes)`. A way or node can appear twice (full the first time,
    a tagless skeleton repeat the second, #2685 Task 1): merged by id, a tagless repeat never wipes tags."""
    relations: list = []
    ways: dict = {}
    nodes: dict = {}
    for element in data.get("elements", []):
        kind = element.get("type")
        if kind == "relation":
            relations.append({"id": element["id"], "tags": element.get("tags") or {},
                               "members": element.get("members") or []})
        elif kind == "way":
            way_id = element["id"]
            node_ids = element.get("nodes") or []
            tags = element.get("tags") or {}
            existing = ways.get(way_id)
            if existing is None:
                ways[way_id] = {"id": way_id, "nodes": list(node_ids), "tags": dict(tags)}
            else:
                if node_ids and not existing["nodes"]:
                    existing["nodes"] = list(node_ids)
                existing["tags"].update(tags)
        elif kind == "node":
            node_id = element["id"]
            lon, lat = element.get("lon"), element.get("lat")
            tags = element.get("tags") or {}
            existing = nodes.get(node_id)
            if existing is None:
                x, z = project(lon, lat) if lon is not None else (None, None)
                nodes[node_id] = {"id": node_id, "x": x, "z": z, "tags": dict(tags)}
            else:
                if lon is not None and existing["x"] is None:
                    existing["x"], existing["z"] = project(lon, lat)
                existing["tags"].update(tags)
    return relations, ways, nodes


def _span_kind(tags: dict) -> str | None:
    if tags.get("bridge", "no") != "no":
        return "bridge"
    if tags.get("tunnel", "no") != "no":
        return "tunnel"
    return None


def chain_ways(relation: dict, ways: dict) -> list[dict]:
    """The relation's track-member ways (role `""`, not a `stop`/`platform` member) chained in running
    direction: `[{ "nodes": [id, ...], "kind": None|"bridge"|"tunnel" }]`, one entry per way, each entry's own
    node ids reoriented so it runs from the previous entry's last node to the next one's first. A chain break
    (none in today's data) just starts a new, disconnected entry rather than raising."""
    members = [m for m in relation.get("members", []) if m.get("type") == "way" and m.get("role", "") == ""]
    if not members:
        return []
    segments = [{"nodes": list(ways[m["ref"]]["nodes"]), "kind": _span_kind(ways[m["ref"]]["tags"])}
                for m in members]
    chain = [segments[0]]
    for segment in segments[1:]:
        last = chain[-1]["nodes"][-1]
        first = chain[0]["nodes"][0]
        nodes = segment["nodes"]
        if nodes and nodes[0] == last:
            chain.append({"nodes": nodes, "kind": segment["kind"]})
        elif nodes and nodes[-1] == last:
            chain.append({"nodes": list(reversed(nodes)), "kind": segment["kind"]})
        elif nodes and nodes[-1] == first:
            chain = [{"nodes": list(reversed(piece["nodes"])), "kind": piece["kind"]} for piece in reversed(chain)]
            chain.append({"nodes": list(reversed(nodes)), "kind": segment["kind"]})
        elif nodes and nodes[0] == first:
            chain = [{"nodes": list(reversed(piece["nodes"])), "kind": piece["kind"]} for piece in reversed(chain)]
            chain.append({"nodes": nodes, "kind": segment["kind"]})
        else:
            chain.append({"nodes": nodes, "kind": segment["kind"]})
    return chain


def _flatten(pieces: list[dict]) -> tuple[list, list]:
    """A chain's pieces as one node-id list and one kind-per-edge list."""
    node_ids = pieces[0]["nodes"][:]
    edge_kinds = [pieces[0]["kind"]] * (len(pieces[0]["nodes"]) - 1)
    for piece in pieces[1:]:
        node_ids.extend(piece["nodes"][1:])
        edge_kinds.extend([piece["kind"]] * (len(piece["nodes"]) - 1))
    return node_ids, edge_kinds


def _dist(nodes: dict, a, b) -> float:
    return math.dist((nodes[a]["x"], nodes[a]["z"]), (nodes[b]["x"], nodes[b]["z"]))


def _run_length(nodes: dict, node_ids: list) -> float:
    return sum(_dist(nodes, node_ids[i], node_ids[i + 1]) for i in range(len(node_ids) - 1))


def _longest_inside_run(nodes: dict, node_ids: list, frame: list) -> list | None:
    x0, z0, x1, z1 = frame

    def inside(node_id) -> bool:
        point = nodes.get(node_id)
        return point is not None and x0 <= point["x"] <= x1 and z0 <= point["z"] <= z1

    runs: list[list] = []
    current: list = []
    for node_id in node_ids:
        if inside(node_id):
            current.append(node_id)
        elif current:
            runs.append(current)
            current = []
    if current:
        runs.append(current)
    if not runs:
        return None
    return max(runs, key=lambda run: _run_length(nodes, run))


def _candidates(relations: list, ways: dict, nodes: dict, frame: list) -> list[dict]:
    out = []
    for relation in relations:
        if relation.get("tags", {}).get("route") != "tram":
            continue
        pieces = chain_ways(relation, ways)
        if not pieces:
            continue
        node_ids, edge_kinds = _flatten(pieces)
        run = _longest_inside_run(nodes, node_ids, frame)
        if run is None:
            continue
        length_in_frame = _run_length(nodes, run)
        if length_in_frame < MIN_LENGTH:
            continue
        start = node_ids.index(run[0])
        out.append({
            "relId": relation["id"],
            "ref": relation.get("tags", {}).get("ref", ""),
            "tags": relation.get("tags", {}),
            "nodeIds": run,
            "edgeKinds": edge_kinds[start:start + len(run) - 1],
            "lengthInFrame": length_in_frame,
            "wholeLength": _run_length(nodes, node_ids),
        })
    return out


def _kept_variants(candidates: list[dict], nodes: dict) -> list[dict]:
    by_ref: dict = defaultdict(list)
    for candidate in candidates:
        by_ref[candidate["ref"]].append(candidate)
    kept: list[dict] = []
    for group in by_ref.values():
        group.sort(key=lambda c: (-c["lengthInFrame"], -c["wholeLength"], c["relId"]))
        kept_edges: set = set()
        for candidate in group:
            node_ids = candidate["nodeIds"]
            edges = list(zip(node_ids, node_ids[1:]))
            lengths = [_dist(nodes, a, b) for a, b in edges]
            total = sum(lengths)
            overlap = sum(length for edge, length in zip(edges, lengths) if edge in kept_edges)
            if total > 0 and overlap >= OVERLAP_SHARE * total:
                continue
            kept.append(candidate)
            kept_edges.update(edges)
    return kept


def _line_record(candidate: dict, nodes: dict) -> dict:
    node_ids = candidate["nodeIds"]
    points = [[nodes[node_id]["x"], nodes[node_id]["z"]] for node_id in node_ids]
    rounded = [[round(x, 1), round(z, 1)] for x, z in points]
    s_values = [0.0]
    for i in range(1, len(rounded)):
        s_values.append(s_values[-1] + math.dist(rounded[i - 1], rounded[i]))
    s_by_node = dict(zip(node_ids, s_values))

    out_points: list = []
    for point in rounded:
        if out_points and out_points[-1] == point:
            continue
        out_points.append(point)

    stops = []
    seen_nodes = set()
    for node_id in node_ids:
        if node_id in seen_nodes:
            continue
        seen_nodes.add(node_id)
        tags = nodes[node_id].get("tags", {})
        if tags.get("railway") != "tram_stop":
            continue
        stops.append({"node": node_id, "uic": tags.get("uic_ref"), "name": tags.get("name"),
                       "s": round(s_by_node[node_id], 1)})

    spans = []
    edge_kinds = candidate["edgeKinds"]
    i = 0
    while i < len(edge_kinds):
        kind = edge_kinds[i]
        if kind is None:
            i += 1
            continue
        j = i
        while j + 1 < len(edge_kinds) and edge_kinds[j + 1] == kind:
            j += 1
        spans.append({"kind": kind, "s0": round(s_by_node[node_ids[i]], 1),
                       "s1": round(s_by_node[node_ids[j + 1]], 1)})
        i = j + 1

    tags = candidate["tags"]
    return {
        "id": candidate["relId"],
        "ref": candidate["ref"],
        "colour": tags.get("colour", ""),
        "from": tags.get("from", ""),
        "to": tags.get("to", ""),
        "pts": out_points,
        "stops": stops,
        "spans": spans,
    }


def build_lines(relations: list, ways: dict, nodes: dict, frame: list) -> list[dict]:
    """The kept tram lines of the frame: longest run per relation, longest variant per `ref` (overlap >= 50 %
    of a shorter run's length drops it), rounded to 0.1 m, sorted by `(ref, to, id)`."""
    candidates = _candidates(relations, ways, nodes, frame)
    kept = _kept_variants(candidates, nodes)
    lines = [_line_record(candidate, nodes) for candidate in kept]
    lines.sort(key=lambda line: (line["ref"], line["to"], line["id"]))
    return lines


def main(argv=None) -> int:
    import pyproj

    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--meta", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--in", dest="infile", type=Path, help="a saved Overpass JSON response")
    source.add_argument("--fetch", action="store_true", help="fetch from the public Overpass API")
    args = parser.parse_args(argv)

    meta = json.loads(args.meta.read_text(encoding="utf-8"))
    frame = world_frame(meta)

    if args.fetch:
        west, south, east, north = meta["bbox"]["lonlat"]
        print("Fetching tram route relations and stops from Overpass...", file=sys.stderr)
        data = fetch_overpass((west, south, east, north))
        print(f"Received {len(data.get('elements', []))} elements from Overpass.", file=sys.stderr)
    else:
        data = json.loads(args.infile.read_text(encoding="utf-8"))

    origin = meta["origin"]
    transformer = pyproj.Transformer.from_crs("EPSG:4326", "EPSG:2056", always_xy=True)
    relations, ways, nodes = parse_overpass(data, lambda lon, lat: to_world(lon, lat, origin, transformer))

    tram_relations = [r for r in relations if r.get("tags", {}).get("route") == "tram"]
    lines = build_lines(relations, ways, nodes, frame)
    skipped_or_dropped = len(tram_relations) - len(lines)

    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps({"format": "TRL1", "lines": lines}, ensure_ascii=False, indent=1) + "\n",
                        encoding="utf-8")
    print(f"{len(tram_relations)} relations read, {len(lines)} lines kept, "
          f"{max(skipped_or_dropped, 0)} variants dropped or lines skipped -> {args.out}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
