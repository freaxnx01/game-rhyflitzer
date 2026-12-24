#!/usr/bin/env python3
"""#2445 (part 4/5 of #2439): harmonise the baked ground colour maps along the shared tile edges.

The bake (pipeline/aerial_bake.py) works per tile, so two neighbours can wear a tone step where they meet: each tile
fits its own Otsu shadow threshold over its own survey years, and a building that crosses an edge exists in one tile's
footprints only, so the neighbour treats its ground as open. Per shared edge the harmoniser takes the mean colour of
both sides' outer strip, computes the per-channel gain that brings each side to the mean of the two (clamped to
GAIN_MIN..GAIN_MAX, so a roof caught in one side's strip cannot swing a whole border), and applies it to that side's
own border band, fading to 1 over FADE texels (31 m); a corner multiplies both gains. It rewrites
`tiles/<id>.gc.webp` in place (lossy again at quality 80, as the bake wrote it) and reports the largest strip-mean
difference the edges still show.

    python3 pipeline/ground_edges.py --tiles poc/webgpu-zuerich/data/tiles --index poc/webgpu-zuerich/data/index.json

Run it after the bake, never before it: it is the bake's last step in practice, and running it twice changes nothing
beyond rounding (the strips already agree).

Licences (attribution required in the game credits):
    SWISSIMAGE: (c) swisstopo
"""
from __future__ import annotations

import argparse
import json
import sys
import warnings
from pathlib import Path

import numpy as np
import rasterio
from rasterio.errors import NotGeoreferencedWarning

# The maps are plain texel grids on purpose -- `index.json` carries the grid, the page samples by world position.
warnings.filterwarnings("ignore", category=NotGeoreferencedWarning)

STRIP = 4                     # the outer texels each side's strip mean is taken over
FADE = 32                     # texels over which a gain fades back to 1 (31 m)
GAIN_MIN, GAIN_MAX = 0.8, 1.25
QUALITY = 80                  # the colour maps' WebP quality, as the bake writes it
SIDES = ("W", "E", "N", "S")


def tile_id(i: int, j: int) -> str:
    return f"{i}_{j}"


def load_map(path: Path) -> np.ndarray:
    """One tile's colour map as the page reads it: uint8 (3, H, W)."""
    with rasterio.open(path) as ds:
        colour = ds.read()
    if colour.shape[0] != 3:
        raise ValueError(f"{path}: a ground colour map has {colour.shape[0]} bands, not 3")
    return colour


def save_map(path: Path, colour: np.ndarray) -> None:
    """One map file, no sidecar and no world file: the page reads the texels, the grid is in `index.json`."""
    bands, height, width = colour.shape
    with rasterio.Env(GDAL_PAM_ENABLED="NO"):
        with rasterio.open(path, "w", driver="WEBP", width=width, height=height, count=bands,
                           dtype="uint8", QUALITY=QUALITY) as ds:
            ds.write(colour)


def strip_mean(colour: np.ndarray, side: str) -> np.ndarray:
    """The per-channel mean of the outer STRIP texels along one side: the colour that side's edge wears."""
    band = {"W": colour[:, :, :STRIP], "E": colour[:, :, -STRIP:],
            "N": colour[:, :STRIP, :], "S": colour[:, -STRIP:, :]}[side]
    return band.astype(np.float64).mean(axis=(1, 2))


def shared_edges(grid: dict) -> list[tuple[str, str, str, str]]:
    """(id_a, side_a, id_b, side_b) for every pair of neighbouring tiles, west and north first.

    A tile's east side meets its eastern neighbour's west one; its south side (row 511, world z grown) meets the
    southern neighbour's north one.
    """
    out = []
    for j in range(grid["rows"]):
        for i in range(grid["cols"]):
            if i + 1 < grid["cols"]:
                out.append((tile_id(i, j), "E", tile_id(i + 1, j), "W"))
            if j + 1 < grid["rows"]:
                out.append((tile_id(i, j), "S", tile_id(i, j + 1), "N"))
    return out


