"""#2685: Zürich tram lines and stops from OSM `route=tram` relations -> data/tram-lines.json (TRL1).

Chain the track-member ways of each relation into one polyline, cut it to the frame, keep the longest variant per
line and direction, and attach the tram_stop nodes and bridge/tunnel spans found on the chain. Input: an Overpass
JSON doc -- `--fetch` runs a live query, `--in FILE` reads one already saved (the unit tests always use `--in`,
no network). Output world x/z of the frame (data/meta.json), as in tram_osm.py.

    python pipeline/tram_lines_osm.py --fetch --meta poc/webgpu-zuerich/data/meta.json \
        --out poc/webgpu-zuerich/data/tram-lines.json

Licence: data (c) OpenStreetMap contributors, ODbL.
"""
from __future__ import annotations

import argparse
import json
import math
import sys
import urllib.parse
import urllib.request
from pathlib import Path

from tram_osm import world_frame

OVERPASS_URL = "https://overpass-api.de/api/interpreter"
USER_AGENT = "rhyflitzer-poc-tram-lines"
MIN_LENGTH = 500.0
OVERLAP_DROP = 0.5

_stats = {"breaks": 0, "skipped": 0, "dropped": 0}


def _kind(tags: dict) -> str | None:
    """'bridge' / 'tunnel' / None, from a way's own tags."""
    if tags.get("bridge", "no") not in ("no", ""):
        return "bridge"
    if tags.get("tunnel", "no") not in ("no", ""):
        return "tunnel"
    return None


def chain_ways(relation: dict, ways: dict) -> list:
    """The relation's track-member ways (role '') chained end to end in running direction, split into one segment
    per run of same bridge/tunnel status: `[{ "nodes": [node id, ...], "kind": None|"bridge"|"tunnel" }]`. Platform
    and stop members (any other role, or a node member) take no part in the chain. A way that does not connect to
    the chain built so far is dropped (a chain break; today's OSM data has none)."""
    members = [m for m in relation.get("members", []) if m.get("type") == "way" and m.get("role", "") == ""]
    segments: list = []
    chain: list = []
    head = tail = None
    kind: str | None = None
    for member in members:
        way = ways.get(member["ref"])
        if way is None:
            continue
        nodes = way["nodes"]
        way_kind = _kind(way.get("tags", {}))
        if not chain:
            chain = list(nodes)
            head, tail = chain[0], chain[-1]
            kind = way_kind
            continue
        if tail == nodes[0]:
            addition = nodes[1:]
        elif tail == nodes[-1]:
            addition = list(reversed(nodes))[1:]
        elif head == nodes[0]:
            chain.reverse()
            head, tail = chain[0], chain[-1]
            addition = nodes[1:]
        elif head == nodes[-1]:
            chain.reverse()
            head, tail = chain[0], chain[-1]
            addition = list(reversed(nodes))[1:]
        else:
            _stats["breaks"] += 1
            continue
        if way_kind != kind:
            segments.append({"nodes": chain, "kind": kind})
            head = chain[-1]
            chain = [head] + addition
            kind = way_kind
        else:
            chain += addition
        tail = chain[-1]
    if chain:
        segments.append({"nodes": chain, "kind": kind})
    return segments


def _merge_segments(segments: list) -> tuple:
    """The segments chained into one node-id list, and `[{ "kind", "start", "end" }]` bridge/tunnel spans as index
    ranges into that list (adjacent ways of one kind are already one segment, from `chain_ways`)."""
    ids: list = []
    spans: list = []
    for segment in segments:
        nodes = segment["nodes"]
        start = 0 if not ids else len(ids) - 1
        if ids and ids[-1] == nodes[0]:
            ids.extend(nodes[1:])
        else:
            ids.extend(nodes)
        end = len(ids) - 1
        if segment["kind"] is not None:
            spans.append({"kind": segment["kind"], "start": start, "end": end})
    return ids, spans


def _xz(nodes: dict, node_id) -> tuple:
    entry = nodes[node_id]
    return entry["x"], entry["z"]


def _length(ids: list, nodes: dict) -> float:
    return sum(math.dist(_xz(nodes, a), _xz(nodes, b)) for a, b in zip(ids, ids[1:]))


def _in_frame(point: tuple, frame) -> bool:
    x0, z0, x1, z1 = frame
    return x0 <= point[0] <= x1 and z0 <= point[1] <= z1


