#!/usr/bin/env python3
"""#2439 part 3: the ground core of the Zürich aerial bake, one tile window at a time.

The window is the tile's 500 m box grown by 8 m, at 0.4 m (`aerial.read_years` at 0.2 m, reduced 2x by the driver).
`composite` folds every survey year into one ground colour with shadow and vegetation masked out, `drop_outliers`
takes the cars and the paint off it, and `colour_map` resamples what is left to the 512 x 512 texels the page will
read. `prior_map` says what OSM knows about the same texels, `photo_rule` what the photo alone makes of them, and
`material_map` puts the two together; `agreement` is the quality number of a bake.

No HTTP, no files, no CLI: `pipeline/aerial.py` reads the photo, `pipeline/aerial_bake.py` drives the run.

Licences (attribution required in the game credits):
    SWISSIMAGE: (c) swisstopo
"""
from __future__ import annotations

import numpy as np
import rasterio.features as features
from affine import Affine
from scipy import ndimage
from shapely.geometry import LineString, Polygon

import aerial
from surface_osm import MATERIALS

OUTLIER_LUMA = 22                                # luma off the local median that makes a pixel an outlier
OUTLIER_WINDOW = 15                              # px = 6 m: the window that local median is taken over
YELLOW_HUE = (40, 65)                            # degrees: road paint
YELLOW_SAT = 0.35
WEAK_WEIGHT = 0.25                               # the weight of a pixel no year shows in the light
WEAK_CHROMA = 0.5                                # the share of its colour a lifted pixel keeps (a gain tints dark water cyan)
WATER_RGB = (38, 44, 48)                         # what the colour map carries under water: the water shader draws it anyway
BOX = 5                                          # px = 2 m: the colour map's box filter
FILL_SCALE = 4                                   # the hole fill works on a grid this much smaller
FILL_SIGMAS = (1, 2, 4, 8, 16, 32, 64)           # its Gaussian widths, in fill-grid px
FILL_REACH = 0.02                                # the share of ground a width has to see before it fills a hole
BUILDING_GROW = 1.0                              # m a footprint is grown by before it counts as a building
MAP_PX = 512                                     # texels per tile edge
MAJORITY = 3                                     # px on the 512 map: the material map's majority filter
NONE = 255                                       # material id of a texel the maps say nothing about (a building)

ASPHALT = MATERIALS.index("asphalt")             # the ids the page and the pipeline share (surface_osm.MATERIALS)
PAVING = MATERIALS.index("paving")
GRAVEL = MATERIALS.index("gravel")
GRASS = MATERIALS.index("grass")
SOIL = MATERIALS.index("soil")
PHOTO_CLASSES = (ASPHALT, PAVING, GRAVEL, GRASS)  # the prior classes `photo_rule` can output: the only ones agreement tests

PARK_GROUND = {"grass": GRASS, "gravel": GRAVEL, "paved": PAVING}    # the tile parks' `ground` as a material id
GREEN_YEARS = 2                                  # years a texel has to come up green in before it counts as grass
GRAVEL_SAT, GRAVEL_LUMA, GRAVEL_WARM = 0.12, 110, 12                 # warm and light: gravel
PAVING_LUMA, PAVING_SAT = 150, 0.10                                  # bright grey: paving


def composite(years: dict, ground) -> tuple[np.ndarray, np.ndarray]:
    """One ground colour per pixel out of every survey year, with its weight: (rgb float32 (3, H, W), (H, W)).

    Per pixel the median of the years that are there neither shadow nor vegetation (`aerial.masks`), at weight 1.
    A pixel no year shows in the light takes its brightest year -- times the window's lit/shadow gain when that year
    has it in shadow, with the lift's colour halved (WEAK_CHROMA) and its luma capped at the lit ground's median -- at weight WEAK_WEIGHT
    -- never NaN, so a lane in the shade of every flight reads as a dark road, not as a hole.
    `ground` picks the pixels the shadow threshold is fitted to (everything outside a building footprint).
    """
    if not years:
        raise ValueError("composite needs at least one survey year")
    ground = np.asarray(ground, bool)
    keys = sorted(years)
    rgbs = np.stack([np.asarray(years[key], np.float32) for key in keys])          # (Y, 3, H, W)
    lumas = np.stack([aerial.luma(years[key]) for key in keys])                    # (Y, H, W)
    shadows = np.empty(lumas.shape, bool)
    usable = np.empty(lumas.shape, bool)
    for i, key in enumerate(keys):
        shadow, vegetation = aerial.masks(years[key], ground)
        shadows[i], usable[i] = shadow, ~shadow & ~vegetation

    dark = ~usable.any(axis=0)
    masked = np.where(usable[:, None], rgbs, np.nan)
    masked[0][:, dark] = 0.0                     # keeps nanmedian off an all-NaN pixel; overwritten right below
    rgb = np.nanmedian(masked, axis=0).astype(np.float32)
    brightest = np.take_along_axis(rgbs, np.argmax(lumas, axis=0)[None, None], axis=0)[0]
    in_shadow = np.take_along_axis(shadows, np.argmax(lumas, axis=0)[None], axis=0)[0]
    lifted = brightest * np.where(in_shadow, _shadow_gain(lumas, shadows, ground), 1.0)       # only shade is lifted
    lifted *= np.minimum(1.0, _lit_median(lumas, shadows, ground) / np.maximum(aerial.luma(lifted), 1.0))   # never above lit
    grey = aerial.luma(lifted)
    rgb[:, dark] = np.clip(grey + (lifted - grey) * WEAK_CHROMA, 0.0, 255.0)[:, dark]
    return rgb, np.where(dark, WEAK_WEIGHT, 1.0).astype(np.float32)


