#!/usr/bin/env python3
"""#1657: the Zürich PoC's horizon ring -- the hills around the tile frame and the Alps as ridges, as one ZHR1 file
(js/zuerich-horizon-data.js parses it).

Two height bands over the frame, both from swissALTI3D (2 m tiles, downloaded and discarded one stripe at a time)
with Copernicus GLO-30 shifted in where Switzerland has no data (beyond the border, A8):

  * band 0: 50 m, the frame grown by 6 km on every side, hole = the frame box; its rim (the samples on the frame
    edge lines) copies coarse.zth, so the ring meets the frame's coarse terrain without a step
  * band 1: 200 m, the square of 25 km half-side around the frame centre, hole = band 0's box shrunk by one step;
    samples beyond 25 km from the centre are no sample

Land-use classes from OSM (landuse/natural/water of the extract), water flattened per 4-connected component, and
up to three Alps ridge layers per 0.125 deg azimuth as true 3D points from Copernicus. The file must stay under
MAX_BYTES; the build fails above it.

    python horizon_ring.py --index ../poc/webgpu-zuerich/data/index.json --coarse ../poc/webgpu-zuerich/data/coarse.zth \
        --extract cache/osm/zurich-horizon.osm.pbf --cache cache --out ../poc/webgpu-zuerich/data/horizon.zhr

Licences: swissALTI3D (c) swisstopo; Copernicus DEM GLO-30 (c) DLR e.V. 2010-2014, Airbus Defence and Space GmbH
2014-2018, EU/ESA; OSM (c) OpenStreetMap contributors, ODbL.
"""
from __future__ import annotations

import argparse
import json
import math
import struct
import sys
from pathlib import Path

import numpy as np

import backdrop
import terrain
from geo import Frame

BAND0_STEP, BAND0_PAD = 50.0, 6000.0
BAND1_STEP, BAND1_HALF, BAND1_DISC = 200.0, 25000.0, 25000.0
RIDGE_LAYERS, RIDGE_AZ = 3, 2880
RIDGE_FROM, RIDGE_TO, RIDGE_STEP = 25000.0, 120000.0, 250.0
RIDGE_MIN_ANGLE, RIDGE_MIN_GAP = 1.0, 5000.0     # a secondary ridge: this much lower (deg) and nearer (m)
Q = 0.1                                           # the height grid both encoders quantise to
MAX_BYTES = 1_000_000
MAX_SAMPLE = 0xFFFF
CLASS_OPEN, CLASS_FOREST, CLASS_WATER, CLASS_BUILTUP = 0, 1, 2, 3
# painted in this order, so the later class wins: water over built-up over forest over open
PAINT_ORDER = (CLASS_OPEN, CLASS_FOREST, CLASS_BUILTUP, CLASS_WATER)
LANDUSE_FOREST = {"forest"}
LANDUSE_BUILT = {"residential", "industrial", "commercial", "retail"}
LANDUSE_WATER = {"reservoir"}
SWISS_STRIPE = 4000.0     # m of world z per swissALTI3D download stripe: the cache never holds more than one


def log(msg: str) -> None:
    print(msg, file=sys.stderr, flush=True)


def _band(x0, z0, x1, z1, step, hole, disc=False):
    return {"x0": float(x0), "z0": float(z0), "step": float(step),
            "w": int(round((x1 - x0) / step)) + 1, "h": int(round((z1 - z0) / step)) + 1,
            "hole": [float(v) for v in hole], "disc": disc}


