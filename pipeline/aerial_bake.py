#!/usr/bin/env python3
"""#2439 part 3: the per-tile driver of the Zürich aerial bake.

One pass per tile: `aerial.read_years` fetches every SWISSIMAGE survey year of the tile box (grown by MARGIN) at
0.2 m, `ground_photo` turns the 2x reduced stack into a ground colour map (`tiles/<id>.gc.webp`) and a ground
material map (`tiles/<id>.gm.png`), and the frame gets one coarse colour map (`data/ground-coarse.webp`) plus a
report. The report is written after every tile and a tile is skipped once its maps *and* its report row are there,
so a stopped run resumes where it left off without losing the acceptance numbers of what it already baked; a tile
the reader has no complete year for is left out and the run carries on. #1630's roof sampler hooks in here later.

    python pipeline/aerial_bake.py tiles --tiles poc/webgpu-zuerich/data/tiles \
        --meta poc/webgpu-zuerich/data/meta.json --index poc/webgpu-zuerich/data/index.json \
        --surfaces poc/webgpu-zuerich/data/surfaces.json

The real run reads about 3.2 GB of ranges over 40-90 minutes: run it under
`systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0`.

Licences (attribution required in the game credits):
    SWISSIMAGE: (c) swisstopo
"""
from __future__ import annotations

import argparse
import json
import sys
import warnings
from pathlib import Path

import numpy as np
import rasterio
from affine import Affine
from rasterio.errors import NotGeoreferencedWarning

import aerial
import ground_photo
from ground_photo import MAP_PX
from surface_osm import MATERIALS

# The maps are plain texel grids on purpose -- `index.json` carries the grid, the page samples by world position.
warnings.filterwarnings("ignore", category=NotGeoreferencedWarning)

MARGIN = 8.0                                     # m the tile box is grown by before the photo is read
READ_RES = 0.2                                   # m per pixel of the read; the ground core works on 2x reduced
WORK_RES = 0.4
COARSE_PX = 64                                   # px per tile in the frame's coarse colour map (8 m per texel)
QUALITY = 80                                     # the colour maps' WebP quality
SQUARE_SLACK = 10.0                              # m a km square may reach past its nominal box
SOURCE_LINE = "Ground colours: SWISSIMAGE © swisstopo"


# ---------- the tile grid ----------

def tile_box(i: int, j: int, grid: dict) -> dict:
    """The world box of tile (i, j) of `index.tile`."""
    return {"x0": grid["x0"] + i * grid["size"], "x1": grid["x0"] + (i + 1) * grid["size"],
            "z0": grid["z0"] + j * grid["size"], "z1": grid["z0"] + (j + 1) * grid["size"]}


def lv95_box(box: dict, origin: dict) -> tuple[float, float, float, float]:
    """The tile box grown by MARGIN as an LV95 (E0, N0, E1, N1) read box: E = x + origin.E, N = origin.N - z."""
    return (box["x0"] + origin["E"] - MARGIN, origin["N"] - box["z1"] - MARGIN,
            box["x1"] + origin["E"] + MARGIN, origin["N"] - box["z0"] + MARGIN)


def water_near(water: list, box: dict) -> list:
    """The water bodies whose bounding box reaches into the tile box grown by MARGIN."""
    reach = {"x0": box["x0"] - MARGIN, "x1": box["x1"] + MARGIN, "z0": box["z0"] - MARGIN, "z1": box["z1"] + MARGIN}
    return [w for w in water if w.get("rings") and ground_photo.touches_box(w["rings"][0], reach)]


def squares_under(hrefs: dict, read_box) -> dict:
    """The km squares of `aerial.hrefs_by_year` the read box touches, so a tile opens four COGs and not eighty."""
    e0, n0, e1, n1 = read_box
    out = {}
    for key, years in hrefs.items():
        east, north = (float(part) * 1000 for part in key.split("-"))
        if east - SQUARE_SLACK <= e1 and east + 1000 + SQUARE_SLACK >= e0 \
                and north - SQUARE_SLACK <= n1 and north + 1000 + SQUARE_SLACK >= n0:
            out[key] = years
    return out


# ---------- one tile ----------

