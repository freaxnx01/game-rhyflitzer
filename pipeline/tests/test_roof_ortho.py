"""#1338: roof colours sampled from the SWISSIMAGE orthophoto (pipeline/roof_ortho.py)."""
import copy
from types import SimpleNamespace

import numpy as np
import pytest
import rasterio
import requests
from rasterio.transform import from_origin

import roof_ortho as R

RECT = (2600000, 1200000, 2600040, 1200040)          # 40 x 40 m of LV95, 20 x 20 px at 2 m
FRAME = SimpleNamespace(e0=2600000, n0=1200040)      # game (10, 10) -> LV95 (2600010, 1200030)


def write_tif(path, e0, n1, img):
    """A 3-band uint8 GeoTIFF, EPSG:2056, 2 m pixels, west edge e0, north edge n1."""
    with rasterio.open(path, "w", driver="GTiff", width=img.shape[2], height=img.shape[1], count=3,
                       dtype="uint8", crs="EPSG:2056", transform=from_origin(e0, n1, 2.0, 2.0)) as ds:
        ds.write(img)
    return path


def red_block_mosaic(tmp_path):
    """A 40 x 40 m mosaic: the 20 x 20 m block E 2600010..2600030, N 1200010..1200030 in (180, 60, 40)."""
    img = np.zeros((3, 20, 20), np.uint8)
    img[:] = 50
    img[0, 5:15, 5:15] = 180
    img[1, 5:15, 5:15] = 60
    img[2, 5:15, 5:15] = 40
    return R.mosaic([write_tif(tmp_path / "a.tif", 2600000, 1200040, img)], RECT)


def test_mosaic_places_tile_by_its_bounds(tmp_path):
    img = np.zeros((3, 10, 10), np.uint8); img[0] = 200          # red tile, 20 m square
    p = write_tif(tmp_path / "a.tif", 2600020, 1200040, img)
    m = R.mosaic([p], (2600000, 1200000, 2600040, 1200040))
    assert m.img.shape == (20, 20, 3)
    assert tuple(m.img[0, 10]) == (200, 0, 0) and tuple(m.img[0, 9]) == (0, 0, 0)


def test_roof_colour_is_the_median_inside_the_shrunk_footprint(tmp_path):
    m = red_block_mosaic(tmp_path)
    ring = [(2600010, 1200030), (2600030, 1200030), (2600030, 1200010), (2600010, 1200010)]   # exactly the red block
    assert R.roof_colour(ring, m) == "#b43c28"


def test_roof_colour_tiny_footprint_is_none(tmp_path):
    """A 3 x 3 m footprint shrinks to 1 x 1 m: under MIN_PIXELS at a 2 m ground sample distance."""
    m = red_block_mosaic(tmp_path)
    ring = [(2600010, 1200013), (2600013, 1200013), (2600013, 1200010), (2600010, 1200010)]
    assert R.roof_colour(ring, m) is None


def test_roof_colour_no_data_is_none():
    """An all-zero mosaic (outside Switzerland, the black no-data tiles): no rc, the palette stays."""
    m = R.Mosaic(np.zeros((20, 20, 3), np.uint8), 2600000, 1200040, 2.0)
    ring = [(2600010, 1200030), (2600030, 1200030), (2600030, 1200010), (2600010, 1200010)]
    assert R.roof_colour(ring, m) is None


def world_two_buildings():
    return {"buildings": [{"id": 1, "ring": [[10, 10], [30, 10], [30, 30], [10, 30]]},
                          {"id": 2, "ring": [[40, 10], [50, 10], [50, 20], [40, 20]], "rc": "#123456"}],
            "sources": ["Terrain: swissALTI3D © swisstopo"]}


def test_apply_colours_roofs_and_adds_source(tmp_path, monkeypatch):
    monkeypatch.setattr(R, "fetch_tiles", lambda *a: [write_tif(tmp_path / "a.tif", 2600000, 1200040,
                                                                np.stack([np.full((20, 20), v, np.uint8) for v in (180, 60, 40)]))])
    world = world_two_buildings()
    assert R.apply(world, FRAME, RECT, tmp_path) == 1
    assert world["buildings"][0]["rc"] == "#b43c28"
    assert R.SOURCE in world["sources"]


def test_apply_keeps_existing_rc(tmp_path, monkeypatch):
    monkeypatch.setattr(R, "fetch_tiles", lambda *a: [])
    world = world_two_buildings()
    assert R.apply(world, FRAME, RECT, tmp_path) == 0
    assert world["buildings"][1]["rc"] == "#123456"
    assert R.SOURCE not in world["sources"]


def test_apply_download_failure_leaves_world_unchanged(tmp_path, monkeypatch):
    monkeypatch.setattr(R, "fetch_tiles", lambda *a: (_ for _ in ()).throw(requests.RequestException("down")))
    world = world_two_buildings()
    before = copy.deepcopy(world)
    assert R.apply(world, FRAME, RECT, tmp_path) == 0 and world == before


def test_apply_no_tiles_leaves_world_unchanged(tmp_path, monkeypatch):
    monkeypatch.setattr(R, "fetch_tiles", lambda *a: [])
    world = world_two_buildings()
    before = copy.deepcopy(world)
    assert R.apply(world, FRAME, RECT, tmp_path) == 0 and world == before