def bands_for(frame) -> list[dict]:
    """The two band grids over `frame` ({x0, x1, z0, z1} in world metres): band 0 at 50 m over the frame grown by
    6 km (hole = the frame), band 1 at 200 m over the 25 km half-side square around the frame centre (hole = band
    0's box shrunk by one step, disc = the 25 km radius)."""
    b0 = _band(frame["x0"] - BAND0_PAD, frame["z0"] - BAND0_PAD, frame["x1"] + BAND0_PAD, frame["z1"] + BAND0_PAD,
               BAND0_STEP, (frame["x0"], frame["z0"], frame["x1"], frame["z1"]))
    cx, cz = (frame["x0"] + frame["x1"]) / 2, (frame["z0"] + frame["z1"]) / 2
    shrunk = (b0["x0"] + BAND1_STEP, b0["z0"] + BAND1_STEP, b0["x0"] + (b0["w"] - 1) * BAND0_STEP - BAND1_STEP,
              b0["z0"] + (b0["h"] - 1) * BAND0_STEP - BAND1_STEP)
    b1 = _band(cx - BAND1_HALF, cz - BAND1_HALF, cx + BAND1_HALF, cz + BAND1_HALF, BAND1_STEP, shrunk, disc=True)
    return [b0, b1]


def band_grid(band):
    """The band's sample points as (X, Z) meshes of shape (h, w)."""
    xs = band["x0"] + np.arange(band["w"]) * band["step"]
    zs = band["z0"] + np.arange(band["h"]) * band["step"]
    return np.meshgrid(xs, zs)


def sample_mask(band) -> np.ndarray:
    """True where the band holds a sample: strictly outside its hole (the hole's edge line is the rim, kept), and
    for the disc bands within BAND1_DISC of the frame centre."""
    X, Z = band_grid(band)
    hx0, hz0, hx1, hz1 = band["hole"]
    keep = ~((X > hx0) & (X < hx1) & (Z > hz0) & (Z < hz1))
    if band.get("disc"):
        cx = band["x0"] + (band["w"] - 1) * band["step"] / 2
        cz = band["z0"] + (band["h"] - 1) * band["step"] / 2
        keep &= np.hypot(X - cx, Z - cz) <= BAND1_DISC
    return keep


def mask_no_samples(band, heights) -> np.ndarray:
    """`heights` with NaN (no sample) wherever sample_mask drops the cell: inside the band's hole and, for the disc
    band, beyond BAND1_DISC."""
    out = np.array(heights, dtype=np.float64, copy=True)
    out[~sample_mask(band)] = np.nan
    return out


def rim_mask(band) -> np.ndarray:
    """Band 0's rim: the samples on the hole rectangle's boundary lines (the frame edge), where the ring must meet
    the frame's coarse terrain."""
    X, Z = band_grid(band)
    hx0, hz0, hx1, hz1 = band["hole"]
    on_x = (X == hx0) | (X == hx1)
    on_z = (Z == hz0) | (Z == hz1)
    in_x = (X >= hx0) & (X <= hx1)
    in_z = (Z >= hz0) & (Z <= hz1)
    return (on_x & in_z) | (on_z & in_x)


def block_mean(tile_array, tile_bbox, band, acc_sum, acc_n):
    """Accumulate one swissALTI3D tile into a band: every tile pixel (row 0 at the bbox's north edge, z0) adds its
    height to the band sample it falls nearest to, so the band's height is the mean of the tile pixels under it."""
    x0, z0, x1, z1 = tile_bbox
    rows, cols = np.asarray(tile_array).shape
    xs = x0 + (np.arange(cols) + 0.5) * (x1 - x0) / cols
    zs = z0 + (np.arange(rows) + 0.5) * (z1 - z0) / rows
    ii = np.round((xs - band["x0"]) / band["step"]).astype(int)   # tile column -> band column
    jj = np.round((zs - band["z0"]) / band["step"]).astype(int)   # tile row -> band row
    valid = (ii[None, :] >= 0) & (ii[None, :] < band["w"]) & (jj[:, None] >= 0) & (jj[:, None] < band["h"]) \
        & np.isfinite(tile_array)
    r, c = valid.nonzero()
    np.add.at(acc_sum, (jj[r], ii[c]), np.asarray(tile_array, np.float64)[r, c])
    np.add.at(acc_n, (jj[r], ii[c]), 1.0)


