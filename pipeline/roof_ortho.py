#!/usr/bin/env python3
"""#1338: roof colours of a generated world, sampled from the swisstopo SWISSIMAGE orthophoto.

A building the OSM data gives no `roof:colour` / `roof:material` for (`world_buildings.colours`, #1316) draws its roof
from the palette, which never matches the real house. This step takes the median colour of the aerial photo inside the
footprint instead and writes it to the same `rc` field, so the client needs no change at all.

Only `rc` is filled, never overwritten: an OSM tag always wins. The photo is decoration -- a download or raster failure
leaves the world exactly as it was and the build goes on.

    SWISSIMAGE (c) swisstopo, Open Government Data, attribution required (the world's `sources` gains SOURCE below).
"""
from __future__ import annotations

import sys
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import rasterio
import requests
import shapely

import frame as frame_mod
import terrain

COLLECTION = "ch.swisstopo.swissimage-dop10"
GSD = 2.0                  # m per pixel: ~1 MB per km2, plenty for a footprint median
MIN_PIXELS = 4             # fewer pixels than this is not a colour, it is noise
SHRINK = 1.0               # m the footprint comes in by, so the eaves and the wall shadow stay out of the sample
SOURCE = "Roof colours: SWISSIMAGE © swisstopo"


def log(msg: str) -> None:
    print(msg, file=sys.stderr, flush=True)


@dataclass(frozen=True)
class Mosaic:
    """One RGB image over an LV95 rectangle. `e0` is its west edge, `n1` its north edge, `res` metres per pixel."""

    img: np.ndarray        # (rows, cols, 3) uint8; zeros where no tile covered the ground
    e0: float
    n1: float
    res: float


def fetch_tiles(lonlat_bbox, cache: Path) -> list[Path]:
    """The SWISSIMAGE GeoTIFF tiles covering a lon/lat box, downloaded into `cache`/swissimage (pruned by region.py)."""
    return terrain.swiss_tiles(lonlat_bbox, Path(cache) / "swissimage", gsd=GSD, collection=COLLECTION)


def mosaic(paths: list[Path], rect: tuple[float, float, float, float], res: float = GSD) -> Mosaic:
    """The tiles pasted into one RGB image over the LV95 rectangle (e0, n0, e1, n1); zeros where no tile reaches."""
    e0, n0, e1, n1 = rect
    rows, cols = int(round((n1 - n0) / res)), int(round((e1 - e0) / res))
    img = np.zeros((rows, cols, 3), np.uint8)
    for path in paths:
        with rasterio.open(path) as ds:
            band = np.moveaxis(ds.read([1, 2, 3]), 0, -1)
            c0, r0 = int(round((ds.bounds.left - e0) / res)), int(round((n1 - ds.bounds.top) / res))
        cs, rs = max(0, c0), max(0, r0)                                        # the window of the mosaic the tile fills
        ce, re = min(cols, c0 + band.shape[1]), min(rows, r0 + band.shape[0])
        if ce <= cs or re <= rs:
            continue
        img[rs:re, cs:ce] = band[rs - r0:re - r0, cs - c0:ce - c0]
    return Mosaic(img, float(e0), float(n1), float(res))


def _pixel_centres(mos: Mosaic, bounds) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """The (rows, cols, centre E, centre N) window of the mosaic covering an LV95 bounds box, clipped to the image."""
    e0, n0, e1, n1 = bounds
    rows, cols = mos.img.shape[:2]
    c_from, c_to = max(0, int((e0 - mos.e0) / mos.res)), min(cols, int((e1 - mos.e0) / mos.res) + 1)
    r_from, r_to = max(0, int((mos.n1 - n1) / mos.res)), min(rows, int((mos.n1 - n0) / mos.res) + 1)
    if c_to <= c_from or r_to <= r_from:
        return np.empty((0,), int), np.empty((0,), int), np.empty((0,), float)
    rr, cc = np.meshgrid(np.arange(r_from, r_to), np.arange(c_from, c_to), indexing="ij")
    rr, cc = rr.ravel(), cc.ravel()
    return rr, cc, np.stack([mos.e0 + (cc + 0.5) * mos.res, mos.n1 - (rr + 0.5) * mos.res])


def roof_colour(ring_lv95, mos: Mosaic) -> str | None:
    """'#rrggbb', the per-channel median of the photo inside the footprint shrunk by SHRINK; None when too small or no data."""
    inner = shapely.Polygon(ring_lv95).buffer(-SHRINK)
    if inner.is_empty:
        return None
    rr, cc, centres = _pixel_centres(mos, inner.bounds)
    if not len(rr):
        return None
    inside = shapely.contains_xy(inner, centres[0], centres[1])
    px = mos.img[rr[inside], cc[inside]]
    px = px[px.any(axis=1)]                                                    # all three channels 0: no data, not black
    if len(px) < MIN_PIXELS:
        return None
    return "#" + "".join(f"{int(round(v)):02x}" for v in np.median(px, axis=0))


def apply(world: dict, frame, rect, cache: Path) -> int:
    """Fill `rc` from the photo on every building of `world` that has a ring and no roof colour yet; returns the count."""
    log(f"roof colours: sampling SWISSIMAGE at {GSD:g} m for {len(world['buildings'])} buildings")
    try:
        paths = fetch_tiles(frame_mod.lonlat_bbox(rect), cache)
        mos = mosaic(paths, rect) if paths else None
    except (requests.RequestException, rasterio.errors.RasterioError, OSError) as e:
        log(f"roof colours: no SWISSIMAGE ({e}) -- the palette colours stay")
        return 0
    if mos is None:
        log("roof colours: no SWISSIMAGE tile covers the frame -- the palette colours stay")
        return 0
    n = 0
    for b in world["buildings"]:
        if b.get("rc") or not b.get("ring"):                                   # #1316: an OSM roof:colour/material wins
            continue
        colour = roof_colour([(x + frame.e0, frame.n0 - z) for x, z in b["ring"]], mos)
        if colour:
            b["rc"] = colour
            n += 1
    if n:
        world["sources"].append(SOURCE)
    log(f"roof colours: {n} roofs took their colour from SWISSIMAGE")
    return n