def _longest_run_in_frame(ids: list, nodes: dict, frame):
    """The (start, end) index range of the longest run of `ids` whose points all lie in `frame`, by length -- not
    by point count. None when no point is inside."""
    best = None
    start = None
    for i, node_id in enumerate(ids + [None]):
        inside = node_id is not None and _in_frame(_xz(nodes, node_id), frame)
        if inside:
            if start is None:
                start = i
            continue
        if start is None:
            continue
        run = (start, i - 1)
        if best is None or _length(ids[run[0]:run[1] + 1], nodes) > _length(ids[best[0]:best[1] + 1], nodes):
            best = run
        start = None
    return best


def _clip_span(span: dict, clip_start: int, clip_end: int):
    start = max(span["start"], clip_start)
    end = min(span["end"], clip_end)
    return None if start > end else (start - clip_start, end - clip_start)


def _round_points(points: list) -> tuple:
    """Points rounded to 0.1 m with consecutive duplicates collapsed: the rounded points, the dedup index of each
    original point, and the cumulative arc length (on the rounded points) at each dedup index."""
    rounded: list = []
    index_of: list = []
    arc: list = [0.0]
    for x, z in points:
        point = [round(x, 1), round(z, 1)]
        if not rounded or rounded[-1] != point:
            if rounded:
                arc.append(arc[-1] + math.dist(rounded[-1], point))
            rounded.append(point)
        index_of.append(len(rounded) - 1)
    return rounded, index_of, arc


def _drop_variants(candidates: list) -> list:
    """Longest variant per `ref`: a candidate is dropped once half or more of its directed node-pair edges are
    already covered by a longer (then: longer whole length, then: lower relation id) candidate of the same ref."""
    kept = []
    by_ref: dict = {}
    for candidate in candidates:
        by_ref.setdefault(candidate["ref"], []).append(candidate)
    for group in by_ref.values():
        group.sort(key=lambda c: (-c["length_in_frame"], -c["whole_length"], c["relation_id"]))
        seen_edges: set = set()
        for candidate in group:
            edges = set(zip(candidate["kept_ids"], candidate["kept_ids"][1:]))
            overlap = len(edges & seen_edges) / len(edges) if edges else 0.0
            if overlap >= OVERLAP_DROP:
                _stats["dropped"] += 1
                continue
            seen_edges |= edges
            kept.append(candidate)
    return kept


def _finalize(candidate: dict, nodes: dict) -> dict:
    kept_ids = candidate["kept_ids"]
    points = [_xz(nodes, node_id) for node_id in kept_ids]
    rounded, index_of, arc = _round_points(points)
    stops = []
    for i, node_id in enumerate(kept_ids):
        tags = nodes[node_id].get("tags", {})
        if tags.get("railway") == "tram_stop":
            stops.append({"node": node_id, "uic": tags.get("uic_ref", ""), "name": tags.get("name", ""),
                          "s": round(arc[index_of[i]], 1)})
    spans = [{"kind": span["kind"], "s0": round(arc[index_of[span["start"]]], 1),
              "s1": round(arc[index_of[span["end"]]], 1)} for span in candidate["spans"]]
    return {
        "id": candidate["relation_id"],
        "ref": candidate["ref"],
        "colour": candidate["colour"],
        "from": candidate["from"],
        "to": candidate["to"],
        "pts": rounded,
        "stops": stops,
        "spans": spans,
    }


