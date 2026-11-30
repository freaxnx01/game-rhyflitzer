"""#1161: the shipped Hochrhein terrain has DGM1 on the German side."""
import json
from pathlib import Path

import numpy as np
import pytest
import shapely

from mmh import read_mmh

ROOT = Path(__file__).parents[2]
MMH = ROOT / "data" / "terrain_hochrhein.mmh"
WORLD = ROOT / "data" / "world_hochrhein.json"
pytestmark = pytest.mark.skipif(not MMH.exists(), reason="no shipped terrain")


def german_mask(hdr):
    ch = shapely.geometry.shape(json.loads((ROOT / "pipeline" / "ch_outline.geojson").read_text())["geometry"])
    xs = hdr["x0"] + np.arange(hdr["w"]) * hdr["step"]
    zs = hdr["z0"] + np.arange(hdr["h"]) * hdr["step"]
    X, Z = np.meshgrid(xs, zs)
    return ~shapely.contains_xy(ch, hdr["origin"]["E"] + X, hdr["origin"]["N"] - Z)


def test_german_side_is_measured_and_lgl_credited():
    hdr, h = read_mmh(MMH)
    assert float((h[german_mask(hdr)] == 0.0).mean()) < 0.01        # was 0.601 before #1161
    assert "swissALTI3D (c) swisstopo" in hdr["sources"]
    assert "DGM1 Datenquelle: LGL, www.lgl-bw.de, dl-de/by-2-0 (resampled to 8 m)" in hdr["sources"]
    assert 0.1 <= hdr["dgmShift"] <= 0.5
    assert (hdr["w"], hdr["h"], hdr["step"], hdr["x0"], hdr["z0"], hdr["base"]) == (1186, 1010, 8.0, -4696.0, -2416.0, 284.0)


@pytest.mark.skipif(not WORLD.exists(), reason="no shipped world")
def test_bergsee_has_its_real_level():
    w = json.loads(WORLD.read_text(encoding="utf-8"))
    berg = [x["level"] for x in w["water"] if x["name"] == "Bergsee"]
    assert berg and all(lv > 50 for lv in berg), berg