def drop_outliers(rgb: np.ndarray, weight: np.ndarray) -> np.ndarray:
    """The weights again, 0 where the composite shows a car, a person or road paint instead of the ground.

    A pixel more than OUTLIER_LUMA off the median of its 6 m window goes, and so does yellow paint. The window is wider
    than a car is long (4 m = 10 px) at twice its width, so a car never fills half of it and the median stays the
    road: the whole car is the outlier, not just its rim. (A 3.6 m window needed a binary closing for that, and the
    closing merged the speckle of a textured street into 62 % of a real Altstadt tile.)
    """
    light = aerial.luma(rgb)
    off = np.abs(light - ndimage.median_filter(light, size=OUTLIER_WINDOW, mode="nearest")) > OUTLIER_LUMA
    return np.where(off | _yellow(rgb), 0.0, np.asarray(weight, np.float32)).astype(np.float32)


def colour_map(rgb: np.ndarray, weight: np.ndarray, ground, margin_px: int) -> np.ndarray:
    """The window's ground colour as the page reads it: uint8 (3, MAP_PX, MAP_PX) over the tile box.

    A 2 m box filter over the kept ground pixels, building footprints filled from the nearest ground so a wall edge
    does not bleed black, then sampled at the texel centres -- which sit on the box edges, so two neighbouring tiles
    carry the same colour on their shared edge.
    """
    kept = np.where(np.asarray(ground, bool), np.asarray(weight, np.float32), 0.0)
    total = ndimage.uniform_filter(kept, BOX, mode="nearest")
    mean = np.stack([ndimage.uniform_filter(rgb[band] * kept, BOX, mode="nearest") for band in range(3)])
    holes = total <= 0
    mean = np.divide(mean, total, out=np.zeros_like(mean), where=~holes)
    mean = _diffuse(mean, holes)
    return np.clip(np.rint(sample_texels(mean, margin_px)), 0, 255).astype(np.uint8)


def _diffuse(field: np.ndarray, holes: np.ndarray) -> np.ndarray:
    """`field` (3-D over bands) with its `holes` filled from the ground around them, smoothly.

    Normalised convolution at doubling widths on a FILL_SCALE-times smaller grid: a hole takes the Gaussian average
    of the ground around it at the finest width that reaches any, so a footprint continues the street colour in
    from its whole rim instead of repeating the nearest edge pixel (which cut the map into polygon cells).
    """
    if not holes.any() or holes.all():
        return field
    small = [ndimage.zoom(band * ~holes, 1.0 / FILL_SCALE, order=1) for band in field]
    known = ndimage.zoom((~holes).astype(np.float32), 1.0 / FILL_SCALE, order=1)
    filled, todo = np.zeros_like(small), np.ones(known.shape, bool)
    for sigma in FILL_SIGMAS:
        weight = ndimage.gaussian_filter(known, sigma, mode="nearest")
        take = todo & (weight > FILL_REACH)
        for band, source in zip(filled, small):
            band[take] = (ndimage.gaussian_filter(source, sigma, mode="nearest")[take] / weight[take])
        todo &= ~take
    filled = np.stack([ndimage.zoom(band, np.array(holes.shape) / band.shape, order=1) for band in filled])
    return np.where(holes[None], filled, field)


