#!/usr/bin/env python3
"""#1789, one-off: re-match the bridge roads of the committed Zürich PoC tiles against the swissTLM3D extract.

    python pipeline/tiles_tlm.py --tiles poc/webgpu-zuerich/data --out "$(mktemp -d)/tlm.json"

Reads every tile's bridge roads, runs world_tlm.apply over them as one world (origin and base from the tiles'
index.json) and writes the roads whose profile the current matcher reads differently than the tiles carry it:

    {"<road id>@<first x>,<first z>": {"tlm": [[t, y], ...], "tlmUnder": [[x, z, y, kind], ...]}}

poc/webgpu-zuerich/tools/rebridge-tiles.mjs then re-resolves and re-bakes those decks into the tiles. A full rebuild
of the frame does not need this: it reads the world and matches it with the same world_tlm.
Data: swissTLM3D (c) swisstopo, Open Government Data.
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import tlm_structures
import world_tlm


def road_key(road: dict) -> str:
    """A bridge road's id and where it starts, to a decimetre -- one OSM way can be more than one bridge piece."""
    return f'{road.get("origId", road["id"])}@{round(road["pts"][0][0], 1)},{round(road["pts"][0][1], 1)}'


def bridge_roads(tiles: Path) -> list:
    """Every bridge road of the tiles, each once (a bridge road goes to one tile whole, see zuerich-tile-cut.js)."""
    roads, seen = [], set()
    for path in sorted((tiles / "tiles").glob("*.json")):
        for road in json.loads(path.read_text(encoding="utf-8")).get("roads", []):
            if not road.get("bridge") or len(road["pts"]) < 2:
                continue
            key = road_key(road)
            if key in seen:
                raise SystemExit(f"tiles_tlm: {key} is in more than one tile")
            seen.add(key)
            roads.append(road)
    return roads


def rematched(tiles: Path, doc: dict) -> dict:
    """{road key: {tlm, tlmUnder}} of the bridge roads the matcher now reads differently than the tiles carry them."""
    index = json.loads((tiles / "index.json").read_text(encoding="utf-8"))
    roads = bridge_roads(tiles)
    before = {road_key(r): (r.get("tlm"), r.get("tlmUnder")) for r in roads}
    world = {"format": "MMW1", "origin": index["origin"], "sources": [], "railBridges": [], "roads": roads,
             "anchors": {"landmarks": {}}}
    world_tlm.apply(world, doc, index["base"])
    lost = [road_key(r) for r in roads if before[road_key(r)][0] and not r.get("tlm")]
    if lost:
        raise SystemExit(f"tiles_tlm: {len(lost)} decks lose their profile, which this patch cannot carry: {lost}")
    changed = {road_key(r): {"tlm": r.get("tlm"), "tlmUnder": r.get("tlmUnder", [])} for r in roads
               if (r.get("tlm"), r.get("tlmUnder")) != before[road_key(r)]}
    print(f"tiles_tlm: {len(changed)} of {len(roads)} bridge roads change: {sorted(changed)}", file=sys.stderr)
    return changed


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--tiles", required=True, type=Path, help="the tile directory (index.json and tiles/)")
    ap.add_argument("--out", required=True, type=Path, help="where to write the changed profiles")
    ap.add_argument("--structures", type=Path, default=tlm_structures.DEFAULT)
    a = ap.parse_args(argv)
    doc = tlm_structures.load(a.structures)
    if doc is None:
        print(f"tiles_tlm: {a.structures} not found", file=sys.stderr)
        return 2
    a.out.write_text(json.dumps(rematched(a.tiles, doc), ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
