"""#2783: the lane network of the Zürich PoC frame -> data/lanes.json (LAN1) and data/lanes-report.json.

Reads the OSM cut of the frame (ways, stop and give-way signs, turn restrictions), the signal sets of data/traffic.json (#1578), the
street underpasses of data/underpasses.json and -- only to check the lanes against what the game draws -- world.json (roads, buildings).
The rules are in `lanes_net.py`. --carriageways (#2808) lays the motorways where data/carriageways.json has them, each as wide as
its lanes; --world then has to be the world carriageways.py applied the same file to.

    python pipeline/lanes_osm.py --pbf build/cut.osm.pbf --meta build/meta.json --world build/world.json \\
        --carriageways poc/webgpu-zuerich/data/carriageways.json --data poc/webgpu-zuerich/data --out poc/webgpu-zuerich/data/lanes.json --report poc/webgpu-zuerich/data/lanes-report.json
"""
from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

import carriageways as C
import lanes_net as N
from stations_osm import to_world

CAR_CLASSES = set(N.CLASS_CODE)


def read(pbf: Path, meta: dict):
    """The car-relevant ways (any `highway` the lane rules know), the signs and the restriction relations, in world metres."""
    import osmium
    from pyproj import Transformer

    transformer = Transformer.from_crs("EPSG:4326", "EPSG:2056", always_xy=True)
    origin = meta["origin"]
    ways, signs, relations = [], [], []
    processor = osmium.FileProcessor(str(pbf)).with_locations().with_filter(osmium.filter.KeyFilter("highway", "type"))
    for obj in processor:
        tags = dict(obj.tags)
        if obj.is_node():
            if tags.get("highway") in ("stop", "give_way"):
                x, z = to_world(obj.lon, obj.lat, origin, transformer)
                signs.append({"id": obj.id, "x": x, "z": z, "kind": tags["highway"], "direction": tags.get("direction")})
        elif obj.is_way():
            if tags.get("highway") not in CAR_CLASSES:
                continue
            pts = [to_world(n.location.lon, n.location.lat, origin, transformer) if n.location.valid() else None for n in obj.nodes]
            refs = [n.ref for n in obj.nodes]
            run_refs, run_pts = [], []
            # a node without a location (outside the cut) ends the way there: split into the runs that have positions
            for ref, p in zip(refs, pts):
                if p is None:
                    if len(run_pts) >= 2:
                        ways.append({"id": obj.id, "refs": run_refs, "pts": run_pts, "tags": tags})
                    run_refs, run_pts = [], []
                else:
                    run_refs.append(ref)
                    run_pts.append(list(p))
            if len(run_pts) >= 2:
                ways.append({"id": obj.id, "refs": run_refs, "pts": run_pts, "tags": tags})
        elif obj.is_relation() and tags.get("type") == "restriction":
            relations.append({"id": obj.id, "tags": tags,
                              "members": [{"type": m.type, "ref": m.ref, "role": m.role} for m in obj.members]})
    return ways, signs, relations


def drawn_roads(world: dict):
    """What the page draws as carriageway: the roads of world.json buffered by half their width (ground and bridge decks apart)."""
    import shapely
    from shapely.ops import unary_union

    ground, bridge = [], []
    for road in world["roads"]:
        if road["cls"] in ("footway", "path", "steps", "cycleway") and not road.get("bridge"):
            continue
        if len(road["pts"]) < 2:
            continue
        line = shapely.LineString(road["pts"]).buffer(road["w"] / 2 + 0.6, cap_style="round")
        (bridge if road.get("bridge") else ground).append(line)
    # a lane is checked against every drawn carriageway: the deck of a bridge the data files as a road at ground level is still a road
    return {"all": unary_union(ground + bridge) if ground or bridge else None}


def building_polygons(world: dict):
    import shapely
    polys = []
    for b in world["buildings"]:
        ring = b.get("ring")
        if ring and len(ring) >= 3:
            poly = shapely.Polygon(ring)
            polys.append(poly if poly.is_valid else poly.buffer(0))
    return polys


def underpass_lines(data: Path):
    path = data / "underpasses.json"
    if not path.exists():
        return []
    doc = json.loads(path.read_text(encoding="utf-8"))
    return [t["pts"] for t in doc.get("tunnels", []) if t.get("kind") == "road"]


def report_of(net, doc, lane_id, seconds):
    stats = net["stats"]
    viol = {}
    for kind, ident, spot, length in net["violations"]:
        viol.setdefault(kind, []).append({"at": list(spot), "length": length,
                                           "lane": lane_id.get(ident) if isinstance(ident, int) else None,
                                           "movement": list(ident) if isinstance(ident, tuple) else None})
    return {
        "format": "LNR1",
        "counts": {"lanes": doc["lanes"], "edges": len(doc["edges"]), "junctions": len(doc["junctions"]),
                   "movements": len(doc["moves"]) // 2, "conflicts": len(doc["conflicts"]), "signalGroups": len(doc["sigs"])},
        "restrictions": net["restrictions"],
        "stats": {k: (dict(v) if isinstance(v, dict) else v) for k, v in stats.items() if k != "closedWays"},
        "violationCounts": {kind: len(items) for kind, items in viol.items()},
        "violations": {kind: sorted(items, key=lambda i: -i["length"])[:200] for kind, items in viol.items()},
        "bakeSeconds": round(seconds, 1),
    }


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--pbf", required=True, type=Path)
    parser.add_argument("--meta", required=True, type=Path)
    parser.add_argument("--data", required=True, type=Path, help="the PoC data dir: index.json (frame), traffic.json, underpasses.json")
    parser.add_argument("--world", type=Path, help="world.json: the drawn roads and buildings the lanes are checked against")
    parser.add_argument("--carriageways", type=Path, help="data/carriageways.json: where the motorways lie and how wide they are")
    parser.add_argument("--out", required=True, type=Path)
    parser.add_argument("--report", type=Path)
    args = parser.parse_args(argv)
    started = time.time()
    meta = json.loads(args.meta.read_text(encoding="utf-8"))
    frame = json.loads((args.data / "index.json").read_text(encoding="utf-8"))["frame"]
    traffic_file = args.data / "traffic.json"
    signals = json.loads(traffic_file.read_text(encoding="utf-8")) if traffic_file.exists() else None
    ways, signs, relations = read(args.pbf, meta)
    if args.carriageways:
        ways = C.apply_to_ways(ways, json.loads(args.carriageways.read_text(encoding="utf-8")))
    drawn = buildings = None
    if args.world:
        world = json.loads(args.world.read_text(encoding="utf-8"))
        drawn, buildings = drawn_roads(world), building_polygons(world)
        del world
    net = N.build(ways, relations, signals, signs, frame, drawn, buildings, underpass_lines(args.data))
    doc, lane_id = N.encode(net)
    args.out.write_text(json.dumps(doc, separators=(",", ":")) + "\n", encoding="utf-8")
    report = report_of(net, doc, lane_id, time.time() - started)
    if args.report:
        args.report.write_text(json.dumps(report, separators=(",", ":")) + "\n", encoding="utf-8")
    print(json.dumps(report["counts"]), json.dumps(report["restrictions"]), json.dumps(report["violationCounts"]),
          f"-> {args.out} ({args.out.stat().st_size} bytes)", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
