import io
import zipfile

import numpy as np
import pytest
import rasterio
from rasterio.transform import from_origin

import terrain
from mmh import read_mmh, write_mmh


def test_default_step_is_8_m(monkeypatch, tmp_path):
    """#47 (spec D2 of the region extension): the game draws a 16 m mesh; 8 m keeps the .mmh inside 13 MB."""
    seen = {}

    def fake_build(bbox, origin, step, base, cache, dgm_dir):
        seen["step"] = step
        return {"w": 1, "h": 1}, np.zeros((1, 1), np.float32)

    monkeypatch.setattr(terrain, "build", fake_build)
    monkeypatch.setattr(terrain, "write_mmh", lambda path, header, heights, fmt="MMH1": None)
    assert terrain.main(["--out", str(tmp_path / "x.mmh")]) == 0
    assert seen["step"] == 8.0


NAN = np.nan


def test_dgm_shift_is_the_median_overlap_difference():
    swiss = np.array([[300.3, 301.3, NAN], [302.3, NAN, NAN]], np.float32)
    dgm = np.array([[300.0, 301.0, 290.0], [302.0, 280.0, NAN]], np.float32)
    assert terrain.dgm_shift(swiss, dgm) == 0.3


def test_dgm_shift_without_overlap_is_zero():
    assert terrain.dgm_shift(np.array([[NAN, 1.0]]), np.array([[2.0, NAN]])) == 0.0


def test_fill_holes_takes_swiss_first_and_shifts_dgm():
    swiss = np.array([[300.3, NAN, NAN]], np.float32)
    dgm = np.array([[300.0, 310.0, NAN]], np.float32)
    out, shift = terrain.fill_holes(swiss, dgm)
    assert shift == 0.3
    assert out[0, 0] == np.float32(300.3) and out[0, 1] == pytest.approx(310.3) and np.isnan(out[0, 2])


def test_fill_holes_without_dgm_returns_swiss_unchanged():
    swiss = np.array([[300.3, NAN]], np.float32)
    out, shift = terrain.fill_holes(swiss, np.full_like(swiss, NAN))
    assert shift == 0.0 and out[0, 0] == swiss[0, 0] and np.isnan(out[0, 1])


def test_overlay_keeps_every_measured_sample_bit_identical():
    rel = np.array([[0.0, 0.0, 12.345678], [-2.5, 7.1234567, 0.0]], np.float32)
    dgm = np.array([[310.0, NAN, 296.045678], [281.2, 290.8234567, 300.0]], np.float32)
    out, shift, n = terrain.overlay(rel, 284.0, dgm)
    assert shift == 0.3 and n == 2
    measured = rel != 0.0
    assert out[measured].tobytes() == rel[measured].tobytes()
    assert out[0, 0] == pytest.approx(310.0 + 0.3 - 284.0, abs=1e-4)
    assert out[0, 1] == 0.0                                   # no DGM1 there either: stays no-data
    assert out[1, 2] == pytest.approx(300.0 + 0.3 - 284.0, abs=1e-4)
    assert out.dtype == np.float32


HOCHRHEIN_HDR = {"w": 1186, "h": 1010, "step": 8.0, "x0": -4696.0, "z0": -2416.0,
                 "origin": {"E": 2639781.3458206826, "N": 1266787.080520644}}   # data/terrain_hochrhein.mmh, 2026-11-23


def test_dgm1_tiles_hochrhein_grid_is_the_30_candidates():
    ids = terrain.dgm1_tiles(HOCHRHEIN_HDR)
    assert len(ids) == 30
    assert ids[0] == "417_5260" and ids[-1] == "427_5268"
    assert {"417_5266", "419_5268", "427_5266"} <= set(ids)
    assert all(int(i.split("_")[0]) % 2 == 1 and int(i.split("_")[1]) % 2 == 0 for i in ids)


class Resp:
    def __init__(self, status, content=b""):
        self.status_code, self.content = status, content

    def raise_for_status(self):
        if self.status_code >= 400:
            raise terrain.requests.HTTPError(str(self.status_code))