def build_lines(relations: list, ways: dict, nodes: dict, frame) -> list:
    """One TRL1 line per kept relation variant: `{ id, ref, colour, from, to, pts, stops, spans }`, sorted by
    `(ref, to, id)`. See the spec delta for the frame-cut, variant and stop/span rules."""
    _stats["skipped"] = 0
    _stats["dropped"] = 0
    candidates = []
    for relation in relations:
        segments = chain_ways(relation, ways)
        if not segments:
            _stats["skipped"] += 1
            continue
        ids, raw_spans = _merge_segments(segments)
        run = _longest_run_in_frame(ids, nodes, frame)
        if run is None:
            _stats["skipped"] += 1
            continue
        clip_start, clip_end = run
        kept_ids = ids[clip_start:clip_end + 1]
        length_in_frame = _length(kept_ids, nodes)
        if length_in_frame < MIN_LENGTH:
            _stats["skipped"] += 1
            continue
        clipped_spans = []
        for span in raw_spans:
            clipped = _clip_span(span, clip_start, clip_end)
            if clipped is not None:
                clipped_spans.append({"kind": span["kind"], "start": clipped[0], "end": clipped[1]})
        tags = relation.get("tags", {})
        candidates.append({
            "relation_id": relation["id"],
            "ref": tags.get("ref", ""),
            "colour": tags.get("colour", ""),
            "from": tags.get("from", ""),
            "to": tags.get("to", ""),
            "kept_ids": kept_ids,
            "spans": clipped_spans,
            "length_in_frame": length_in_frame,
            "whole_length": _length(ids, nodes),
        })
    kept = _drop_variants(candidates)
    lines = [_finalize(candidate, nodes) for candidate in kept]
    lines.sort(key=lambda line: (line["ref"], line["to"], line["id"]))
    return lines


def parse_overpass(data: dict, project) -> tuple:
    """An Overpass JSON doc -> `(relations, ways, nodes)`. `relations` are the `route=tram` relations; `ways` and
    `nodes` are keyed by OSM id. An element that repeats (once with tags, once without, as the fetch query's two
    `out` blocks produce) is merged by id -- a tagless repeat never wipes tags already found; a node's x/z use
    `project(lon, lat)`."""
    relations: list = []
    ways: dict = {}
    nodes: dict = {}
    for element in data.get("elements", []):
        kind = element.get("type")
        if kind == "node":
            entry = nodes.setdefault(element["id"], {"x": None, "z": None, "tags": {}})
            if "lon" in element and "lat" in element:
                entry["x"], entry["z"] = project(element["lon"], element["lat"])
            if element.get("tags"):
                entry["tags"].update(element["tags"])
        elif kind == "way":
            entry = ways.setdefault(element["id"], {"nodes": [], "tags": {}})
            if element.get("nodes"):
                entry["nodes"] = element["nodes"]
            if element.get("tags"):
                entry["tags"].update(element["tags"])
        elif kind == "relation" and (element.get("tags") or {}).get("route") == "tram":
            relations.append({"id": element["id"], "tags": element.get("tags", {}),
                               "members": element.get("members", [])})
    return relations, ways, nodes


def build_query(bbox_lonlat) -> str:
    west, south, east, north = bbox_lonlat
    box = f"{south},{west},{north},{east}"
    return (
        "[out:json][timeout:90];\n"
        f"relation[type=route][route=tram]({box})->.r;\n"
        f"(.r; way(r.r); node[railway=tram_stop]({box}););\n"
        "out body;\n"
        "way(r.r); >; out skel qt;"
    )


def _fetch(query: str) -> dict:
    body = urllib.parse.urlencode({"data": query}).encode("utf-8")
    request = urllib.request.Request(OVERPASS_URL, data=body, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(request, timeout=120) as response:  # noqa: S310 -- fixed https Overpass URL
        return json.loads(response.read().decode("utf-8"))


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--meta", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--in", dest="in_file", type=Path)
    source.add_argument("--fetch", action="store_true")
    args = parser.parse_args(argv)

    meta = json.loads(args.meta.read_text(encoding="utf-8"))
    if args.fetch:
        print("fetching tram lines from Overpass...", file=sys.stderr)
        data = _fetch(build_query(meta["bbox"]["lonlat"]))
        print("fetched tram lines from Overpass", file=sys.stderr)
    else:
        data = json.loads(args.in_file.read_text(encoding="utf-8"))

    from pyproj import Transformer

    from stations_osm import to_world
    transformer = Transformer.from_crs("EPSG:4326", "EPSG:2056", always_xy=True)
    origin = meta["origin"]

    def project(lon, lat):
        return to_world(lon, lat, origin, transformer)

    _stats["breaks"] = 0
    relations, ways, nodes = parse_overpass(data, project)
    lines = build_lines(relations, ways, nodes, world_frame(meta))

    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps({"format": "TRL1", "lines": lines}, indent=1) + "\n", encoding="utf-8")
    print(f"{len(relations)} relations, {len(lines)} lines kept ({_stats['dropped']} variants dropped), "
          f"{_stats['skipped']} lines skipped, {_stats['breaks']} breaks -> {args.out}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