def fill_missing(swiss_abs, cop_abs):
    """Heights where swissALTI3D reached, Copernicus (shifted by terrain.dgm_shift's median overlap difference)
    where it did not. Both grids absolute (m a.s.l.); returns (filled, shift)."""
    shift = terrain.dgm_shift(swiss_abs, cop_abs)
    out = np.asarray(swiss_abs, np.float64).copy()
    hole = np.isnan(out) & np.isfinite(cop_abs)
    out[hole] = np.asarray(cop_abs, np.float64)[hole] + shift
    return out, shift


def flatten_water(heights, classes):
    """Heights with every 4-connected water component sitting flat at its minimum, so the lake runs out of the
    frame as a lake, not as a meadow slope. No-sample cells stay no-sample."""
    from scipy import ndimage
    out = np.array(heights, dtype=np.float64, copy=True)
    labelled, count = ndimage.label(np.asarray(classes) == CLASS_WATER,
                                    structure=np.array([[0, 1, 0], [1, 1, 1], [0, 1, 0]]))
    for k in range(1, count + 1):
        component = labelled == k
        finite = component & np.isfinite(out)
        if finite.any():
            out[finite] = np.min(out[finite])
    return out


def rasterise_classes(band, polygons_by_class) -> np.ndarray:
    """The land-use class of every band sample: each class's polygons rasterised in PAINT_ORDER over the sample
    points, so the later class wins where they overlap."""
    from affine import Affine
    from rasterio import features
    step = band["step"]
    transform = Affine(step, 0.0, band["x0"] - step / 2, 0.0, step, band["z0"] - step / 2)
    shape = (band["h"], band["w"])
    out = np.full(shape, CLASS_OPEN, np.uint8)
    for cls in PAINT_ORDER:
        shapes = [(geometry, cls) for geometry in polygons_by_class.get(cls, []) if not geometry.is_empty]
        if not shapes:
            continue
        painted = features.rasterize(shapes, out_shape=shape, transform=transform, fill=CLASS_OPEN, dtype=np.uint8)
        out[painted == cls] = cls
    return out


def read_zth(path: Path):
    """A ZTH1 file (js/zuerich-zth.js): ({w, h, step, x0, z0, off}, heights in metres as (h, w))."""
    data = Path(path).read_bytes()
    if data[:4] != b"ZTH1":
        raise SystemExit(f"{path}: not a ZTH1 file")
    n = struct.unpack_from("<I", data, 4)[0]
    hdr = json.loads(data[8:8 + n])
    w, h = hdr["w"], hdr["h"]
    v = np.frombuffer(data, "<u2", w * h, 8 + n)
    return hdr, ((round(hdr["off"] * 100) + v.astype(np.int64)) / 100.0).reshape(h, w)


