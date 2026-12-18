#!/usr/bin/env python3
"""Map Madness pipeline, step 1: terrain.

Builds one game heightmap from official elevation models on both sides of the Rhine:

  * Switzerland: swisstopo swissALTI3D (2 m GeoTIFF tiles, downloaded automatically via the STAC API)
  * Baden-Wuerttemberg: LGL DGM1 (1 m, downloaded manually from the LGL Open GeoData portal
    into a folder; GeoTIFF, ASC or XYZ are accepted)

Output: a single .mmh file (Map Madness Heightmap, MMH2 (#2166): centimetre heights as
row-wise int16 deltas in two byte planes, see pipeline/mmh.py) the game loads directly.

Row 0 is the northern edge, column 0 the western edge. Heights are metres relative to
`base` (default: the Rhine water level at Sisseln), so the valley floor sits near 0.

Game coordinates: x = east, z = south, in metres, origin at `--origin` (lat/lon).

Usage:
    python terrain.py --out ../data/terrain_hochrhein.mmh
    python terrain.py --bbox 7.90 47.53 8.03 47.58 --step 8 --dgm-dir ~/geodata/lgl_dgm1
    python terrain.py --overlay ../data/terrain_hochrhein.mmh --lgl --out ../data/terrain_hochrhein.mmh

Licences (attribution required in the game credits):
    swissALTI3D: (c) swisstopo
    DGM1: Datenquelle: LGL, www.lgl-bw.de, dl-de/by-2-0
"""
from __future__ import annotations

import argparse
import io
import shutil
import sys
import zipfile
from pathlib import Path

import numpy as np
import requests
import rasterio
from rasterio.io import MemoryFile
from rasterio.transform import from_origin
from rasterio.warp import Resampling, reproject
from pyproj import CRS, Transformer

from geo import DEFAULT_BBOX, DEFAULT_ORIGIN, Frame, grid_for
from mmh import read_mmh, write_mmh

STAC = "https://data.geo.admin.ch/api/stac/v0.9/collections/{}/items"
STAC_ITEMS = STAC.format("ch.swisstopo.swissalti3d")
LV95 = CRS.from_epsg(2056)      # Swiss grid, metric; used as the game's working frame
ETRS_UTM32 = CRS.from_epsg(25832)  # LGL data

NODATA = 0.0                                     # a no-data sample in an .mmh: filled with base, then base subtracted
LGL_SOURCE = "DGM1 Datenquelle: LGL, www.lgl-bw.de, dl-de/by-2-0 (resampled to 8 m)"

# Defaults: the prototype's region and origin live in geo.py (shared with the OSM step).
DEFAULT_BASE = 284.0                             # m above sea level, Rhine water level near Sisseln (approx.)


def log(msg: str) -> None:
    print(msg, file=sys.stderr, flush=True)


# ---------- Switzerland: swissALTI3D via STAC ----------

def swiss_tiles(bbox, cache: Path, gsd: float = 2.0, collection: str = "ch.swisstopo.swissalti3d") -> list[Path]:
    """Newest tile per 1 km square of a swisstopo STAC raster collection (swissALTI3D; swissSURFACE3D raster for #17)."""
    cache.mkdir(parents=True, exist_ok=True)
    params = {"bbox": ",".join(f"{v:.6f}" for v in bbox), "limit": 100}
    items, url = [], STAC.format(collection)
    while url:
        r = requests.get(url, params=params, timeout=60)
        r.raise_for_status()
        data = r.json()
        items += data.get("features", [])
        url = next((l["href"] for l in data.get("links", []) if l.get("rel") == "next"), None)
        params = None  # the next link already carries the query
    # several survey years per tile: keep the newest per tile id
    newest: dict[str, tuple[str, str]] = {}
    for it in items:
        for asset in it.get("assets", {}).values():
            href = asset.get("href", "")
            if not href.endswith(".tif") or asset.get("gsd", asset.get("eo:gsd")) not in (gsd, None):
                continue
            if f"_{gsd:g}_" not in Path(href).name:
                continue
            # name pattern: swissalti3d_<year>_<E>-<N>_<gsd>_2056_5728.tif (swisssurface3d-raster_... alike)
            parts = Path(href).stem.split("_")
            tile_id, year = parts[2], parts[1]
            if tile_id not in newest or year > newest[tile_id][0]:
                newest[tile_id] = (year, href)
    log(f"{collection}: {len(newest)} tiles at {gsd:g} m")
    paths = []
    for _, href in sorted(newest.values()):
        dst = cache / Path(href).name
        if not dst.exists():
            log(f"  download {dst.name}")
            with requests.get(href, stream=True, timeout=300) as r:
                r.raise_for_status()
                tmp = dst.with_suffix(".part")
                with open(tmp, "wb") as f:
                    for chunk in r.iter_content(1 << 20):
                        f.write(chunk)
                tmp.rename(dst)
        paths.append(dst)
    return paths


