#!/usr/bin/env python3
"""#2680: where an AV sidewalk / traffic island polygon (#1634, av_walks.py) overlaps a square (#1719, squares_osm.py),
the square wins. Patches the committed Zürich tiles in place: each tile's `walks` are cut by the rings of the tile's
own `squares` (holes respected, so a walk stays inside a square's hole), and a piece under MIN_AREA is dropped. Both
keys are already clipped to the tile's box, so a tile's own squares are every square that can touch its walks (a
neighbour's square only reaches the tile through its own, clipped, copy). Safe to run again: it only ever removes
walk area. Run it after `tile-walks.mjs` and `tile-squares.mjs`.

    python walks_clip_squares.py --tiles ../poc/webgpu-zuerich/data/tiles
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

import shapely

MIN_AREA = 0.5   # m2: a piece left under this is dropped


def _polygon(record) -> shapely.Geometry:
    return shapely.make_valid(shapely.Polygon(record["ring"], record["holes"]))


def _parts(geom) -> list:
    if geom.is_empty:
        return []
    if isinstance(geom, shapely.Polygon):
        return [geom]
    return [g for g in getattr(geom, "geoms", []) if isinstance(g, shapely.Polygon) and not g.is_empty]


def _open(coords) -> list[list[float]]:
    points = [[round(x, 2), round(z, 2)] for x, z in coords]
    return points[:-1] if len(points) > 1 and points[0] == points[-1] else points


def clip_walks(walks: list[dict], squares: list[dict]) -> list[dict]:
    """`walks` minus every square (ring minus holes): a walk no square touches comes back as it was, a piece left
    under MIN_AREA is dropped, a walk cut in several pieces becomes one record per piece (`id.0`, `id.1`, ...)."""
    if not squares:
        return list(walks)
    covered = shapely.union_all([_polygon(square) for square in squares])
    out = []
    for walk in walks:
        polygon = _polygon(walk)
        if not polygon.intersects(covered):
            out.append(walk)
            continue
        parts = [part for part in _parts(polygon.difference(covered)) if part.area >= MIN_AREA]
        for index, part in enumerate(parts):
            walk_id = walk["id"] if len(parts) == 1 else f"{walk['id']}.{index}"
            out.append({**walk, "id": walk_id, "ring": _open(part.exterior.coords),
                        "holes": [_open(ring.coords) for ring in part.interiors]})
    return out


def patch_tiles(directory: Path) -> dict:
    """Clips every tile JSON in `directory`; returns `{"tiles", "walks"}`: tiles carrying walks afterwards and their
    total record count. A tile left without walks loses the key."""
    tiles = 0
    total = 0
    for file in sorted(Path(directory).glob("*.json")):
        tile = json.loads(file.read_text())
        if tile.get("walks") and tile.get("squares"):
            walks = clip_walks(tile["walks"], tile["squares"])
            if walks:
                tile["walks"] = walks
            else:
                del tile["walks"]
            file.write_text(json.dumps(tile, separators=(",", ":"), ensure_ascii=False))
        if tile.get("walks"):
            tiles += 1
            total += len(tile["walks"])
    return {"tiles": tiles, "walks": total}


def main(argv=None) -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--tiles", required=True, type=Path)
    args = parser.parse_args(argv)
    result = patch_tiles(args.tiles)
    print(f"{result['tiles']} tiles with walks, {result['walks']} walks")


if __name__ == "__main__":
    main()
