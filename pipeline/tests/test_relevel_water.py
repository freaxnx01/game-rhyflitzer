"""#1161: retrofit water levels from the new terrain into a world file."""
import json

import numpy as np

import relevel_water as RW
import world_water as Wt
from mmh import write_mmh

HDR = {"format": "MMH1", "w": 6, "h": 6, "step": 8.0, "x0": 0.0, "z0": 0.0, "origin": {"E": 0, "N": 0},
       "base": 284.0, "min": 0.0, "max": 95.0, "sources": ["swissALTI3D (c) swisstopo"]}


def heights():
    h = np.full((6, 6), 95.0, np.float32)
    h[:, 3:] = 5.5                                            # the "Swiss" half
    return h


def sq(x, level):
    return {"kind": "water", "level": level, "rings": [[[x, 0], [x + 16, 0], [x + 16, 40], [x, 40]]], "name": "x"}


def world():
    return {"sources": ["© OpenStreetMap contributors, ODbL", "Water levels: swissALTI3D © swisstopo", "Fields: x"],
            "water": [sq(0, 0.0), sq(24, 5.5), sq(24, 0.0)], "other": [1]}


def test_relevel_changes_only_zero_levels_and_is_idempotent():
    w = world()
    assert RW.relevel(w, HDR, heights()) == [0, 2]
    assert [x["level"] for x in w["water"]] == [95.0, 5.5, 5.5]
    assert w["other"] == [1]
    assert RW.relevel(w, HDR, heights()) == []


def test_relevel_leaves_zero_where_the_terrain_has_no_data():
    w = world()
    assert RW.relevel(w, HDR, np.zeros((6, 6), np.float32)) == []
    assert [x["level"] for x in w["water"]] == [0.0, 5.5, 0.0]


def test_main_patches_in_place_adds_the_source_once(tmp_path):
    wp, mp = tmp_path / "w.json", tmp_path / "t.mmh"
    wp.write_text(json.dumps(world(), ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    write_mmh(mp, HDR, heights())
    assert RW.main(["--world", str(wp), "--mmh", str(mp)]) == 0
    first = wp.read_text(encoding="utf-8")
    w = json.loads(first)
    assert w["sources"] == ["© OpenStreetMap contributors, ODbL", "Water levels: swissALTI3D © swisstopo",
                            Wt.LGL_LEVEL_SOURCE, "Fields: x"]
    assert RW.main(["--world", str(wp), "--mmh", str(mp)]) == 0 and wp.read_text(encoding="utf-8") == first