# ---------- Germany: LGL DGM1 from a local folder ----------

DGM1_URL = "https://opengeodata.lgl-bw.de/data/dgm/dgm1_32_{}_2_bw.zip"   # 2 km tiles, south-west corner in km, E odd, N even
_LV95_TO_UTM32 = None


def dgm1_tiles(hdr: dict) -> list[str]:
    """Ids 'E_N' of the LGL DGM1 2 km tiles that touch the grid of an .mmh header (tiles outside BW 404 later)."""
    global _LV95_TO_UTM32
    _LV95_TO_UTM32 = _LV95_TO_UTM32 or Transformer.from_crs(LV95, ETRS_UTM32, always_xy=True)
    s = hdr["step"]
    xs = np.linspace(hdr["x0"], hdr["x0"] + (hdr["w"] - 1) * s, 20)
    zs = np.linspace(hdr["z0"], hdr["z0"] + (hdr["h"] - 1) * s, 20)
    X, Z = np.meshgrid(xs, zs)
    ue, un = _LV95_TO_UTM32.transform(hdr["origin"]["E"] + X.ravel(), hdr["origin"]["N"] - Z.ravel())
    emin, emax, nmin, nmax = ue.min() / 1000, ue.max() / 1000, un.min() / 1000, un.max() / 1000
    e0 = int(np.floor((emin - 1) / 2)) * 2 + 1
    n0 = int(np.floor(nmin / 2)) * 2
    return [f"{e}_{n}" for e in range(e0, int(np.floor(emax)) + 1, 2) for n in range(n0, int(np.floor(nmax)) + 1, 2)]


def _fetch(get, url: str, tries: int):
    """Bytes of url, None on 404 (outside Baden-Wuerttemberg); other errors retried, the last one raised."""
    for k in range(tries):
        try:
            r = get(url, timeout=300)
            if r.status_code == 404:
                return None
            r.raise_for_status()
            return r.content
        except requests.RequestException:
            if k == tries - 1:
                raise
            log(f"  retry {url}")


def _unpack_xyz(data: bytes, dst: Path) -> None:
    part = dst.with_name(dst.name + ".part")
    shutil.rmtree(part, ignore_errors=True)
    part.mkdir(parents=True)
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        for m in z.namelist():
            if m.lower().endswith(".xyz"):
                (part / Path(m).name).write_bytes(z.read(m))      # basename only: no paths from the archive
    part.rename(dst)


def download_dgm1(ids, folder: Path, get=requests.get, tries: int = 3) -> list[str]:
    """Download and unpack each DGM1 tile once into folder/dgm1_32_<id>_2_bw/; returns the ids present."""
    folder.mkdir(parents=True, exist_ok=True)
    have = []
    for tid in ids:
        dst = folder / f"dgm1_32_{tid}_2_bw"
        if not dst.is_dir():
            data = _fetch(get, DGM1_URL.format(tid), tries)
            if data is None:
                continue
            log(f"  DGM1 {tid}")
            _unpack_xyz(data, dst)
        have.append(tid)
    return have


def xyz_to_dataset(path: Path, crs: CRS):
    """Read a regular-grid XYZ file (x y z per line) into an in-memory raster."""
    arr = np.loadtxt(path, dtype=np.float64)
    xs, ys = np.unique(arr[:, 0]), np.unique(arr[:, 1])
    res = float(np.median(np.diff(xs)))
    grid = np.full((len(ys), len(xs)), np.nan, dtype=np.float32)
    ci = np.rint((arr[:, 0] - xs[0]) / res).astype(int)
    ri = np.rint((ys[-1] - arr[:, 1]) / res).astype(int)
    grid[ri, ci] = arr[:, 2]
    transform = from_origin(xs[0] - res / 2, ys[-1] + res / 2, res, res)
    mem = MemoryFile()
    ds = mem.open(driver="GTiff", height=grid.shape[0], width=grid.shape[1], count=1,
                  dtype="float32", crs=crs, transform=transform, nodata=np.nan)
    ds.write(grid, 1)
    return ds


