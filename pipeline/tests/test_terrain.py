import numpy as np
import pytest

import terrain


def test_default_step_is_8_m(monkeypatch, tmp_path):
    """#47 (spec D2 of the region extension): the game draws a 16 m mesh; 8 m keeps the .mmh inside 13 MB."""
    seen = {}

    def fake_build(bbox, origin, step, base, cache, dgm_dir):
        seen["step"] = step
        return {"w": 1, "h": 1}, np.zeros((1, 1), np.float32)

    monkeypatch.setattr(terrain, "build", fake_build)
    monkeypatch.setattr(terrain, "write_mmh", lambda path, header, heights: None)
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
