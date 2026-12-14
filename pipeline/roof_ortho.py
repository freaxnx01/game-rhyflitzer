"""#1338: roof colours for generated worlds, sampled from the SWISSIMAGE orthophoto.

The ground near buildings is streamed by the client from the swisstopo WMTS (ortho.js in the game);
this step covers the roofs, which the client already draws from a building's `rc` (#1316): every
building without an OSM `roof:colour`/`roof:material` takes the per-channel median of the 2 m
SWISSIMAGE pixels inside its footprint, shrunk 1 m so walls and overhangs stay out of the sample.
SWISSIMAGE tiles come through `terrain.swiss_tiles` (STAC, cached under cache/swissimage, pruned
like the other tile caches); a download or raster failure logs and leaves the world unchanged --
the roof colour is decoration, the build must not fail. Open data, attribution only.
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
GSD = 2.0              # m per pixel: the small 2 m asset, ~1 MB per km2, enough for a roof median
MIN_PIXELS = 4          # a shrunk footprint with fewer samples keeps the palette colour
SHRINK = 1.0            # m off the footprint: walls and roof overhangs stay out of the sample
SOURCE = "Roof colours: SWISSIMAGE © swisstopo"


def log(msg: str) -> None:
    print(msg, file=sys.stderr, flush=True)


@dataclass
class Mosaic:
    """One RGB image over an LV95 rectangle, row 0 north, column 0 west; zeros where no tile covers."""

    img: np.ndarray      # (rows, cols, 3) uint8
    e0: float            # west edge, LV95
    n1: float            # north edge, LV95
    res: float           # m per pixel


def fetch_tiles(lonlat_bbox, cache: Path) -> list[Path]:
    """The 2 m SWISSIMAGE GeoTIFFs of the box, downloaded once into cache/swissimage (terrain.swiss_tiles)."""
    return terrain.swiss_tiles(lonlat_bbox, Path(cache) / "swissimage", gsd=GSD, collection=COLLECTION)


def mosaic(paths, rect) -> Mosaic:
    """The tiles pasted onto one zeros-initialised image over rect (LV95 e0, n0, e1, n1) at GSD."""
    e0, n0, e1, n1 = rect
    rows, cols = round((n1 - n0) / GSD), round((e1 - e0) / GSD)
    out = np.zeros((rows, cols, 3), np.uint8)
    for p in paths:
        with rasterio.open(p) as ds:
            img = ds.read([1, 2, 3]).transpose(1, 2, 0)                      # (rows, cols, 3)
            r0 = round((n1 - ds.bounds.top) / GSD)
            c0 = round((ds.bounds.left - e0) / GSD)
            r1, c1 = max(r0, 0), max(c0, 0)
            r0e, c0e = min(r0 + img.shape[0], rows), min(c0 + img.shape[1], cols)
            out[r1:r0e, c1:c0e] = img[r1 - r0:r0e - r0, c1 - c0:c0e - c0]
    return Mosaic(out, e0, n1, GSD)


def roof_colour(ring_lv95, mos: Mosaic) -> str | None:
    """'#rrggbb' of the median pixel inside the shrunk footprint; None for tiny or no-data footprints."""
    inner = shapely.Polygon(ring_lv95).buffer(-SHRINK)
    if inner.is_empty:
        return None
    e0, n1, res = mos.e0, mos.n1, mos.res
    minx, miny, maxx, maxy = inner.bounds
    c0, c1 = int(np.floor((minx - e0) / res)), int(np.ceil((maxx - e0) / res))
    r0, r1 = int(np.floor((n1 - maxy) / res)), int(np.ceil((n1 - miny) / res))
    r0, c0 = max(r0, 0), max(c0, 0)
    r1, c1 = min(r1, mos.img.shape[0]), min(c1, mos.img.shape[1])
    if r1 <= r0 or c1 <= c0:
        return None
    win = mos.img[r0:r1, c0:c1]
    rr, cc = np.meshgrid(np.arange(r0, r1), np.arange(c0, c1), indexing="ij")
    xs, ys = e0 + (cc + 0.5) * res, n1 - (rr + 0.5) * res
    inside = shapely.contains_xy(inner, xs.ravel(), ys.ravel()).reshape(win.shape[:2])
    px = win[inside]
    px = px[(px != 0).any(axis=1)]                                           # all-zero: no data (outside Switzerland)
    if len(px) < MIN_PIXELS:
        return None
    return "#{:02x}{:02x}{:02x}".format(*(int(round(v)) for v in np.median(px, axis=0)))


def apply(world: dict, frame, rect, cache: Path) -> int:
    """Set `rc` on every ringed building without one, from the SWISSIMAGE median; returns how many."""
    todo = [b for b in world.get("buildings", []) if b.get("ring") and not b.get("rc")]
    if not todo:
        return 0                                    # nothing to colour: no SWISSIMAGE download at all
    log(f"roof colours: sampling SWISSIMAGE for {len(todo)} of {len(world.get('buildings', []))} buildings")
    try:
        mos = mosaic(fetch_tiles(frame_mod.lonlat_bbox(rect), cache), rect)
    except (requests.RequestException, rasterio.errors.RasterioError, OSError) as e:
        log(f"roof colours: SWISSIMAGE download failed ({e}); buildings keep their palette colours")
        return 0
    n = 0
    for b in todo:
        rc = roof_colour([(x + frame.e0, frame.n0 - z) for x, z in b["ring"]], mos)
        if rc:
            b["rc"] = rc
            n += 1
    if n:
        world.setdefault("sources", []).append(SOURCE)
    log(f"roof colours: {n} buildings take their colour from SWISSIMAGE")
    return n