def german_datasets(folder: Path | None):
    if not folder:
        return []
    folder = folder.expanduser()
    if not folder.is_dir():
        log(f"DGM folder not found: {folder} (German side stays empty)")
        return []
    out = []
    for p in sorted(folder.rglob("*")):
        if any(part.endswith(".part") for part in p.parts):
            continue
        suf = p.suffix.lower()
        if suf in (".tif", ".tiff", ".asc"):
            ds = rasterio.open(p)
            if ds.crs is None:
                log(f"  {p.name}: no CRS, assuming EPSG:25832")
            out.append((ds, ds.crs or ETRS_UTM32))
        elif suf == ".xyz":
            out.append((xyz_to_dataset(p, ETRS_UTM32), ETRS_UTM32))
    log(f"LGL DGM1: {len(out)} tiles from {folder}")
    return out


# ---------- merge: swissALTI3D first, DGM1 shifted onto it (#1161) ----------

def dgm_shift(swiss_abs: np.ndarray, dgm_abs: np.ndarray) -> float:
    """Median of swiss - dgm where both have data (LN02 vs NHN plus model difference, ~+0.3 m on the Hochrhein)."""
    both = np.isfinite(swiss_abs) & np.isfinite(dgm_abs)
    if not both.any():
        return 0.0
    return round(float(np.median(swiss_abs[both].astype(np.float64) - dgm_abs[both])), 2)


def fill_holes(swiss_abs: np.ndarray, dgm_abs: np.ndarray):
    """Swiss heights where present, else DGM1 + shift; NaN where neither has data."""
    shift = dgm_shift(swiss_abs, dgm_abs)
    out = swiss_abs.copy()
    hole = np.isnan(out) & np.isfinite(dgm_abs)
    out[hole] = dgm_abs[hole] + shift
    return out, shift


def overlay(rel: np.ndarray, base: float, dgm_abs: np.ndarray):
    """Fill only the no-data samples (exactly 0.0) of an existing .mmh; every other sample stays bit-identical."""
    measured = rel != NODATA
    swiss_abs = np.where(measured, rel.astype(np.float64) + base, np.nan)
    shift = dgm_shift(swiss_abs, dgm_abs)
    out = rel.astype(np.float32, copy=True)
    fill = ~measured & np.isfinite(dgm_abs)
    out[fill] = (dgm_abs[fill].astype(np.float64) + shift - base).astype(np.float32)
    return out, shift, int(fill.sum())


# ---------- merge onto the game grid ----------

def grid_transform(hdr: dict):
    s = hdr["step"]
    return from_origin(hdr["origin"]["E"] + hdr["x0"] - s / 2, hdr["origin"]["N"] - hdr["z0"] + s / 2, s, s)


def paint(out: np.ndarray, src_ds, src_crs, dst_transform) -> bool:
    """Reproject one tile onto the grid and fill the NaN cells of out with it; True if it filled any."""
    tmp = np.full(out.shape, np.nan, dtype=np.float32)
    reproject(source=rasterio.band(src_ds, 1), destination=tmp,
              src_transform=src_ds.transform, src_crs=src_crs, src_nodata=src_ds.nodata,
              dst_transform=dst_transform, dst_crs=LV95, dst_nodata=np.nan,
              resampling=Resampling.bilinear)
    hole = np.isnan(out) & ~np.isnan(tmp)
    out[hole] = tmp[hole]
    return bool(hole.any())


def sample(bbox, origin, step, cache: Path, dgm_dir: Path | None):
    """Absolute heights (m a.s.l.) on the game grid, NaN where no source has data; base 0, min/max still unset."""
    frame = Frame(*origin)
    e0, n0 = frame.e0, frame.n0
    g = grid_for(bbox, frame, step)
    x0, znorth, w, h = g["x0"], g["z0"], g["w"], g["h"]
    dst_transform = from_origin(e0 + x0 - step / 2, n0 - znorth + step / 2, step, step)
    log(f"grid {w} x {h} at {step:g} m ({(w - 1) * step / 1000:.1f} x {(h - 1) * step / 1000:.1f} km)")

    out = np.full((h, w), np.nan, dtype=np.float32)
    sources = []
    for p in swiss_tiles(bbox, cache / "swissalti3d"):
        with rasterio.open(p) as ds:
            if paint(out, ds, ds.crs or LV95, dst_transform) and "swissALTI3D (c) swisstopo" not in sources:
                sources.append("swissALTI3D (c) swisstopo")
    de = np.full((h, w), np.nan, dtype=np.float32)
    for ds, crs in german_datasets(dgm_dir):
        paint(de, ds, crs, dst_transform)
        ds.close()

    header = {
        "format": "MMH2", "w": w, "h": h, "step": step,
        "x0": float(x0), "z0": float(znorth),          # game coords of sample [0,0] (north-west corner)
        "origin": {"lat": origin[0], "lon": origin[1], "E": e0, "N": n0, "crs": "EPSG:2056"},
        "base": 0.0, "min": None, "max": None,
        "bbox": list(bbox), "sources": sources,
    }
    if np.isfinite(de).any():
        out, shift = fill_holes(out, de)
        sources.append(LGL_SOURCE)
        header["dgmShift"] = shift
        log(f"DGM1 shifted by {shift:+.2f} m onto swissALTI3D")
    return header, out


