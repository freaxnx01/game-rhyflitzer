"""Building heights from swisstopo surface data (#17): swissSURFACE3D (roofs, 0.5 m) minus swissALTI3D (ground, 2 m).

Most OSM houses carry no height, so the world used a default (house 6 m). Each footprint (a little shrunk, so walls and
roof overhangs don't count) is read from the surface model: the eaves height `h` is the low edge of the roof (10th
percentile of the samples at least 2 m over the ground, #34) and the ridge height `rh` the rise from there to the top (95th percentile), both over the ground under the
centre. A flat roof has rh ~ 0. The roof shape follows the ridge (#43): rh >= 1.5 m on a rectangular footprint under
1,000 m2 is a gable, rh < 0.6 m is flat, in between the footprint heuristic decides. Measured rather than modelled: many houses here have shallow roofs, which a fixed
0.4 * width gable got badly wrong. A gable whose DSM ridge `rh` exceeds its short side picked up tree canopy and is capped
to the default rise 0.4 * short side (#630); churches and towers are exempt. A footprint whose roof top is under 2 m was not built yet when the surface was
flown (2020) and keeps its height. Swiss side only; buildings outside the tiles keep their height. A roof OSM tags
`roof:shape=flat` stays flat whatever the ridge measures -- the ridge is then a structure on it, not a pitch (#2563).
"""
from __future__ import annotations

from collections import Counter

import numpy as np
import rasterio
import shapely
from rasterio.features import geometry_mask
from rasterio.windows import from_bounds

SHRINK = 0.75      # m: stay off walls and roof overhangs
MIN_H = 2.5
NOT_BUILT = 2.0    # m: roof top under this = not built yet when the surface was flown (2020); keep the OSM height

RIDGE_GABLE = 1.5         # m: a ridge this high on a rectangular footprint is a pitched roof (#43)
RIDGE_FLAT = 0.6          # m: under this the roof is flat (the prototype's cut, index.html osmBuilding)
RECT_FILL = 0.85          # footprint share of its rotated rectangle; inclusive here, world_buildings.roof() uses > 0.85
GABLE_MAX_AREA = 1000.0   # m2: the pipeline's big-building threshold; a bigger hall keeps a flat roof
ROOF_MAJORITY = 0.5       # share of the footprint samples that must be roof for the eaves to come from roof samples only (#34)

RIDGE_CAP_PER_SIDE = 1.0      # #630: a gable rises at most its short side (a 63 degree pitch); more is tree canopy
RIDGE_DEFAULT_PER_SIDE = 0.4  # the rise the prototype draws for a gable without a measurement (world.js roofTop)
PITCHED = {"gable", "hipped"}  # #1316: roof kinds with a ridge; a tagged hipped roof stays pitched through the measurement
TALL_BUILDINGS = {"church", "cathedral", "tower"}   # not chapel: the one tall chapel is canopy (#630)
TALL_MAN_MADE = {"tower", "chimney", "silo", "water_tower"}


def tall_ok(tags):
    """OSM tags of a building that may legitimately rise above its width: churches, towers (#630)."""
    return (tags.get("building") in TALL_BUILDINGS or tags.get("amenity") == "place_of_worship"
            or tags.get("man_made") in TALL_MAN_MADE)


def tagged_flat(tags):
    """#2563: OSM tags this roof exactly `roof:shape=flat` (skillion also maps to flat but really is pitched)."""
    return (tags.get("roof:shape") or "").strip().lower() == "flat"


def cap_ridge(b):
    """#630: swissSURFACE3D also measures tree crowns, so a shed under bank trees came out with a 20 m gable. A gable
    measured higher than its short side gets the default rise 0.4 * short side; the eaves stay. Flat roofs and
    buildings without a measurement are not touched. True when b changed."""
    if b.get("hsrc") != "dsm" or b["roof"] not in PITCHED:
        return False
    short = min(b["rect"][2], b["rect"][3])
    if b["rh"] <= RIDGE_CAP_PER_SIDE * short:
        return False
    b["rh"] = round(RIDGE_DEFAULT_PER_SIDE * short, 1)
    return True


def roof_shape(kind, rh, fill, area):
    """Roof from the measured ridge (#43). A ridge of at least RIDGE_GABLE on a footprint that fills RECT_FILL of its
    rectangle and is under GABLE_MAX_AREA is a gable; a ridge under RIDGE_FLAT is flat; between the two the footprint
    heuristic's `kind` stays (a shallow roof and a parapet measure alike)."""
    if rh >= RIDGE_GABLE and fill >= RECT_FILL and area < GABLE_MAX_AREA:
        return "gable"
    if rh < RIDGE_FLAT:
        return "flat"
    return kind


