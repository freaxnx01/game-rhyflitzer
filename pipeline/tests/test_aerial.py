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