def sample_texels(field: np.ndarray, margin_px: int) -> np.ndarray:
    """`field` (2-D, or 3-D over bands) read at the MAP_PX x MAP_PX texel centres of the box inside the window.

    The first and the last texel centre of either axis sit on the box edges (pitch 500 / 511 m over a 500 m box),
    which is what makes the maps of two neighbouring tiles agree on their shared edge.
    """
    plane = field if field.ndim == 3 else field[None]
    rows, cols = np.meshgrid(_centres(plane.shape[1], margin_px), _centres(plane.shape[2], margin_px), indexing="ij")
    out = np.stack([ndimage.map_coordinates(band, (rows, cols), order=1, mode="nearest") for band in plane])
    return out if field.ndim == 3 else out[0]


def texel_transform(box: dict) -> Affine:
    """The affine of the MAP_PX grid in world metres: the (0, 0) texel centre sits on the box corner (x0, z0).

    World z runs south, as the raster's rows do, so the y part of the affine is positive.
    """
    pitch = (box["x1"] - box["x0"]) / (MAP_PX - 1)
    return Affine(pitch, 0.0, box["x0"] - pitch / 2, 0.0, pitch, box["z0"] - pitch / 2)


def ground_mask(tile: dict, shape: tuple[int, int], transform: Affine) -> np.ndarray:
    """True where no building footprint of the tile, grown by BUILDING_GROW, covers the pixel."""
    rings = [b["ring"] for b in tile.get("buildings", []) if len(b.get("ring", [])) >= 3]
    if not rings:
        return np.ones(shape, bool)
    grown = [(Polygon(ring).buffer(BUILDING_GROW), 1) for ring in rings]
    return features.rasterize(grown, out_shape=shape, transform=transform, fill=0, dtype="uint8") == 0


def water_mask(water: list, shape: tuple[int, int], transform: Affine) -> np.ndarray:
    """True where a `global.json` water body (`rings`: shell first, then holes) covers the pixel."""
    shapes = [(Polygon(w["rings"][0], w["rings"][1:]), 1) for w in water if w.get("rings") and len(w["rings"][0]) >= 3]
    if not shapes:
        return np.zeros(shape, bool)
    return features.rasterize(shapes, out_shape=shape, transform=transform, fill=0, dtype="uint8") == 1


def prior_map(tile: dict, areas: list, box: dict) -> np.ndarray:
    """What OSM knows about the tile's ground as material ids on the MAP_PX grid, NONE where it is silent.

    Painted in this order, so the later layer wins: forests (soil), parks by their `ground`, the `surfaces.json`
    areas, the road ribbons (`pts` buffered by half their width, `sf` or asphalt) and the buildings last.
    """
    shape, transform = (MAP_PX, MAP_PX), texel_transform(box)
    layers = [(Polygon(f["ring"]), SOIL) for f in tile.get("forests", []) if len(f.get("ring", [])) >= 3]
    for park in tile.get("parks", []):
        material = PARK_GROUND.get(park.get("ground"))
        if material is not None and len(park.get("ring", [])) >= 3:
            layers.append((Polygon(park["ring"]), material))
    for area in areas:
        if len(area.get("ring", [])) >= 3 and touches_box(area["ring"], box):
            layers.append((Polygon(area["ring"]), area["sf"]))
    for road in tile.get("roads", []):
        if len(road.get("pts", [])) >= 2 and road.get("w", 0) > 0:
            layers.append((LineString(road["pts"]).buffer(road["w"] / 2), road.get("sf", ASPHALT)))
    prior = np.full(shape, NONE, np.uint8)
    if layers:
        prior = features.rasterize(layers, out_shape=shape, transform=transform, fill=NONE, dtype="uint8")
    prior[~ground_mask(tile, shape, transform)] = NONE
    return prior


def photo_rule(rgb: np.ndarray, green_years) -> np.ndarray:
    """What the photo alone makes of every texel: a material id, asphalt where no rule catches.

    Green in at least GREEN_YEARS surveys is grass (a crown and a lawn both are, and both are soft ground);
    warm and light is gravel; bright and grey is paving. Sett cannot be told from asphalt at this resolution,
    so it only ever comes out of the OSM prior.
    """
    light = aerial.luma(rgb)
    high, low = rgb.max(axis=0), rgb.min(axis=0)
    saturation = np.divide(high - low, high, out=np.zeros_like(high), where=high > 0)
    out = np.full(light.shape, ASPHALT, np.uint8)
    out[(light > PAVING_LUMA) & (saturation < PAVING_SAT)] = PAVING
    out[(saturation > GRAVEL_SAT) & (light > GRAVEL_LUMA) & (rgb[0] > rgb[2] + GRAVEL_WARM)] = GRAVEL
    out[np.asarray(green_years) >= GREEN_YEARS] = GRASS
    return out