def zip_bytes():
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("dgm1_32_419_5266_2_bw/dgm1_32_419_5266_1_bw_2021.xyz", "419000.50 5266999.50 293.88\n")
        z.writestr("dgm1_32_419_5266_2_bw/GOVDATA-Datenlizenz_Deutschland.pdf", "pdf")
    return buf.getvalue()


def test_download_dgm1_skips_404_and_retries(tmp_path):
    calls = []

    def get(url, timeout):
        calls.append(url)
        if "421_5266" in url:
            return Resp(404)
        if "419_5266" in url and calls.count(url) == 1:
            raise terrain.requests.ConnectionError("timeout")
        return Resp(200, zip_bytes())

    have = terrain.download_dgm1(["419_5266", "421_5266"], tmp_path, get=get)
    assert have == ["419_5266"]
    files = sorted(p.name for p in (tmp_path / "dgm1_32_419_5266_2_bw").iterdir())
    assert files == ["dgm1_32_419_5266_1_bw_2021.xyz"]                 # only the xyz, no pdf
    n = len(calls)
    assert terrain.download_dgm1(["419_5266"], tmp_path, get=get) == ["419_5266"] and len(calls) == n   # cached


def overlay_fixture(tmp_path):
    E, N = 2639781.0, 1266787.0
    hdr = {"format": "MMH1", "w": 4, "h": 3, "step": 8.0, "x0": 0.0, "z0": 0.0,
           "origin": {"lat": 47.55, "lon": 7.97, "E": E, "N": N, "crs": "EPSG:2056"},
           "base": 284.0, "min": 0.0, "max": 9.0, "bbox": [7.9, 47.5, 8.0, 47.6], "sources": ["swissALTI3D (c) swisstopo"]}
    rel = np.array([[0, 0, 0, 0], [5, 6, 7, 8], [9, 9, 9, 9]], np.float32)
    src = tmp_path / "t.mmh"
    write_mmh(src, hdr, rel)
    return E, N, rel, src


def test_overlay_cli_fills_holes_from_a_dgm_folder(tmp_path):
    E, N, rel, src = overlay_fixture(tmp_path)
    dgm = tmp_path / "dgm"; dgm.mkdir()
    big = np.full((7, 8), 284.0 + 20.0 - 0.3, np.float32)            # 2-cell margin around the 4 x 3 grid
    big[3:5, 2:6] = 284.0 + rel[1:] - 0.3
    with rasterio.open(dgm / "d.tif", "w", driver="GTiff", width=8, height=7, count=1, dtype="float32", crs="EPSG:2056",
                       transform=from_origin(E - 4 - 16, N + 4 + 16, 8, 8), nodata=np.nan) as ds:
        ds.write(big, 1)
    out = tmp_path / "o.mmh"
    assert terrain.main(["--overlay", str(src), "--dgm-dir", str(dgm), "--out", str(out)]) == 0
    h2, r2 = read_mmh(out)
    assert r2[1:].tobytes() == rel[1:].tobytes()
    assert np.allclose(r2[0], 20.0, atol=1e-3)
    assert h2["dgmShift"] == 0.3
    assert h2["sources"] == ["swissALTI3D (c) swisstopo", terrain.LGL_SOURCE]
    assert (h2["w"], h2["h"], h2["x0"], h2["z0"], h2["base"]) == (4, 3, 0.0, 0.0, 284.0)
    assert h2["max"] == pytest.approx(20.0, abs=1e-3)


def test_overlay_cli_without_dgm_data_credits_nobody(tmp_path):
    """#1161: nothing filled -> no LGL attribution and no dgmShift, or road_profiles/world_water credit LGL too."""
    _, _, rel, src = overlay_fixture(tmp_path)
    out = tmp_path / "o.mmh"
    assert terrain.main(["--overlay", str(src), "--out", str(out)]) == 0
    h2, r2 = read_mmh(out)
    assert r2.tobytes() == rel.tobytes()
    assert h2["sources"] == ["swissALTI3D (c) swisstopo"]
    assert "dgmShift" not in h2
