"""#1338: roof colours sampled from the SWISSIMAGE orthophoto -- mosaic, median per footprint, world patching."""
import copy
from types import SimpleNamespace

import numpy as np
import pytest
import rasterio
import requests
from rasterio.transform import from_origin

import roof_ortho as R

RECT = (2600000.0, 1200000.0, 2600040.0, 1200040.0)
FRAME = SimpleNamespace(e0=2600000.0, n0=1200040.0)      # game (10, 10) -> LV95 (2600010, 1200030): the red block's corner
RED_RING = [[10, 10], [30, 10], [30, 30], [10, 30]]      # game coordinates of the red block below


def write_tif(path, e0, n1, rgb):
    """A 3-band uint8 GeoTIFF in LV95 with 2 m pixels, north-west corner (e0, n1). rgb: (3, rows, cols)."""
    bands, rows, cols = rgb.shape
    with rasterio.open(path, "w", driver="GTiff", width=cols, height=rows, count=bands, dtype="uint8",
                       crs="EPSG:2056", transform=from_origin(e0, n1, 2.0, 2.0)) as ds:
        ds.write(rgb)
    return path


def red_block_tif(tmp_path):
    """40 x 40 m over RECT: grey 50 everywhere, a 20 x 20 m block of (180, 60, 40) in the middle."""
    img = np.full((3, 20, 20), 50, np.uint8)
    img[0, 5:15, 5:15], img[1, 5:15, 5:15], img[2, 5:15, 5:15] = 180, 60, 40
    return write_tif(tmp_path / "block.tif", 2600000, 1200040, img)


def red_block_mosaic(tmp_path):
    return R.mosaic([red_block_tif(tmp_path)], RECT)


def a_world():
    return {"sources": ["© OpenStreetMap contributors, ODbL"],
            "buildings": [{"id": 1, "ring": [list(p) for p in RED_RING]},
                          {"id": 2, "ring": [list(p) for p in RED_RING], "rc": "#123456"}]}


def test_mosaic_places_tile_by_its_bounds(tmp_path):
    img = np.zeros((3, 10, 10), np.uint8)
    img[0] = 200                                          # a red 20 m square in the mosaic's north-east quarter
    m = R.mosaic([write_tif(tmp_path / "a.tif", 2600020, 1200040, img)], RECT)
    assert m.img.shape == (20, 20, 3)
    assert tuple(m.img[0, 10]) == (200, 0, 0)
    assert tuple(m.img[0, 9]) == (0, 0, 0)


def test_roof_colour_is_the_median_inside_the_shrunk_footprint(tmp_path):
    ring = [(2600010, 1200030), (2600030, 1200030), (2600030, 1200010), (2600010, 1200010)]
    assert R.roof_colour(ring, red_block_mosaic(tmp_path)) == "#b43c28"


def test_roof_colour_tiny_footprint_is_none(tmp_path):
    ring = [(2600010, 1200013), (2600013, 1200013), (2600013, 1200010), (2600010, 1200010)]   # 3 x 3 m: 1 x 1 m shrunk
    assert R.roof_colour(ring, red_block_mosaic(tmp_path)) is None


def test_roof_colour_no_data_is_none():
    m = R.Mosaic(np.zeros((20, 20, 3), np.uint8), 2600000.0, 1200040.0, 2.0)   # outside Switzerland: a black mosaic
    ring = [(2600010, 1200030), (2600030, 1200030), (2600030, 1200010), (2600010, 1200010)]
    assert R.roof_colour(ring, m) is None


def test_apply_colours_roofs_and_adds_source(tmp_path, monkeypatch):
    tif = red_block_tif(tmp_path)
    monkeypatch.setattr(R, "fetch_tiles", lambda bbox, cache: [tif])
    world = a_world()
    assert R.apply(world, FRAME, RECT, tmp_path) == 1
    assert world["buildings"][0]["rc"] == "#b43c28"
    assert R.SOURCE in world["sources"]


def test_apply_keeps_existing_rc(tmp_path, monkeypatch):
    tif = red_block_tif(tmp_path)
    monkeypatch.setattr(R, "fetch_tiles", lambda bbox, cache: [tif])
    world = a_world()
    R.apply(world, FRAME, RECT, tmp_path)
    assert world["buildings"][1]["rc"] == "#123456"


def test_apply_download_failure_leaves_world_unchanged(tmp_path, monkeypatch):
    def down(bbox, cache):
        raise requests.RequestException("wmts down")

    monkeypatch.setattr(R, "fetch_tiles", down)
    world = a_world()
    before = copy.deepcopy(world)
    assert R.apply(world, FRAME, RECT, tmp_path) == 0
    assert world == before


def test_apply_no_tiles_leaves_world_unchanged(tmp_path, monkeypatch):
    monkeypatch.setattr(R, "fetch_tiles", lambda bbox, cache: [])
    world = a_world()
    before = copy.deepcopy(world)
    assert R.apply(world, FRAME, RECT, tmp_path) == 0
    assert world == before


def test_apply_skips_a_building_without_a_ring(tmp_path, monkeypatch):
    tif = red_block_tif(tmp_path)
    monkeypatch.setattr(R, "fetch_tiles", lambda bbox, cache: [tif])
    world = {"sources": [], "buildings": [{"id": 3, "rect": [0, 0, 1, 1]}]}
    assert R.apply(world, FRAME, RECT, tmp_path) == 0
    assert "rc" not in world["buildings"][0]


def test_fetch_tiles_asks_the_swissimage_collection(tmp_path, monkeypatch):
    seen = {}
    monkeypatch.setattr(R.terrain, "swiss_tiles",
                        lambda bbox, cache, gsd, collection: seen.update(bbox=bbox, cache=cache, gsd=gsd, collection=collection) or [])
    assert R.fetch_tiles((8.0, 47.0, 8.1, 47.1), tmp_path) == []
    assert seen == {"bbox": (8.0, 47.0, 8.1, 47.1), "cache": tmp_path / "swissimage", "gsd": R.GSD, "collection": R.COLLECTION}
