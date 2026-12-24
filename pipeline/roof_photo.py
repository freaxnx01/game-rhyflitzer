#!/usr/bin/env python3
"""#1630: the roof colour of one building, read out of the SWISSIMAGE pixels over its outline.

Pure sampling, no HTTP and no files: `pipeline/aerial.py` reads the photo and `pipeline/aerial_bake.py` drives the
run, one tile at a time, on the 0.2 m stack it holds anyway for the ground maps. `roof_pixels` picks the pixels
inside a roof outline (shrunk by EDGE, so the wall edge and the eaves gutter stay out), `sample_roof` turns them
into one colour per survey year -- shadow and tree pixels dropped -- plus, for a roof the page draws flat, what the
roof is made of.

Licences (attribution required in the game credits):
    SWISSIMAGE: (c) swisstopo
"""
from __future__ import annotations

import colorsys

import numpy as np
import shapely
from shapely.geometry import Polygon

import aerial

EDGE = 1.0                                       # m the roof outline is shrunk by before its pixels are read
SHADOW_LUMA = 40                                 # luma under this is the shadow of a tree or a taller neighbour
GREEN_SHARE = 0.4                                # vegetation over this share of a roof makes it a green roof
MIN_PIXELS = 50                                  # 2 m2 at 0.2 m: fewer usable pixels and the palette keeps the roof
TILE_HUE = (0, 40)                               # degrees: clay tiles are red to red-orange
TILE_SAT = 0.3
GREY_SAT = 0.12                                  # under this a roof is a grey one: sheet metal or gravel
SMOOTH_STD = 12                                  # luma spread under this is a smooth surface: sheet metal


def roof_pixels(rgb: np.ndarray, transform, ring_lv95) -> np.ndarray:
    """The photo pixels of one roof: uint8 (n, 3), the pixel centres inside the outline shrunk by EDGE.

    `rgb` is one survey year of the tile window ((3, H, W), row 0 at the north edge), `transform` its affine from
    pixel to LV95, `ring_lv95` the building's outline as (E, N) pairs. A ring thinner than twice EDGE shrinks to
    nothing -- a narrow annex, a passage -- and is then sampled as it is.
    """
    outline = Polygon(ring_lv95)
    inner = outline.buffer(-EDGE)
    if inner.is_empty:
        inner = outline
    rows, cols = _window(inner, transform, rgb.shape[1:])
    if rows.size == 0 or cols.size == 0:
        return np.empty((0, 3), np.uint8)
    east, north = transform @ np.meshgrid(cols + 0.5, rows + 0.5)      # the centre of every pixel of the window
    inside = shapely.contains_xy(inner, east, north)
    return rgb[:, rows[0]:rows[-1] + 1, cols[0]:cols[-1] + 1][:, inside].T


def _window(shape, transform, raster_shape) -> tuple[np.ndarray, np.ndarray]:
    """The rows and columns of the raster the shape's bounding box reaches, clipped to the raster."""
    height, width = raster_shape
    e0, n0, e1, n1 = shape.bounds
    inverse = ~transform
    corners = [inverse @ corner for corner in ((e0, n0), (e1, n1), (e0, n1), (e1, n0))]
    return (_span([row for _, row in corners], height), _span([col for col, _ in corners], width))


def _span(values, limit: int) -> np.ndarray:
    """The pixel indices a bounding-box edge pair covers, inside [0, limit)."""
    return np.arange(max(0, int(np.floor(min(values)))), min(limit, int(np.ceil(max(values)))))


def sample_roof(pixels: np.ndarray, flat: bool) -> dict | None:
    """What one survey year says about a roof: `{"pc": "#rrggbb"}`, flat roofs also `{"pm": ...}`, or None.

    Shadow pixels go first, then the vegetation (`aerial.VEG_EXG`, excess green, and greener than red) -- a crown
    over the eaves must not drag the colour. A flat roof that is vegetation over GREEN_SHARE is a green roof and
    takes the colour of its planting; a pitched one that green is a roof the photo cannot see, and gets None, as
    does any roof with fewer than MIN_PIXELS pixels left.
    """
    pixels = np.asarray(pixels, np.uint8).reshape(-1, 3)
    lit = pixels[aerial.luma(pixels.T) >= SHADOW_LUMA]
    if len(lit) == 0:
        return None
    green = (aerial.exg(lit.T) > aerial.VEG_EXG) & (lit[:, 1] > lit[:, 0])
    if green.mean() >= GREEN_SHARE:
        return {"pc": _hex(_median(lit[green])), "pm": "green"} if flat else None
    kept = lit[~green]
    if len(kept) < MIN_PIXELS:
        return None
    median = _median(kept)
    if not flat:
        return {"pc": _hex(median)}
    return {"pc": _hex(median), "pm": _material(median, kept)}


def _material(median: np.ndarray, kept: np.ndarray) -> str:
    """What a flat roof is made of, from its colour and how smooth it is: tiles, metal or gravel."""
    hue, saturation, _ = colorsys.rgb_to_hsv(*(median / 255.0))
    if TILE_HUE[0] <= hue * 360.0 <= TILE_HUE[1] and saturation > TILE_SAT:
        return "tiles"
    if saturation < GREY_SAT and float(aerial.luma(kept.T).std()) < SMOOTH_STD:
        return "metal"
    return "gravel"


def _median(pixels: np.ndarray) -> np.ndarray:
    """The robust colour of a set of pixels: the median per channel, as three ints 0-255."""
    return np.clip(np.rint(np.median(pixels, axis=0)), 0, 255).astype(int)


def _hex(rgb) -> str:
    """Three channels 0-255 as the page reads them: `"#rrggbb"`, lowercase."""
    return "#{:02x}{:02x}{:02x}".format(*(int(channel) for channel in rgb))