def material_map(prior: np.ndarray, photo: np.ndarray, buildings) -> np.ndarray:
    """The shipped material map: the OSM prior where it has one, the photo rule elsewhere, speckles filtered away.

    Buildings stay NONE -- nothing of the ground is visible under a roof, and the page has its own facades there.
    They are set NONE before the majority filter runs, not after: what the photo rule makes of a roof says nothing
    about the ground, so it must not vote on the texels around it either (a courtyard between two roofs the photo
    reads as gravel would come out gravel, outvoted by texels that are not ground at all).
    """
    buildings = np.asarray(buildings, bool)
    out = np.where(prior == NONE, photo, prior).astype(np.uint8)
    out[buildings] = NONE
    out = _majority(out)
    out[buildings] = NONE
    return out


def agreement(prior: np.ndarray, photo: np.ndarray) -> dict:
    """How often the photo rule and the OSM prior say the same thing, over the texels the photo rule can speak to.

    `{"pixels", "agree", "excluded", "matrix"}`. Only texels whose prior is one of PHOTO_CLASSES count: the rule never
    says sett or soil, so a forest or a sett lane would read as a disagreement whatever the photo shows. Those texels
    are counted in `excluded` instead. The matrix counts prior id (row) against photo id (column) over every texel
    the prior is set on, so a bake can still be read as "the photo calls the OSM gravel paths grass".
    """
    prior, photo = np.asarray(prior), np.asarray(photo)
    known = prior != NONE
    said, saw = prior[known].astype(np.intp), photo[known].astype(np.intp)
    count = len(MATERIALS)
    matrix = np.bincount(said * count + saw, minlength=count * count).reshape(count, count)
    comparable = np.isin(said, PHOTO_CLASSES)
    return {"pixels": int(comparable.sum()), "agree": int((said[comparable] == saw[comparable]).sum()),
            "excluded": int((~comparable).sum()), "matrix": matrix.tolist()}


def _majority(ids: np.ndarray) -> np.ndarray:
    """The material ids again, every texel set to the id most of its MAJORITY px window carries.

    A NONE texel carries no material id, so it is in none of the shares and casts no vote; the window's ground
    texels decide on their own. Which id a window of nothing but NONE comes out as does not matter -- its texels
    are buildings and `material_map` sets them back to NONE.
    """
    shares = np.stack([ndimage.uniform_filter((ids == sf).astype(np.float32), MAJORITY, mode="nearest")
                       for sf in range(len(MATERIALS))])
    return np.argmax(shares, axis=0).astype(np.uint8)


def touches_box(ring: list, box: dict) -> bool:
    """Whether the ring's bounding box reaches into the tile box at all."""
    xs = [x for x, _ in ring]
    zs = [z for _, z in ring]
    return min(xs) <= box["x1"] and max(xs) >= box["x0"] and min(zs) <= box["z1"] and max(zs) >= box["z0"]


def _centres(size: int, margin_px: int) -> np.ndarray:
    """The MAP_PX texel-centre coordinates along one axis, in pixel-centre index space of a `size` px window."""
    return np.linspace(margin_px - 0.5, size - margin_px - 0.5, MAP_PX)


def _lit_median(lumas: np.ndarray, shadows: np.ndarray, ground: np.ndarray) -> float:
    """The median luma of the lit ground of every year: the ceiling a lifted shadow pixel may not pass."""
    lit = lumas[~shadows & ground]
    return float(np.median(lit)) if lit.size else 255.0


def _shadow_gain(lumas: np.ndarray, shadows: np.ndarray, ground: np.ndarray) -> float:
    """How much brighter lit ground is than shaded ground in this window, over every year; 1 without shadow."""
    lit = lumas[~shadows & ground]
    shaded = lumas[shadows & ground]
    if lit.size == 0 or shaded.size == 0:
        return 1.0
    median = float(np.median(shaded))
    return float(np.median(lit)) / median if median > 0 else 1.0


def _yellow(rgb: np.ndarray) -> np.ndarray:
    """The pixels of road paint: hue in YELLOW_HUE with a saturation over YELLOW_SAT."""
    high, low = rgb.max(axis=0), rgb.min(axis=0)
    span = high - low
    saturation = np.divide(span, high, out=np.zeros_like(span), where=high > 0)
    hue = np.divide(60.0 * (rgb[1] - rgb[2]), span, out=np.full_like(span, -1.0), where=span > 0)
    return (rgb[0] >= high) & (saturation > YELLOW_SAT) & (hue >= YELLOW_HUE[0]) & (hue <= YELLOW_HUE[1])
