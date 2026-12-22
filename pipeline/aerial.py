#!/usr/bin/env python3
"""#2439 part 2 / #1630: the shared SWISSIMAGE reader of the Zürich bake.

One place reads the aerial photo so the ground bake (#2439) and the roof sampler (#1630) share
it: `hrefs_by_year` lists the 0.1 m assets per km square and survey year of
`ch.swisstopo.swissimage-dop10`, `read_years` reads an LV95 window of every year straight from
the COG overviews over HTTP (a whole 66-70 MB file is never downloaded), and `masks` marks shadow
and vegetation so consumers can filter both out. No CLI, no page, no data.

Licences (attribution required in the game credits):
    SWISSIMAGE: (c) swisstopo
"""
from __future__ import annotations

from pathlib import Path

import numpy as np
import rasterio
import rasterio.windows
import requests

STAC = "https://data.geo.admin.ch/api/stac/v0.9/collections/{}/items"
COLLECTION = "ch.swisstopo.swissimage-dop10"

VEG_EXG = 20                                     # ExG above this counts as vegetation
SHADOW_MIN = 60                                  # the Otsu shadow threshold is clamped into [SHADOW_MIN, SHADOW_MAX]
SHADOW_MAX = 100


# ---------- STAC listing: every 0.1 m asset per square and year ----------

def hrefs_by_year(bbox, collection: str = COLLECTION) -> dict[str, dict[str, str]]:
    """Assets of every survey year per km square under a lon/lat bbox: {"2683-1247": {year: href}}."""
    params = {"bbox": ",".join(f"{v:.6f}" for v in bbox), "limit": 100}
    items, url = [], STAC.format(collection)
    while url:
        r = requests.get(url, params=params, timeout=60)
        r.raise_for_status()
        data = r.json()
        items += data.get("features", [])
        url = next((l["href"] for l in data.get("links", []) if l.get("rel") == "next"), None)
        params = None  # the next link already carries the query
    out: dict[str, dict[str, str]] = {}
    for it in items:
        for asset in it.get("assets", {}).values():
            href = asset.get("href", "")
            # name pattern: swissimage-dop10_<year>_<E>-<N>_<0.1|2>_2056.tif; only the 0.1 m photo
            if not href.endswith(".tif") or "_0.1_" not in Path(href).name:
                continue
            parts = Path(href).stem.split("_")
            out.setdefault(parts[2], {})[parts[1]] = href
    return out


# ---------- window reads: every year straight from the COG overviews ----------

def _open(href, opener):
    """A local path opens as it is; a URL goes through /vsicurl/ so only the window is fetched."""
    if href.startswith(("http://", "https://")):
        return opener("/vsicurl/" + href)
    return opener(href)


def _paste(stack: np.ndarray, filled: np.ndarray, box, res: float, ds) -> None:
    """Write the part of the box that ds covers into the mosaic, and mark those pixels filled."""
    e0, n0, e1, n1 = box
    b = ds.bounds
    ie0, in0, ie1, in1 = max(e0, b.left), max(n0, b.bottom), min(e1, b.right), min(n1, b.top)
    if ie0 >= ie1 or in0 >= in1:
        return
    rows = slice(round((n1 - in1) / res), round((n1 - in0) / res))   # row 0 is the box's north edge
    cols = slice(round((ie0 - e0) / res), round((ie1 - e0) / res))
    h, w = rows.stop - rows.start, cols.stop - cols.start
    window = rasterio.windows.from_bounds(ie0, in0, ie1, in1, ds.transform)
    stack[:, rows, cols] = ds.read(window=window, out_shape=(3, h, w))
    filled[rows, cols] = True


def read_years(box, hrefs, res, opener=rasterio.open) -> dict[str, np.ndarray]:
    """One (3, H, W) uint8 RGB array per survey year for the LV95 box (E0, N0, E1, N1); row 0 is north.

    H and W follow from res. Mosaicked across the squares under the box; a year that one square
    under the box lacks — or that the data does not cover to the box's edge — is left out entirely,
    never zero-filled.
    """
    e0, n0, e1, n1 = box
    w, h = round((e1 - e0) / res), round((n1 - n0) / res)
    years = sorted(set().union(*[set(y) for y in hrefs.values()])) if hrefs else []
    out: dict[str, np.ndarray] = {}
    with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR"):
        for year in years:
            stack = np.zeros((3, h, w), np.uint8)
            filled = np.zeros((h, w), bool)
            for square in hrefs.values():
                href = square.get(year)
                if href is None:
                    continue
                with _open(href, opener) as ds:
                    _paste(stack, filled, box, res, ds)
            if filled.all():
                out[year] = stack
    return out


# ---------- masks: shadow and vegetation ----------

def luma(rgb: np.ndarray) -> np.ndarray:
    """Rec. 709 luma 0.2126 R + 0.7152 G + 0.0722 B of an RGB window, float32."""
    return 0.2126 * rgb[0].astype(np.float32) + 0.7152 * rgb[1].astype(np.float32) + 0.0722 * rgb[2].astype(np.float32)


def exg(rgb: np.ndarray) -> np.ndarray:
    """Excess green 2 G - R - B of an RGB window, float32."""
    return 2.0 * rgb[1].astype(np.float32) - rgb[0].astype(np.float32) - rgb[2].astype(np.float32)


def otsu(values) -> int:
    """Otsu threshold of the values (luma 0-255): the level that splits them into the two classes."""
    v = np.clip(np.rint(np.asarray(values, np.float64).ravel()), 0, 255).astype(np.intp)
    hist = np.bincount(v, minlength=256).astype(np.float64)
    total = hist.sum()
    if total <= 0:
        return 0
    levels = np.arange(256, dtype=np.float64)
    w0 = np.cumsum(hist)                                     # pixels at or under the level
    w1 = total - w0
    sum0 = np.cumsum(hist * levels)
    mu0 = np.divide(sum0, w0, out=np.zeros(256), where=w0 > 0)
    mu1 = np.divide(hist @ levels - sum0, w1, out=np.zeros(256), where=w1 > 0)
    split = w0 * w1 * (mu0 - mu1) ** 2
    split[(w0 == 0) | (w1 == 0)] = -1.0                       # no split possible at this level
    return int(np.argmax(split))


def masks(rgb: np.ndarray, ground: np.ndarray):
    """Shadow and vegetation masks of one RGB window; ground picks the pixels the shadow threshold is fitted to.

    Shadow: luma under the Otsu threshold of the ground pixels, clamped to [SHADOW_MIN, SHADOW_MAX]
    (a tile without shadow masks nothing). Vegetation: ExG over VEG_EXG.
    """
    l = luma(rgb)
    threshold = min(max(otsu(l[np.asarray(ground, bool)]), SHADOW_MIN), SHADOW_MAX)
    return l < threshold, exg(rgb) > VEG_EXG
