"""#1161: retrofit water levels into an existing world file after the terrain gained DGM1 on the German side.

Not a rebuild (a CI runner has no OSM extract, and `osm.py build` would drag in every OSM edit since the last stand,
see cap_ridges.py): every water entry whose level is exactly 0.0 -- the fallback for no measured terrain -- is
measured again with world_water.level on its own rings; nothing else in the file changes except one source line.
Idempotent.

    python relevel_water.py --world ../data/world_hochrhein.json --mmh ../data/terrain_hochrhein.mmh
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

import shapely

import mmh
import world_water


def relevel(world: dict, hdr: dict, heights) -> list[int]:
    """Level every water entry at exactly 0.0 from the terrain where it has data; returns the changed indices."""
    changed = []
    for i, w in enumerate(world["water"]):
        if w["level"] != 0.0:
            continue
        lv = world_water.level(shapely.Polygon(w["rings"][0], w["rings"][1:]), hdr, heights)
        if lv is None or lv == 0.0:
            continue
        w["level"] = lv
        changed.append(i)
    return changed


def add_source(world: dict) -> None:
    src = world["sources"]
    if world_water.LGL_LEVEL_SOURCE in src:
        return
    at = src.index(world_water.SWISS_LEVEL_SOURCE) + 1 if world_water.SWISS_LEVEL_SOURCE in src else len(src)
    src.insert(at, world_water.LGL_LEVEL_SOURCE)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--world", required=True, type=Path, help="the world json to patch in place")
    ap.add_argument("--mmh", required=True, type=Path, help="the terrain with DGM1")
    a = ap.parse_args(argv)
    hdr, heights = mmh.read_mmh(a.mmh)
    world = json.loads(a.world.read_text(encoding="utf-8"))
    changed = relevel(world, hdr, heights)
    if changed:
        add_source(world)
    a.world.write_text(json.dumps(world, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"relevel_water: {len(changed)} water entries: " + ", ".join(
        f"{world['water'][i]['name'] or '-'} {world['water'][i]['level']}" for i in changed))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