def bake_tile(tile: dict, box: dict, origin: dict, hrefs: dict, areas: list, out_dir: Path,
              read=aerial.read_years, water: list = ()) -> dict:
    """Bake the tile's two ground maps into `out_dir` and report how the bake went.

    The report row is `{"years", "usable", "agreement", "excludedShare", "pixels", "agree", "excluded", "matrix"}`:
    the survey years the maps are made of, the share of ground pixels at least one year shows in the light, and how
    often the photo rule agrees with the OSM prior -- over the prior classes it can output, so not over soil or sett
    (`excluded` texels, `excludedShare` of the prior). A tile without a single complete year writes
    nothing and reports `{"years": []}`.
    """
    years = {year: _reduce(rgb) for year, rgb in read(lv95_box(box, origin), hrefs, READ_RES).items()}
    if not years:
        return {"years": []}
    margin_px = round(MARGIN / WORK_RES)
    shape = next(iter(years.values())).shape[1:]
    ground = ground_photo.ground_mask(tile, shape, _work_transform(box, margin_px))
    ground &= ~ground_photo.water_mask(water, shape, _work_transform(box, margin_px))     # no ground colour under water
    rgb, weight = ground_photo.composite(years, ground)
    usable = float((weight[ground] >= 1.0).mean()) if ground.any() else 0.0
    colour = ground_photo.colour_map(rgb, ground_photo.drop_outliers(rgb, weight), ground, margin_px)
    texel_grid = (MAP_PX, MAP_PX), ground_photo.texel_transform(box)
    wet = ground_photo.water_mask(water, *texel_grid)
    colour[:, wet] = np.array(ground_photo.WATER_RGB, np.uint8)[:, None]

    green = sum(aerial.exg(year) > aerial.VEG_EXG for year in years.values()).astype(np.float32)
    photo = ground_photo.photo_rule(colour.astype(np.float32), ground_photo.sample_texels(green, margin_px))
    prior = ground_photo.prior_map(tile, areas, box)
    prior[wet] = ground_photo.NONE
    buildings = ~ground_photo.ground_mask(tile, *texel_grid) | wet                # nothing of the ground shows under a roof or water
    _write_map(out_dir / f"{tile['id']}.gc.webp", colour, "WEBP", QUALITY=QUALITY)
    _write_map(out_dir / f"{tile['id']}.gm.png", ground_photo.material_map(prior, photo, buildings)[None], "PNG")

    agree = ground_photo.agreement(prior, photo)
    share = agree["agree"] / agree["pixels"] if agree["pixels"] else 0.0
    excluded = agree["excluded"] / (agree["excluded"] + agree["pixels"]) if agree["excluded"] + agree["pixels"] else 0.0
    return {"years": sorted(years), "usable": round(usable, 4), "agreement": round(share, 4),
            "excludedShare": round(excluded, 4), **agree}