def _bilinear(hdr, heights, X, Z):
    """The coarse grid's height at (X, Z), NaN outside it. The far edge line (fx = w-1) is the last cell's far
    corner, so the frame's edge samples interpolate instead of falling out (the rim lies exactly on it)."""
    fx = (np.asarray(X) - hdr["x0"]) / hdr["step"]
    fz = (np.asarray(Z) - hdr["z0"]) / hdr["step"]
    inside = (fx >= 0) & (fz >= 0) & (fx <= hdr["w"] - 1) & (fz <= hdr["h"] - 1)
    i = np.clip(np.floor(fx).astype(int), 0, hdr["w"] - 2)
    j = np.clip(np.floor(fz).astype(int), 0, hdr["h"] - 2)
    tx, ty = fx - i, fz - j
    a = heights[j, i]
    b = heights[j, i + 1]
    c = heights[j + 1, i]
    d = heights[j + 1, i + 1]
    out = (a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty
    return np.where(inside, out, np.nan)


def copy_coarse_rim(band, heights, coarse_hdr, coarse_h):
    """Band 0's rim takes the coarse grid's height at the frame edge, so the ring joins the frame's coarse terrain
    exactly (the acceptance: |rim - coarse| <= 0.05 m)."""
    rim = rim_mask(band)
    X, Z = band_grid(band)
    heights[rim] = _bilinear(coarse_hdr, coarse_h, X[rim], Z[rim])


def ridge_record(points, az=RIDGE_AZ, start=RIDGE_FROM, stop=RIDGE_TO) -> dict:
    """The ridge points of ridge_layers with the layout encode_zhr writes into the ZHR1 header."""
    return {"layers": RIDGE_LAYERS, "az": az, "from": start, "to": stop, "points": points}


def ridge_grid(centre, stop=RIDGE_TO, step=RIDGE_STEP) -> dict:
    """The square grid the ridge DEM must cover: `stop` around `centre` at the ridge step, as backdrop.copernicus_dem
    takes it (beyond its box the DEM clamps to the edge, which would plant fake ridges on the border)."""
    cx, cz = centre
    side = int(math.ceil(2 * stop / step)) + 1
    return {"x0": cx - stop, "z0": cz - stop, "w": side, "h": side, "step": step}


def ridge_layers(dem_at, centre, az=RIDGE_AZ, start=RIDGE_FROM, stop=RIDGE_TO, step=RIDGE_STEP) -> np.ndarray:
    """The Alps as up to RIDGE_LAYERS ridge points per azimuth (0 = north = -z, clockwise): layer 0 is the horizon
    (the highest elevation angle between `start` and `stop`), a secondary layer the highest local maximum that is
    RIDGE_MIN_ANGLE degrees lower and RIDGE_MIN_GAP metres nearer than the layer above it. Points as (x, y, z) in
    world coordinates (y as dem_at answers), NaN where there is no such ridge."""
    cx, cz = centre
    ds = np.arange(start, stop + step / 2, step)
    out = np.full((RIDGE_LAYERS, az, 3), np.nan, np.float32)
    for a in range(az):
        sx, sz = math.sin(math.radians(a * 360.0 / az)), -math.cos(math.radians(a * 360.0 / az))
        y = np.asarray(dem_at(cx + sx * ds, cz + sz * ds), np.float64)
        angle = np.full(ds.shape, -np.inf)
        finite = np.isfinite(y)
        angle[finite] = np.degrees(np.arctan2(y[finite], ds[finite]))
        candidates = [i for i in range(ds.size)
                      if angle[i] > 0 and np.isfinite(angle[i])
                      and (i == 0 or angle[i] > angle[i - 1]) and (i == ds.size - 1 or angle[i] >= angle[i + 1])]
        picked = []
        for layer in range(RIDGE_LAYERS):
            if layer == 0:
                pool = candidates
            else:
                above = picked[layer - 1]
                pool = [i for i in candidates
                        if ds[i] <= ds[above] - RIDGE_MIN_GAP and angle[i] <= angle[above] - RIDGE_MIN_ANGLE]
            if not pool:
                break
            picked.append(max(pool, key=lambda i: (angle[i], ds[i])))
            i = picked[layer]
            out[layer, a] = (cx + sx * ds[i], y[i], cz + sz * ds[i])
    return out


def _num(v):
    """A JSON number as JavaScript prints it: integral values without the trailing .0."""
    v = float(v)
    return int(v) if v.is_integer() else v


def _js_round(v):
    """JavaScript's Math.round: halves round towards positive infinity."""
    return math.floor(v + 0.5)


def encode_zhr(header, bands, ridges) -> bytes:
    """The ZHR1 file, byte-identical to js/zuerich-horizon-data.js encodeZhr on the same input. Fails (SystemExit)
    above MAX_BYTES."""
    hdr = {"base": _num(header["base"]), "q": _num(header["q"]), "hole": [_num(v) for v in header["hole"]],
           "bands": [{"x0": _num(b["x0"]), "z0": _num(b["z0"]), "w": int(b["w"]), "h": int(b["h"]),
                      "step": _num(b["step"]), "off": _num(b["off"]),
                      "hole": None if b["hole"] is None else [_num(v) for v in b["hole"]]} for b in bands],
           "ridges": {"layers": int(ridges["layers"]), "az": int(ridges["az"]),
                      "from": _num(ridges["from"]), "to": _num(ridges["to"])}}
    text = json.dumps(hdr, separators=(",", ":"), allow_nan=False)
    padded = text + " " * ((4 - len(text) % 4) % 4)
    out = bytearray(b"ZHR1" + struct.pack("<I", len(padded)) + padded.encode("ascii"))
    for band in bands:
        samples = int(band["w"]) * int(band["h"])
        heights = np.asarray(band["heights"], np.float64).ravel()
        if heights.size != samples:
            raise SystemExit(f"band has {heights.size} samples for {int(band['w'])} x {int(band['h'])}")
        values = np.where(np.isnan(heights), MAX_SAMPLE, np.floor((heights - float(band["off"])) / float(header["q"]) + 0.5))
        bad = ~np.isnan(heights) & ((values < 0) | (values > MAX_SAMPLE - 1))
        if bad.any():
            raise SystemExit(f"{int(bad.sum())} heights out of the {_num(header['q'])} grid over off {band['off']}")
        out += values.astype("<u2").tobytes()
        out += np.asarray(band["classes"], np.uint8).ravel().tobytes()
        if samples % 2:
            out += b"\0"
    out += np.asarray(ridges["points"], np.float32).ravel().astype("<f4").tobytes()
    if len(out) > MAX_BYTES:
        raise SystemExit(f"horizon.zhr is {len(out)} bytes, over the {MAX_BYTES:,} byte budget")
    return bytes(out)


def classify_landuse(tags) -> int | None:
    """The land-use class of an OSM area's tags (A5: OSM landuse/natural, no extra country download)."""
    landuse, natural = tags.get("landuse", ""), tags.get("natural", "")
    if landuse in LANDUSE_FOREST or natural in ("wood", "scrub"):
        return CLASS_FOREST
    if landuse in LANDUSE_BUILT:
        return CLASS_BUILTUP
    if natural == "water" or "water" in tags or landuse in LANDUSE_WATER:
        return CLASS_WATER
    return None


def land_polygons(pbf: Path, frame: Frame) -> dict[int, list]:
    """The extract's land-use polygons per class, in world coordinates (shapely, x = east, z = south)."""
    import osmium
    import shapely   # shapely.transform is a function in shapely 2, not a module
    import shapely.wkb

    def to_game(geom):
        def f(xy):
            x, z = frame.to_game(xy[:, 0], xy[:, 1])
            return np.column_stack([x, z])
        return shapely.transform(geom, f)

    fab = osmium.geom.WKBFactory()
    out = {cls: [] for cls in (CLASS_FOREST, CLASS_WATER, CLASS_BUILTUP)}
    processor = osmium.FileProcessor(str(pbf)).with_locations().with_areas(
        osmium.filter.KeyFilter("landuse", "natural", "water"))
    counted = 0
    for o in processor:
        if not o.is_area():
            continue
        cls = classify_landuse(dict(o.tags))
        if cls is None:
            continue
        try:
            geom = shapely.wkb.loads(fab.create_multipolygon(o))
        except (RuntimeError, osmium.InvalidLocationError):
            continue
        for poly in getattr(geom, "geoms", [geom]):
            if isinstance(poly, shapely.Polygon) and not poly.is_empty:
                out[cls].append(to_game(poly))
                counted += 1
    log(f"OSM land use: {counted} polygons")
    return out


def _swiss_into_bands(bands, frame: Frame, cache: Path):
    """swissALTI3D (a.s.l.) into both bands, stripe by stripe (SWISS_STRIPE of world z) so the cache never holds
    more than one stripe: each tile is downloaded, block-meaned into the bands and deleted again."""
    import rasterio
    for band in bands:
        band["sum"] = np.zeros((band["h"], band["w"]))
        band["n"] = np.zeros((band["h"], band["w"]))
    big = bands[1]
    z0, z1 = big["z0"], big["z0"] + (big["h"] - 1) * big["step"]
    e0, n0 = frame.e0, frame.n0
    for stripe in np.arange(z0, z1, SWISS_STRIPE):
        zs, zn = stripe, min(stripe + SWISS_STRIPE + 1000.0, z1)
        corners = frame.game_to_lonlat(np.array([big["x0"], big["x0"], big["x0"] + (big["w"] - 1) * big["step"],
                                                 big["x0"] + (big["w"] - 1) * big["step"]]),
                                       np.array([zs, zn, zs, zn]))
        bbox = (corners[0].min(), corners[1].min(), corners[0].max(), corners[1].max())
        paths = terrain.swiss_tiles(bbox, cache / "swissalti3d")
        log(f"  stripe z {zs:.0f}..{zn:.0f}: {len(paths)} tiles")
        for path in paths:
            with rasterio.open(path) as ds:
                array = ds.read(1).astype(np.float64)
                if ds.nodata is not None:
                    array[array == ds.nodata] = np.nan
                left, bottom, right, top = ds.bounds
            tile_bbox = (left - e0, n0 - top, right - e0, n0 - bottom)   # x0, z0 (north), x1, z1 (south)
            for band in bands:
                block_mean(array, tile_bbox, band, band["sum"], band["n"])
            path.unlink()
    for band in bands:
        with np.errstate(invalid="ignore", divide="ignore"):
            band["swiss"] = np.where(band["n"] > 0, band["sum"] / band["n"], np.nan)


def build(index_path: Path, coarse_path: Path, extract: Path, cache: Path, out_path: Path) -> bytes:
    index = json.loads(Path(index_path).read_text())
    frame, origin, base = index["frame"], index["origin"], float(index["base"])
    f = Frame(origin["lat"], origin["lon"])
    bands = bands_for(frame)

    log("swissALTI3D stripes")
    _swiss_into_bands(bands, f, cache)
    log("Copernicus fallback")
    dem_at, _ = backdrop.copernicus_dem(f, bands[1], cache)
    for band in bands:
        X, Z = band_grid(band)
        filled, shift = fill_missing(band["swiss"], np.asarray(dem_at(X, Z), np.float64))
        band["heights"] = mask_no_samples(band, filled - base)
        log(f"  band {band['step']:.0f} m: shift {shift:+.2f} m, {int(np.isnan(band['swiss']).sum())} samples from Copernicus")

    log("land-use classes")
    polygons = land_polygons(extract, f)
    for band in bands:
        band["classes"] = rasterise_classes(band, polygons)

    log("water flattening, rim")
    for band in bands:
        band["heights"] = flatten_water(band["heights"], band["classes"])
    coarse_hdr, coarse_h = read_zth(coarse_path)
    copy_coarse_rim(bands[0], bands[0]["heights"], coarse_hdr, coarse_h)

    log("Alps ridges")
    centre = ((frame["x0"] + frame["x1"]) / 2, (frame["z0"] + frame["z1"]) / 2)
    ridge_dem_at, _ = backdrop.copernicus_dem(f, ridge_grid(centre), cache)
    ridges = ridge_record(ridge_layers(lambda X, Z: np.asarray(ridge_dem_at(X, Z), np.float64) - base, centre))

    for band in bands:
        low = np.nanmin(band["heights"])
        band["off"] = math.floor(low / Q) * Q
    out = encode_zhr({"base": base, "q": Q,
                     "hole": [frame["x0"], frame["z0"], frame["x1"], frame["z1"]]}, bands, ridges)
    Path(out_path).write_bytes(out)
    log(f"{out_path}: {len(out):,} bytes")
    return out


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="the Zürich PoC's horizon ring (ZHR1, #1657)")
    ap.add_argument("--index", type=Path, required=True, help="poc/webgpu-zuerich/data/index.json")
    ap.add_argument("--coarse", type=Path, required=True, help="poc/webgpu-zuerich/data/coarse.zth (the rim heights)")
    ap.add_argument("--extract", type=Path, required=True, help="an OSM extract covering the 25 km square")
    ap.add_argument("--cache", type=Path, default=Path("cache"))
    ap.add_argument("--out", type=Path, required=True, help="the horizon.zhr to write")
    a = ap.parse_args(argv)
    build(a.index, a.coarse, a.extract, a.cache, a.out)
    return 0


if __name__ == "__main__":
    sys.exit(main())