def eaves(vals, ground, min_samples=8):
    """Eaves level: the 10th percentile of the roof samples, those at least NOT_BUILT over the ground (#34). Ground inside
    the outline (a courtyard, a ramp, an outline that misses the roof) pulled the percentile over all samples down:
    Bodenackerstrasse 6 has 7.5 % ground samples and came out 22.8 m instead of 25.3 m. A lower wing at least NOT_BUILT
    high still counts. When the roof samples are not the majority, the outline is mostly not roof and the old statistic
    over all samples stays. The guard is a cliff, not a ramp: at 51 % roof the eaves come from the roof, at 49 % the old
    statistic stands, so an outline that is just under half roof keeps a low eaves."""
    roof = vals[vals - ground >= NOT_BUILT]
    if len(roof) < min_samples or len(roof) < ROOF_MAJORITY * len(vals):
        return float(np.percentile(vals, 10))
    return float(np.percentile(roof, 10))


def _open(paths):
    out = []
    for p in paths:
        ds = rasterio.open(p)
        out.append((shapely.box(*ds.bounds), ds))
    return out


def _tile(tiles, pt):
    return next((ds for box, ds in tiles if box.contains(pt)), None)


def apply(buildings, frame, dsm_paths, dtm_paths, min_samples=8, max_h=150.0, tall_ok_ids=frozenset(), flat_ids=frozenset()):
    """Set b["h"] (eaves), b["rh"] (ridge), b["hsrc"] = "dsm" and b["roof"] from the ridge (#43) where the surface data
    covers the footprint; a gable ridge above the short side is capped (#630) unless the id is in `tall_ok_ids`; a roof
    tagged flat in OSM (`flat_ids`, #2563) is never promoted to a pitched one. Returns stats."""
    dsm, dtm = _open(dsm_paths), _open(dtm_paths)
    stats = Counter()
    try:
        for b in buildings:
            poly = shapely.Polygon([(x + frame.e0, frame.n0 - z) for x, z in b["ring"]])
            c = poly.centroid
            ds, gs = _tile(dsm, c), _tile(dtm, c)
            if ds is None or gs is None:
                stats["no_data"] += 1
                continue
            inner = poly.buffer(-SHRINK)
            if inner.is_empty:
                inner = poly
            win = from_bounds(*inner.bounds, transform=ds.transform).round_offsets().round_lengths()
            if win.width < 1 or win.height < 1:
                stats["no_data"] += 1
                continue
            arr = ds.read(1, window=win, boundless=True, fill_value=np.nan).astype("float64")
            mask = geometry_mask([inner], out_shape=arr.shape, transform=ds.window_transform(win), invert=True)
            ground = float(next(gs.sample([(c.x, c.y)]))[0])
            vals = arr[mask]
            vals = vals[np.isfinite(vals) & (vals > ground - 5)]
            if len(vals) < min_samples:
                stats["no_data"] += 1
                continue
            hi = float(np.percentile(vals, 95))
            if hi - ground < NOT_BUILT:
                stats["not_built"] += 1
                continue
            lo = eaves(vals, ground, min_samples)
            # the shrink cut off the lowest strip of a pitched roof: continue its slope out to the wall line
            half = min(b["rect"][2], b["rect"][3]) / 2
            lo_pitched = lo - (hi - lo) * SHRINK / (half - SHRINK) if half > SHRINK + 1 else lo
            # the roof shape comes first (#43), judged on the ridge a pitched roof would have, so a footprint the ridge
            # promotes to gable gets the same eaves as one the heuristic already called gable (review of #68)
            shape = roof_shape(b["roof"], round(max(0.0, hi - lo_pitched), 1), poly.area / (b["rect"][2] * b["rect"][3]), poly.area)
            if shape == "gable" and b["roof"] == "hipped":
                shape = "hipped"                       # #1316: OSM says which pitched roof; the surface says pitched or flat
            if b["id"] in flat_ids:
                shape = "flat"                         # #2563: OSM says flat; the ridge is a structure on the roof, not a pitch
            if shape != b["roof"]:
                stats["ridge_" + shape] += 1
                b["roof"] = shape
            if b["roof"] in PITCHED:
                lo = lo_pitched
            b["h"] = round(float(np.clip(lo - ground, MIN_H, max_h)), 1)
            b["rh"] = round(max(0.0, hi - lo), 1)
            b["hsrc"] = "dsm"
            if b["id"] not in tall_ok_ids and cap_ridge(b):
                stats["ridge_capped"] += 1
            stats["dsm"] += 1
    finally:
        for _, ds in dsm + dtm:
            ds.close()
    return stats
