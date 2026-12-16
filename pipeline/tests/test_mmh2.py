import gzip
import struct
from pathlib import Path

import numpy as np
import pytest

import mmh

DATA = Path(__file__).resolve().parents[2] / "data"


def test_mmh2_roundtrip_within_one_centimetre(tmp_path):
    h = np.array([
        [12.345678, -2.9126587, 45.013068, 0.5],
        [31.0, -8.84, 12.0, 27.5912],
        [0.0, 100.05, -50.025, 9.9995003],
    ], dtype=np.float32)
    hdr = {"format": "MMH1", "w": 4, "h": 3, "step": 8.0, "x0": 0.0, "z0": 0.0, "min": -50.025, "max": 100.05}
    p = tmp_path / "t.mmh"
    mmh.write_mmh(p, hdr, h, fmt="MMH2")
    hdr2, h2 = mmh.read_mmh(p)
    assert hdr2["format"] == "MMH2"
    assert h2.shape == (3, 4) and h2.dtype == np.float32
    assert np.max(np.abs(h2 - h)) <= 0.005 + 1e-6


def test_mmh2_zero_stays_exactly_zero(tmp_path):
    h = np.array([[0.0, 1.5], [2.5, 0.0]], dtype=np.float32)
    hdr = {"format": "MMH1", "w": 2, "h": 2, "step": 8.0, "x0": 0.0, "z0": 0.0}
    p = tmp_path / "t.mmh"
    mmh.write_mmh(p, hdr, h, fmt="MMH2")
    _, h2 = mmh.read_mmh(p)
    assert h2[0, 0] == 0.0 and h2[1, 1] == 0.0


def test_mmh2_nan_holes_roundtrip(tmp_path):
    w, h = 6, 5
    heights = np.array([[10.0 + j + i * 0.1 for i in range(w)] for j in range(h)], dtype=np.float32)
    nan_positions = [(1, 0), (2, 0), (2, 1), (3, 3), (3, 5), (4, 0)]
    for j, i in nan_positions:
        heights[j, i] = np.nan
    hdr = {"format": "MMH1", "w": w, "h": h, "step": 8.0, "x0": 0.0, "z0": 0.0}
    p = tmp_path / "t.mmh"
    mmh.write_mmh(p, hdr, heights, fmt="MMH2")
    hdr2, h2 = mmh.read_mmh(p)
    assert hdr2.get("holes") == [[6, 1], [12, 2], [21, 1], [23, 2]]
    for j in range(h):
        for i in range(w):
            if (j, i) in nan_positions:
                assert np.isnan(h2[j, i])
            else:
                assert abs(float(h2[j, i]) - float(heights[j, i])) <= 0.005 + 1e-6


def test_mmh2_no_holes_key_when_no_nan(tmp_path):
    h = np.array([[1.0, 2.0], [3.0, 4.0]], dtype=np.float32)
    hdr = {"format": "MMH1", "w": 2, "h": 2, "step": 8.0, "x0": 0.0, "z0": 0.0}
    p = tmp_path / "t.mmh"
    mmh.write_mmh(p, hdr, h, fmt="MMH2")
    hdr2, _ = mmh.read_mmh(p)
    assert "holes" not in hdr2


def test_mmh2_overflow_fails_fast(tmp_path):
    h = np.array([[0.0, 400.0]], dtype=np.float32)
    hdr = {"format": "MMH1", "w": 2, "h": 1, "step": 8.0, "x0": 0.0, "z0": 0.0}
    p = tmp_path / "t.mmh"
    with pytest.raises(ValueError):
        mmh.write_mmh(p, hdr, h, fmt="MMH2")


def test_mmh2_layout(tmp_path):
    heights = np.array([[1.00, 1.02, 0.98], [1.05, 1.10, 1.00]], dtype=np.float32)
    hdr = {"format": "MMH1", "w": 3, "h": 2, "step": 8.0, "x0": 0.0, "z0": 0.0}
    p = tmp_path / "t.mmh"
    mmh.write_mmh(p, hdr, heights, fmt="MMH2")
    buf = p.read_bytes()
    assert buf[:4] == b"MMH2"
    n = struct.unpack("<I", buf[4:8])[0]
    assert (8 + n) % 4 == 0
    w, hh = 3, 2
    assert len(buf) == 8 + n + 2 * w * hh
    lo = buf[8 + n: 8 + n + w * hh]
    hi = buf[8 + n + w * hh: 8 + n + 2 * w * hh]
    assert list(lo) == [100, 2, 252, 5, 5, 246]
    assert list(hi) == [0, 0, 255, 0, 0, 255]


def test_mmh1_default_unchanged(tmp_path):
    h = np.arange(12, dtype=np.float32).reshape(3, 4)
    hdr = {"format": "MMH1", "w": 4, "h": 3, "step": 2.0, "x0": 10.0, "z0": -4.0}
    p = tmp_path / "t.mmh"
    mmh.write_mmh(p, dict(hdr, min=0.0, max=11.0), h)
    hdr2, h2 = mmh.read_mmh(p)
    assert hdr2["format"] == "MMH1" and np.array_equal(h2, h)
    bad = tmp_path / "bad.mmh"
    bad.write_bytes(b"XXXX" + b"\x00" * 4)
    with pytest.raises(ValueError):
        mmh.read_mmh(bad)


def test_convert_is_idempotent(tmp_path):
    h = np.array([[10.0, 10.1, np.nan], [10.5, np.nan, 11.0]], dtype=np.float32)
    hdr = {"format": "MMH1", "w": 3, "h": 2, "step": 8.0, "x0": 0.0, "z0": 0.0}
    src = tmp_path / "src.mmh"
    mmh.write_mmh(src, hdr, h)
    dst = tmp_path / "dst.mmh"
    dst2 = tmp_path / "dst2.mmh"
    mmh.convert(src, dst)
    mmh.convert(dst, dst2)
    assert dst.read_bytes() == dst2.read_bytes()


@pytest.mark.parametrize("name,w,h", [
    ("terrain_hochrhein", 1186, 1010),
    ("terrain_ehrendingen", 844, 1095),
    ("backdrop_hochrhein", 184, 178),
])
def test_shipped_files_are_mmh2(name, w, h):
    path = DATA / f"{name}.mmh"
    assert path.read_bytes()[:4] == b"MMH2"
    hdr, heights = mmh.read_mmh(path)
    assert (hdr["w"], hdr["h"]) == (w, h)
    valid = heights[~np.isnan(heights)]
    assert abs(float(valid.min()) - hdr["min"]) < 0.01
    assert abs(float(valid.max()) - hdr["max"]) < 0.01
    if name == "backdrop_hochrhein":
        assert int(np.isnan(heights).sum()) == 1080


def test_shipped_hochrhein_terrain_gzips_under_1_4_mb():
    gz = gzip.compress((DATA / "terrain_hochrhein.mmh").read_bytes(), compresslevel=9)
    assert len(gz) <= 1_400_000
