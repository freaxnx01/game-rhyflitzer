#!/usr/bin/env python3
"""#2445: harmonise the shared edges of the baked tile ground colour maps, once, in the data.

The per-tile Otsu shadow threshold of the bake (pipeline/aerial_bake.py) leaves a residual tone step of a few levels at
a shared edge, and a building that crosses an edge exists in one tile's footprints only, so the neighbour treats its
ground as open. Rather than paying for the seams per fragment in the shader (border-band neighbour samples or one
frame-wide atlas), this runs after the bake: for each shared edge it takes the mean colour of both tiles' outer strip,
computes the per-channel gain that brings each side to the mean of the two, clamps it (a roof colour in one tile's strip
must not recolour the other side outright), and fades it out over a border band, corners multiplying both gains. It
rewrites `tiles/<i>_<j>.gc.webp` in place (quality 90, see QUALITY) and reports the largest remaining edge difference.

    python pipeline/ground_edges.py --tiles poc/webgpu-zuerich/data/tiles --index poc/webgpu-zuerich/data/index.json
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

warnings.filterwarnings("ignore", category=NotGeoreferencedWarning)

STRIP = 4                 # outer texels each edge's mean colour is measured on
FADE = 32                 # texels over which the gain fades back to 1 (31 m at the bake's pitch)
CLAMP = (0.8, 1.25)       # the gain's band: a building crossing the edge must not recolour the neighbour outright
# The spec's quality 80 (the bake's own) leaves one busy edge at 2.07 levels after the lossy re-encode (the acceptance
# asks for at most 2); at 90 the largest remaining difference is 1.88 levels and the whole map set stays at 15.7 MB of
# the 20 MB the ground-maps test budgets (tests/poc-zuerich-ground-maps.test.mjs).
QUALITY = 90

NEIGHBOURS = (("east", (1, 0)), ("west", (-1, 0)), ("south", (0, 1)), ("north", (0, -1)))
OPPOSITE = {"east": "west", "west": "east", "north": "south", "south": "north"}


def _read_map(path: Path) -> np.ndarray:
    with rasterio.open(path) as ds:
        return ds.read()


def _write_map(path: Path, data: np.ndarray, quality: int = QUALITY) -> None:
    """One map file, no sidecar and no world file: the page reads the texels, the grid is in `index.json`."""
    bands, height, width = data.shape
    with rasterio.Env(GDAL_PAM_ENABLED="NO"):
        with rasterio.open(path, "w", driver="WEBP", width=width, height=height, count=bands,
                           dtype="uint8", QUALITY=quality) as ds:
            ds.write(data)


def _strip(data: np.ndarray, edge: str, strip: int = STRIP) -> np.ndarray:
    """The outer `strip` texels of `data` (3, H, W) on `edge`; row 0 is the north (smallest z) edge."""
    if edge == "east":
        return data[:, :, data.shape[2] - strip:]
    if edge == "west":
        return data[:, :, :strip]
    if edge == "north":
        return data[:, :strip, :]
    return data[:, data.shape[1] - strip:, :]


def _strip_mean(data: np.ndarray, edge: str) -> np.ndarray:
    return _strip(data, edge).astype(np.float64).mean(axis=(1, 2))


def _edge_gains(data: dict, grid: dict) -> dict:
    """Every tile's per-channel gain per shared edge, from the state as the bake left it (read before any is applied)."""
    gains: dict = {}
    for (i, j), own in data.items():
        if not 0 <= i < grid["cols"] or not 0 <= j < grid["rows"]:
            continue
        for edge, (di, dj) in NEIGHBOURS:
            neighbour = data.get((i + di, j + dj))
            if neighbour is None:
                continue
            own_mean = _strip_mean(own, edge)
            other_mean = _strip_mean(neighbour, OPPOSITE[edge])
            gain = np.divide((own_mean + other_mean) / 2.0, own_mean, out=np.ones(3), where=own_mean > 0)
            gains.setdefault((i, j), {})[edge] = np.clip(gain, *CLAMP)
    return gains


def _fade_weights(count: int) -> np.ndarray:
    """w(d) at the texel `d` steps from the edge: 1 over the measured strip, fading to 0 at FADE steps in."""
    d = np.arange(count)
    return np.where(d < STRIP, 1.0, np.maximum(0.0, (FADE - d) / (FADE - STRIP)))


def _apply_edge(data: np.ndarray, edge: str, gain: np.ndarray) -> None:
    """The gain applied to the tile's own border band on `edge`, fading to 1 over FADE texels, rounded to uint8."""
    along_x = edge in ("east", "west")
    n = min(FADE, data.shape[2] if along_x else data.shape[1])
    weights = _fade_weights(n)
    if edge in ("east", "south"):          # index 0 of the band is the texel nearest the edge
        weights = weights[::-1]
    mult = 1.0 + (gain[:, None] - 1.0) * weights[None, :]          # (3, n)
    if edge == "west":
        band, scaled = data[:, :, :n], (slice(None), slice(None), slice(0, n))
    elif edge == "east":
        band, scaled = data[:, :, -n:], (slice(None), slice(None), slice(data.shape[2] - n, None))
    elif edge == "north":
        band, scaled = data[:, :n, :], (slice(None), slice(0, n), slice(None))
    else:
        band, scaled = data[:, -n:, :], (slice(None), slice(data.shape[1] - n, None), slice(None))
    product = band.astype(np.float64) * (mult[:, None, :] if along_x else mult[:, :, None])
    data[scaled] = np.clip(np.rint(product), 0, 255).astype(np.uint8)


def harmonise_arrays(data: dict, grid: dict) -> dict:
    """The gains of every shared edge applied to the maps in `data` {(i, j): uint8 (3, H, W)}, in place; the report."""
    gains = _edge_gains(data, grid)
    for (i, j), edges in gains.items():
        for edge, gain in edges.items():
            _apply_edge(data[(i, j)], edge, gain)
    return _report(data, grid)


def _report(data: dict, grid: dict) -> dict:
    """The largest strip-mean difference any shared edge still carries, in levels."""
    largest, edges = 0.0, 0
    for (i, j), own in data.items():
        for edge, (di, dj) in NEIGHBOURS:
            if edge not in ("east", "south"):
                continue
            neighbour = data.get((i + di, j + dj))
            if neighbour is None:
                continue
            edges += 1
            largest = max(largest, float(np.abs(
                _strip_mean(own, edge) - _strip_mean(neighbour, OPPOSITE[edge])).max()))
    return {"edges": edges, "largest": round(largest, 2)}


def harmonise(tiles_dir, grid: dict) -> dict:
    """Every baked map of `tiles_dir` harmonised with its neighbours and rewritten in place; the report."""
    tiles_dir = Path(tiles_dir)
    data = {}
    for j in range(grid["rows"]):
        for i in range(grid["cols"]):
            path = tiles_dir / f"{i}_{j}.gc.webp"
            if path.exists():
                data[(i, j)] = _read_map(path)
    report = harmonise_arrays(data, grid)
    for (i, j), value in data.items():
        _write_map(tiles_dir / f"{i}_{j}.gc.webp", value)
    return report


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--tiles", required=True, type=Path, help="the tile directory of the baked .gc.webp maps")
    parser.add_argument("--index", required=True, type=Path, help="data/index.json (the tile grid)")
    args = parser.parse_args(argv)
    index = json.loads(args.index.read_text(encoding="utf-8"))
    report = harmonise(args.tiles, index["tile"])
    print(json.dumps(report))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
