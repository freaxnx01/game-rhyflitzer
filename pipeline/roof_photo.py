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
GREEN_HUE = (70, 170)                            # degrees: a pitched roof this green is moss or a crown, not a roof
GREEN_SAT = 0.2
CHROMA_BOOST = 1.8                               # the winter photo is grey-brown: the roof colour's OKLab chroma is scaled by this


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


def year_order(years: dict) -> list[str]:
    """The survey years of a tile, least green first: the leaf-off flights, which show the roofs, are asked first."""
    return sorted(years, key=lambda year: float(aerial.exg(years[year]).mean()))


def choose(samples: list, flat: bool) -> dict | None:
    """One roof colour out of the years' samples (in `year_order`), or None when the photo cannot answer.

    The first year that yields anything wins -- the least green one, so a crown that is bare in winter does not cost
    the roof its colour. A flat roof is only called green when two years agree; a single green year keeps its colour
    but counts as gravel. A pitched roof whose colour is green is moss or a crown that never clears: None, and the
    palette keeps it.
    """
    usable = [sample for sample in samples if sample]
    if not usable:
        return None
    if not flat:
        return None if _is_green(usable[0]["pc"]) else usable[0]
    first = usable[0]
    if first.get("pm") != "green" or sum(sample.get("pm") == "green" for sample in usable) >= 2:
        return first
    return next((sample for sample in usable if sample.get("pm") != "green"), {**first, "pm": "gravel"})


def sample_buildings(buildings: list, origin: dict, years: dict, transform) -> dict:
    """Write `pc` (and `pm` on flat roofs) onto the buildings of one tile, in place; count how it went.

    `years` are the tile window's survey years at the read resolution and `transform` their affine, both as the bake
    driver holds them. A building the photo cannot answer loses the `pc`/`pm` of an earlier bake rather than keeping
    a stale colour. The counts are `{"sampled", "green", "no_pixels"}`.
    """
    order = year_order(years)
    counts = {"sampled": 0, "green": 0, "no_pixels": 0}
    for building in buildings:
        building.pop("pc", None)
        building.pop("pm", None)
        flat = building.get("roof") == "flat"
        ring = [(x + origin["E"], origin["N"] - z) for x, z in building["ring"]]
        colour = choose([sample_roof(roof_pixels(years[year], transform, ring), flat) for year in order], flat)
        if colour is None:
            counts["no_pixels"] += 1
            continue
        building.update({**colour, "pc": boost_chroma(colour["pc"])})
        counts["sampled"] += 1
        counts["green"] += colour.get("pm") == "green"
    return counts


def boost_chroma(colour: str, factor: float = CHROMA_BOOST) -> str:
    """A `"#rrggbb"` colour with its OKLab chroma scaled by `factor`, hue and lightness kept (#1630).

    The photo is a low-sun winter flight: its roofs come out grey-brown next to the hand palette. Scaling the chroma
    in OKLab livens them without shifting their brightness. A colour the larger chroma would push out of the sRGB
    gamut gets the largest chroma that still fits (at most `factor` times the original), not a clipped channel.
    """
    lightness, a, b = _oklab([int(colour[at:at + 2], 16) / 255.0 for at in (1, 3, 5)])
    low, high = 1.0, factor
    if not _in_gamut(lightness, a * high, b * high):
        for _ in range(20):
            middle = (low + high) / 2
            low, high = (middle, high) if _in_gamut(lightness, a * middle, b * middle) else (low, middle)
        high = low
    return _hex([round(min(max(c, 0.0), 1.0) * 255) for c in _srgb(lightness, a * high, b * high)])


def _oklab(rgb) -> tuple[float, float, float]:
    """sRGB 0-1 to OKLab (Ottosson)."""
    r, g, b = (c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in rgb)
    l = np.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
    m = np.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
    s = np.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
    return (0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
            1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
            0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s)


def _srgb(lightness: float, a: float, b: float) -> list[float]:
    """OKLab to sRGB 0-1, unclamped."""
    l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3
    m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3
    s = (lightness - 0.0894841775 * a - 1.2914855480 * b) ** 3
    linear = (4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
              -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
              -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s)
    return [12.92 * c if c <= 0.0031308 else 1.055 * max(c, 0.0) ** (1 / 2.4) - 0.055 for c in linear]


def _in_gamut(lightness: float, a: float, b: float) -> bool:
    """Whether the OKLab colour is an sRGB colour (all channels within 0-1, a hair of slack)."""
    return all(-0.0005 <= c <= 1.0005 for c in _srgb(lightness, a, b))


def _is_green(colour: str) -> bool:
    """Whether a sampled colour is the green of vegetation rather than of a roof."""
    hue, saturation = _hue_saturation([int(colour[at:at + 2], 16) for at in (1, 3, 5)])
    return GREEN_HUE[0] <= hue <= GREEN_HUE[1] and saturation > GREEN_SAT


def _material(median: np.ndarray, kept: np.ndarray) -> str:
    """What a flat roof is made of, from its colour and how smooth it is: tiles, metal or gravel."""
    hue, saturation = _hue_saturation(median)
    if TILE_HUE[0] <= hue <= TILE_HUE[1] and saturation > TILE_SAT:
        return "tiles"
    if saturation < GREY_SAT and float(aerial.luma(kept.T).std()) < SMOOTH_STD:
        return "metal"
    return "gravel"


def _hue_saturation(rgb) -> tuple[float, float]:
    """A colour's hue in degrees and its HSV saturation, from three channels 0-255."""
    hue, saturation, _ = colorsys.rgb_to_hsv(*(np.asarray(rgb, float) / 255.0))
    return hue * 360.0, saturation


def _median(pixels: np.ndarray) -> np.ndarray:
    """The robust colour of a set of pixels: the median per channel, as three ints 0-255."""
    return np.clip(np.rint(np.median(pixels, axis=0)), 0, 255).astype(int)


def _hex(rgb) -> str:
    """Three channels 0-255 as the page reads them: `"#rrggbb"`, lowercase."""
    return "#{:02x}{:02x}{:02x}".format(*(int(channel) for channel in rgb))
