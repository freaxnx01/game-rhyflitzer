"""#388: the paved track the Königsweg runs into, kept as a #127 trail and merged into the committed world.

The Königsweg ends at a dead end 20 m past the rail deck, so #120 keeps its ground and the road cannot dip under the
deck. The track w56451841 goes on from that end (clipped where the world's roads end), so with it in the world the road
is no dead end any more. A CI runner has no Hochrhein extract, so the trail comes from a committed OSM excerpt and this
step merges it in, idempotent, like road_profiles.py:

    python world_trails.py --world ../data/world_hochrhein.json --osm koenigsweg_trail.osm --anchors anchors.json

Licence: data (c) OpenStreetMap contributors, ODbL. The world file is a derivative database.
"""
from __future__ import annotations

import argparse
import json
import math
from pathlib import Path

import shapely

import anchors
import geo
import osm_read
import world_roads


def trail_roads(world: dict, osm_path: Path, spec: dict) -> tuple[list, list]:
    """The excerpt's trail roads (world_roads rules, #127), clipped to the committed roads' extent, and its junctions."""
    frame = geo.Frame(world["origin"]["lat"], world["origin"]["lon"])
    data = osm_read.read(Path(osm_path), frame)
    xs = [p[0] for r in world["roads"] for p in r["pts"]]
    zs = [p[1] for r in world["roads"] for p in r["pts"]]
    clip = shapely.box(min(xs), min(zs), max(xs), max(zs))
    roads, junctions = world_roads.build(data.ways, data.nodes, data.way_nodes, clip, trail_ids=anchors.trail_ids(spec))
    return [r for r in roads if r.get("trail")], junctions


def merge(world: dict, roads: list, junctions: list) -> tuple[int, int]:
    """Append the trail roads whose (id, pts) the world lacks, and the junctions not within 0.5 m of an existing one."""
    have = {(r["id"], tuple(tuple(p) for p in r["pts"])) for r in world["roads"]}
    n = 0
    for r in roads:
        key = (r["id"], tuple(tuple(p) for p in r["pts"]))
        if key not in have:
            have.add(key)
            world["roads"].append(r)
            n += 1
    m = 0
    for j in junctions:
        if any(math.dist(j[:2], e[:2]) < 0.5 for e in world["junctions"]):
            continue
        world["junctions"].append(j)
        m += 1
    return n, m


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--world", required=True, type=Path, help="the world json to patch in place")
    ap.add_argument("--osm", required=True, type=Path, help="the OSM excerpt holding the trail ways")
    ap.add_argument("--anchors", required=True, type=Path, help="the anchors json (its trails key lists the ways)")
    a = ap.parse_args(argv)
    world = json.loads(a.world.read_text(encoding="utf-8"))
    roads, junctions = trail_roads(world, a.osm, anchors.load(a.anchors))
    n, m = merge(world, roads, junctions)
    a.world.write_text(json.dumps(world, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"world_trails: +{n} roads, +{m} junctions")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