def build(bbox, origin, step, base, cache: Path, dgm_dir: Path | None):
    header, out = sample(bbox, origin, step, cache, dgm_dir)
    missing = float(np.isnan(out).mean())
    if missing > 0:
        log(f"{missing:.1%} of the grid has no data (outside Switzerland without DGM1 tiles?) -> filled with base")
        out[np.isnan(out)] = base
    out -= base
    return {**header, "base": base, "min": float(out.min()), "max": float(out.max())}, out


def dgm_on_grid(hdr: dict, datasets) -> np.ndarray:
    out = np.full((hdr["h"], hdr["w"]), np.nan, dtype=np.float32)
    t = grid_transform(hdr)
    for ds, crs in datasets:
        paint(out, ds, crs, t)
        ds.close()
    return out


def overlay_file(path: Path, dgm_dir: Path | None):
    """#1161: the .mmh at path with its no-data samples filled from DGM1; every measured sample unchanged."""
    hdr, rel = read_mmh(path)
    out, shift, n = overlay(np.array(rel), hdr["base"], dgm_on_grid(hdr, german_datasets(dgm_dir)))
    log(f"overlay: {n} no-data samples filled from DGM1, shift {shift:+.2f} m, "
        f"{float((out == NODATA).mean()):.1%} of the grid still no-data")
    header = {**hdr, "min": float(out.min()), "max": float(out.max())}
    if n:                                              # nothing filled: no LGL attribution, no fabricated shift
        header["sources"] = [s for s in hdr.get("sources", []) if s != LGL_SOURCE] + [LGL_SOURCE]
        header["dgmShift"] = shift
    return header, out


def grid_header(bbox, origin, step) -> dict:
    frame = Frame(*origin)
    return {**grid_for(bbox, frame, step), "step": step, "origin": {"E": frame.e0, "N": frame.n0}}


def lgl_folder(hdr: dict, cache: Path) -> Path:
    folder = cache / "lgl_dgm1"
    have = download_dgm1(dgm1_tiles(hdr), folder)
    log(f"LGL DGM1: {len(have)} tiles in {folder}")
    return folder


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--bbox", nargs=4, type=float, metavar=("W", "S", "E", "N"), default=DEFAULT_BBOX, help="lon/lat bounding box")
    ap.add_argument("--origin", nargs=2, type=float, metavar=("LAT", "LON"), default=DEFAULT_ORIGIN, help="game origin")
    ap.add_argument("--step", type=float, default=8.0, help="grid spacing in metres (default 8; the game draws a 16 m mesh)")
    ap.add_argument("--base", type=float, default=DEFAULT_BASE, help="height that becomes 0 in the game (m a.s.l.)")
    ap.add_argument("--dgm-dir", type=Path, default=None, help="folder with LGL DGM1 tiles (German side)")
    ap.add_argument("--lgl", action="store_true", help="#1161: download the LGL DGM1 tiles for the grid into CACHE/lgl_dgm1 and use them")
    ap.add_argument("--overlay", type=Path, default=None,
                    help="#1161: fill only the no-data samples of this .mmh with DGM1; every other sample stays bit-identical")
    ap.add_argument("--cache", type=Path, default=Path("cache"), help="download cache")
    ap.add_argument("--out", type=Path, default=Path("terrain_hochrhein.mmh"))
    a = ap.parse_args(argv)
    if a.overlay:
        dgm = lgl_folder(read_mmh(a.overlay)[0], a.cache) if a.lgl else a.dgm_dir
        header, heights = overlay_file(a.overlay, dgm)
    else:
        dgm = lgl_folder(grid_header(tuple(a.bbox), tuple(a.origin), a.step), a.cache) if a.lgl else a.dgm_dir
        header, heights = build(tuple(a.bbox), tuple(a.origin), a.step, a.base, a.cache, dgm)
    write_mmh(a.out, header, heights, fmt="MMH2")
    return 0


if __name__ == "__main__":
    sys.exit(main())