def _reduce(rgb: np.ndarray) -> np.ndarray:
    """The read window at WORK_RES: READ_RES pixels averaged 2 x 2, which is also the first denoising step."""
    bands, height, width = rgb.shape
    return rgb.reshape(bands, height // 2, 2, width // 2, 2).mean(axis=(2, 4)).round().astype(np.uint8)


def _work_transform(box: dict, margin_px: int) -> Affine:
    """The affine of the WORK_RES window in world metres; row 0 is the box's north (smallest z) edge."""
    return Affine(WORK_RES, 0.0, box["x0"] - margin_px * WORK_RES, 0.0, WORK_RES, box["z0"] - margin_px * WORK_RES)


def _write_map(path: Path, data: np.ndarray, driver: str, **options) -> None:
    """One map file, no sidecar and no world file: the page reads the texels, the grid is in `index.json`."""
    bands, height, width = data.shape
    with rasterio.Env(GDAL_PAM_ENABLED="NO"):
        with rasterio.open(path, "w", driver=driver, width=width, height=height, count=bands,
                           dtype="uint8", **options) as ds:
            ds.write(data)


# ---------- the frame ----------

def coarse_map(tiles_dir: Path, grid: dict) -> np.ndarray:
    """Every baked colour map shrunk to COARSE_PX and stitched into one map of the frame: uint8 (3, H, W)."""
    block = MAP_PX // COARSE_PX
    out = np.zeros((3, grid["rows"] * COARSE_PX, grid["cols"] * COARSE_PX), np.uint8)
    for j in range(grid["rows"]):
        for i in range(grid["cols"]):
            path = tiles_dir / f"{i}_{j}.gc.webp"
            if not path.exists():
                continue
            with rasterio.open(path) as ds:
                colour = ds.read()
            shrunk = colour.reshape(3, COARSE_PX, block, COARSE_PX, block).mean(axis=(2, 4))
            out[:, j * COARSE_PX:(j + 1) * COARSE_PX, i * COARSE_PX:(i + 1) * COARSE_PX] = shrunk.round()
    return out


def _frame_totals(rows: dict) -> dict:
    """The run's acceptance numbers over the tiles that have maps: the usable share and the photo/OSM agreement."""
    baked = [row for row in rows.values() if row.get("years")]
    pixels = sum(row["pixels"] for row in baked)
    usable = sum(row["usable"] for row in baked) / len(baked) if baked else 0.0
    agree = sum(row["agree"] for row in baked) / pixels if pixels else 0.0
    excluded = sum(row.get("excluded", 0) for row in baked)
    share = excluded / (excluded + pixels) if excluded + pixels else 0.0
    return {"tiles": len(baked), "usable": round(usable, 4), "agreement": round(agree, 4), "pixels": pixels,
            "excluded": excluded, "excludedShare": round(share, 4)}


def _write_json(path: Path, data: dict) -> None:
    path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def _load_json(path: Path, fallback: dict) -> dict:
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else fallback


def _bake_tiles(args) -> int:
    meta = json.loads(args.meta.read_text(encoding="utf-8"))
    index = json.loads(args.index.read_text(encoding="utf-8"))
    grid, origin = index["tile"], meta["origin"]
    areas = _load_json(args.surfaces, {"areas": []})["areas"] if args.surfaces else []
    hrefs = aerial.hrefs_by_year(meta["bbox"]["lonlat"])
    water = _load_json(args.meta.parent / "global.json", {"water": []})["water"]
    rows = _load_json(args.report, {"tiles": {}})["tiles"]

    ids = sorted(index["tiles"]) if args.ids is None else args.ids
    for number, id_ in enumerate(ids, start=1):
        tag = f"[{number}/{len(ids)}] {id_}"
        i, j = (int(part) for part in id_.split("_"))
        box = tile_box(i, j, grid)
        maps = [args.tiles / f"{id_}.gc.webp", args.tiles / f"{id_}.gm.png"]
        if all(path.exists() for path in maps) and rows.get(id_, {}).get("years") and not args.force:
            print(f"{tag}: maps and report row are there, skipped", file=sys.stderr)
            index["tiles"][id_]["gnd"] = 1
            continue
        tile = json.loads((args.tiles / f"{id_}.json").read_text(encoding="utf-8"))
        print(f"{tag}: reading the survey years", file=sys.stderr)
        rows[id_] = row = bake_tile(tile, box, origin, squares_under(hrefs, lv95_box(box, origin)), areas,
                                    args.tiles, read=aerial.read_years, water=water_near(water, box))
        _write_report(args.report, rows)
        if not row["years"]:
            print(f"{tag}: no complete survey year, no maps written", file=sys.stderr)
            continue
        index["tiles"][id_]["gnd"] = 1
        print(f"{tag}: {len(row['years'])} years, {row['usable']:.0%} of the ground in the light, "
              f"{row['agreement']:.0%} photo/OSM agreement", file=sys.stderr)

    _write_frame(args, index, meta, rows)
    return 0


def _write_report(path: Path, rows: dict) -> dict:
    """The report as it stands, written after every tile: a run that is killed mid-loop keeps the rows it has."""
    totals = _frame_totals(rows)
    path.parent.mkdir(parents=True, exist_ok=True)
    _write_json(path, {"tiles": rows, "frame": totals})
    return totals


def _write_frame(args, index: dict, meta: dict, rows: dict) -> None:
    """What the run leaves beside the tile maps: the coarse map, the index and meta keys, and the report."""
    index["ground"] = {"px": MAP_PX, "materials": list(MATERIALS)}
    _write_json(args.index, index)
    if SOURCE_LINE not in meta["sources"]:
        meta["sources"].append(SOURCE_LINE)
        _write_json(args.meta, meta)
    _write_map(args.tiles.parent / "ground-coarse.webp", coarse_map(args.tiles, index["tile"]), "WEBP",
               QUALITY=QUALITY)
    totals = _write_report(args.report, rows)
    print(f"{totals['tiles']} tiles baked, {totals['usable']:.0%} of the ground in the light, "
          f"{totals['agreement']:.0%} photo/OSM agreement -> {args.report}", file=sys.stderr)


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    commands = parser.add_subparsers(dest="command", required=True)
    tiles = commands.add_parser("tiles", help="bake the ground maps of every tile of the frame")
    tiles.add_argument("--tiles", required=True, type=Path, help="the tile directory the maps are written into")
    tiles.add_argument("--meta", required=True, type=Path, help="data/meta.json (origin, bbox, sources)")
    tiles.add_argument("--index", required=True, type=Path, help="data/index.json (the tile grid)")
    tiles.add_argument("--surfaces", type=Path, help="data/surfaces.json (SFC1); without it the prior has no areas")
    tiles.add_argument("--report", type=Path, default=Path("build/ground-report.json"))
    tiles.add_argument("--ids", nargs="*", help="bake these tile ids only")
    tiles.add_argument("--force", action="store_true", help="bake tiles whose maps are already there again")
    args = parser.parse_args(argv)
    return _bake_tiles(args)


if __name__ == "__main__":
    raise SystemExit(main())