def gains_for(maps: dict, grid: dict) -> dict:
    """Per tile and side, the per-channel gain that brings its strip mean to the mean of the two sides.

    Clamped to GAIN_MIN..GAIN_MAX. A side without a mapped neighbour (none baked, or the frame's edge) keeps 1: an
    edge only one side shows is not a seam.
    """
    gains = {id_: {side: np.ones(3) for side in SIDES} for id_ in maps}
    for a, side_a, b, side_b in shared_edges(grid):
        if a not in maps or b not in maps:
            continue
        target = (strip_mean(maps[a], side_a) + strip_mean(maps[b], side_b)) / 2.0
        for id_, side in ((a, side_a), (b, side_b)):
            own = strip_mean(maps[id_], side)
            gains[id_][side] = np.clip(np.divide(target, own, out=np.ones(3), where=own > 0), GAIN_MIN, GAIN_MAX)
    return gains


def _axis_multiplier(size: int, side: str, gain: np.ndarray) -> np.ndarray:
    """(3, size): the per-channel multiplier one axis' border band takes, 1 beyond the fade.

    The texel on the edge takes the whole gain, the FADE-th texel in none (the bake's texel centres sit on the box
    edges, so the edge texel is the one both sides share).
    """
    k = np.arange(FADE)                                    # the band texels' distance from the edge texel
    fade = np.clip(1.0 - (k if side in ("W", "N") else FADE - 1 - k) / FADE, 0.0, 1.0)
    band = 1.0 + (gain[:, None] - 1.0) * fade[None, :]
    out = np.ones((3, size))
    if side in ("W", "N"):
        out[:, :FADE] = band
    else:
        out[:, size - FADE:] = band
    return out


def apply_gains(colour: np.ndarray, tile_gains: dict) -> np.ndarray:
    """The map with its border bands scaled: the east/west gains over the columns, the north/south ones over the
    rows, a corner taking both, and everything past the fades keeping its own colour."""
    height, width = colour.shape[1:]
    out = colour.astype(np.float64)
    for side in ("W", "E"):
        out *= _axis_multiplier(width, side, tile_gains[side])[:, None, :]
    for side in ("N", "S"):
        out *= _axis_multiplier(height, side, tile_gains[side])[:, :, None]
    return np.clip(np.rint(out), 0, 255).astype(np.uint8)


def largest_remaining(maps: dict, grid: dict) -> float:
    """The largest strip-mean difference (in levels) the shared edges still show, over the channels."""
    largest = 0.0
    for a, side_a, b, side_b in shared_edges(grid):
        if a not in maps or b not in maps:
            continue
        largest = max(largest, float(np.abs(strip_mean(maps[a], side_a) - strip_mean(maps[b], side_b)).max()))
    return largest


def harmonise(tiles_dir: Path, grid: dict) -> dict:
    """Harmonise every baked colour map of the grid along its shared edges, in place.

    Reads each `tiles_dir/<i>_<j>.gc.webp` that exists, computes the edge gains, rewrites the maps that change and
    returns `{"tiles", "edges", "largest", "rewritten"}`: how many maps it read, how many shared edges both sides
    show, the largest strip-mean difference (levels) those edges still stand at -- the clamp can leave one -- and how
    many files it rewrote.
    """
    tiles_dir = Path(tiles_dir)
    maps = {}
    for j in range(grid["rows"]):
        for i in range(grid["cols"]):
            path = tiles_dir / f"{tile_id(i, j)}.gc.webp"
            if path.exists():
                maps[tile_id(i, j)] = load_map(path)
    gains = gains_for(maps, grid)
    edges = sum(1 for a, _, b, _ in shared_edges(grid) if a in maps and b in maps)
    harmonised, rewritten = {}, 0
    for id_, colour in maps.items():
        harmonised[id_] = apply_gains(colour, gains[id_])
        if not np.array_equal(harmonised[id_], colour):
            save_map(tiles_dir / f"{id_}.gc.webp", harmonised[id_])
            rewritten += 1
    return {"tiles": len(maps), "edges": edges, "largest": largest_remaining(harmonised, grid),
            "rewritten": rewritten}


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--tiles", required=True, type=Path,
                        help="the tile directory with the <id>.gc.webp maps, rewritten in place")
    parser.add_argument("--index", required=True, type=Path, help="data/index.json (the tile grid)")
    args = parser.parse_args(argv)
    grid = json.loads(args.index.read_text(encoding="utf-8"))["tile"]
    report = harmonise(args.tiles, grid)
    print(json.dumps(report))
    print(f"{report['tiles']} maps, {report['edges']} shared edges, largest remaining difference "
          f"{report['largest']:.1f} levels, {report['rewritten']} files rewritten", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())