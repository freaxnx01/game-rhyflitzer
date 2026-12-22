import numpy as np
import rasterio
from rasterio.transform import from_origin

import aerial


class _Resp:
    def __init__(self, data):
        self._data = data

    def raise_for_status(self):
        pass

    def json(self):
        return self._data


def _item(name):
    """One STAC item with a single .tif asset of that file name."""
    return {"assets": {name: {"href": f"https://data.geo.admin.ch/dop10/{name}"}}}


def _page(items, next_=None):
    links = [{"rel": "next", "href": f"https://data.geo.admin.ch/page/{next_}"}] if next_ else []
    return {"features": items, "links": links}


def _fake_stac(monkeypatch, pages):
    """Serve the given STAC pages in order; asserts themselves live in the page objects."""
    def get(url, params=None, timeout=None):
        return _Resp(pages.pop(0))

    monkeypatch.setattr(aerial.requests, "get", get)


def test_HrefsByYear_TwoPages_AllYearsPerSquare_Only10cm(monkeypatch):
    pages = [_page([_item("swissimage-dop10_2019_2683-1247_0.1_2056.tif"), _item("swissimage-dop10_2019_2683-1247_2_2056.tif")], next_="p2"),
             _page([_item("swissimage-dop10_2025_2683-1247_0.1_2056.tif"), _item("swissimage-dop10_2022_2684-1247_0.1_2056.tif")])]
    _fake_stac(monkeypatch, pages)
    got = aerial.hrefs_by_year((8.5, 47.3, 8.6, 47.4))
    assert set(got) == {"2683-1247", "2684-1247"} and set(got["2683-1247"]) == {"2019", "2025"}
    assert all("_0.1_" in h for years in got.values() for h in years.values())


def _tif(path, E0, N1, value):
    """A 100 m x 100 m 3-band uint8 GeoTIFF at 0.1 m, EPSG:2056, every pixel `value`; returns the path."""
    with rasterio.open(path, "w", driver="GTiff", width=1000, height=1000, count=3, dtype="uint8",
                       crs="EPSG:2056", transform=from_origin(E0, N1, 0.1, 0.1)) as ds:
        ds.write(np.full((3, 1000, 1000), value, np.uint8))
    return str(path)


def test_ReadYears_BoxAcrossTwoSquares_Mosaicked(tmp_path):
    west = _tif(tmp_path / "w.tif", 2683000, 1248000, 50)
    east = _tif(tmp_path / "e.tif", 2683100, 1248000, 200)
    hrefs = {"a": {"2025": west}, "b": {"2025": east}}
    got = aerial.read_years((2683080, 1247960, 2683120, 1248000), hrefs, 0.2)
    assert got["2025"].shape == (3, 200, 200)
    assert got["2025"][0, 0, 0] == 50 and got["2025"][0, 0, -1] == 200


def test_ReadYears_YearMissingInOneSquare_Dropped(tmp_path):
    a = _tif(tmp_path / "a.tif", 2683000, 1248000, 50)
    b = _tif(tmp_path / "b.tif", 2683100, 1248000, 200)
    hrefs = {"a": {"2019": a, "2025": a}, "b": {"2025": b}}
    got = aerial.read_years((2683080, 1247960, 2683120, 1248000), hrefs, 0.2)
    assert set(got) == {"2025"}


def test_ReadYears_BoxPastTheLastSquare_YearDropped(tmp_path):
    only = _tif(tmp_path / "only.tif", 2683000, 1248000, 50)
    hrefs = {"2683-1247": {"2025": only}}
    assert aerial.read_years((2683080, 1247960, 2683120, 1248000), hrefs, 0.2) == {}


def test_ReadYears_Row0IsNorth(tmp_path):
    """A flipped read would silently corrupt every downstream bake: row 0 must be the north edge."""
    path = tmp_path / "n.tif"
    with rasterio.open(path, "w", driver="GTiff", width=1000, height=1000, count=3, dtype="uint8",
                       crs="EPSG:2056", transform=from_origin(2683000, 1248000, 0.1, 0.1)) as ds:
        ds.write(np.stack([np.vstack([np.full((500, 1000), 10, np.uint8), np.full((500, 1000), 90, np.uint8)])] * 3))
    got = aerial.read_years((2683000, 1247900, 2683100, 1248000), {"a": {"2025": str(path)}}, 1.0)
    assert got["2025"][0, 0, 0] == 10 and got["2025"][0, -1, 0] == 90


def test_Masks_BimodalGround_ShadowBelowOtsu_VegetationByExg():
    rgb = np.zeros((3, 10, 10), np.uint8)
    rgb[:, :, :5] = 130
    rgb[:, :, 5:] = 35
    rgb[:, 0, 0] = (40, 120, 40)
    shadow, veg = aerial.masks(rgb, np.ones((10, 10), bool))
    assert shadow[:, 5:].all() and not shadow[1:, :5].any() and veg[0, 0] and veg.sum() == 1


def test_Masks_AllLitTile_ThresholdClampedTo60():
    rgb = np.full((3, 10, 10), 130, np.uint8)
    shadow, veg = aerial.masks(rgb, np.ones((10, 10), bool))
    assert not shadow.any() and not veg.any()
