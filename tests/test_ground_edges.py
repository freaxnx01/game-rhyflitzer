"""#2445: the post-bake harmoniser of the tile ground colour maps (pipeline/ground_edges.py).

The bake works per tile, so two neighbours can wear tone steps along their shared edge (each tile's Otsu shadow
threshold, each tile's own survey years). The harmoniser brings the two sides' outer strip means together with a
per-channel gain -- clamped, so a building that crosses the edge (a roof colour in one tile's strip) cannot swing a
whole border -- faded to 1 over 32 texels, and rewrites `tiles/<id>.gc.webp` in place.

The tests work on synthetic 512 px maps, written losslessly so the arithmetic they assert is the harmoniser's, not the
codec's; the harmoniser itself writes lossy at quality 80, as the bake does.
"""
from __future__ import annotations

import io
import json
import sys
from contextlib import redirect_stdout
from pathlib import Path

import numpy as np
import pytest
import rasterio

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "pipeline"))
import ground_edges as GE  # noqa: E402  (the post-bake step under test; a dashed directory, so sys.path)

MAP_PX = 512
GRID = {"x0": 0.0, "z0": 0.0, "size": 500, "cols": 2, "rows": 1}
CORNER_GRID = {"x0": 0.0, "z0": 0.0, "size": 500, "cols": 2, "rows": 2}


def write_map(tiles: Path, id_: str, colour: np.ndarray) -> None:
    """One tile's colour map, losslessly (the arithmetic under test is the harmoniser's, not the codec's)."""
    bands, height, width = colour.shape
    with rasterio.open(tiles / f"{id_}.gc.webp", "w", driver="WEBP", width=width, height=height,
                       count=bands, dtype="uint8", LOSSLESS="TRUE") as ds:
        ds.write(colour)


def read_map(tiles: Path, id_: str) -> np.ndarray:
    with rasterio.open(tiles / f"{id_}.gc.webp") as ds:
        return ds.read()


def flat(value: int) -> np.ndarray:
    return np.full((3, MAP_PX, MAP_PX), value, np.uint8)


def edge_strips(tiles: Path, id_a: str, side_a: str, id_b: str, side_b: str) -> float:
    """The largest per-channel difference of the two sides' strip means, as the files stand."""
    return float(np.abs(GE.strip_mean(read_map(tiles, id_a), side_a)
                        - GE.strip_mean(read_map(tiles, id_b), side_b)).max())


@pytest.fixture
def tiles(tmp_path):
    out = tmp_path / "tiles"
    out.mkdir()
    return out


def test_two_tiles_eight_levels_apart_meet_within_one_level(tiles):
    write_map(tiles, "0_0", flat(120))
    write_map(tiles, "1_0", flat(128))
    report = GE.harmonise(tiles, GRID)
    assert report["tiles"] == 2
    assert report["edges"] == 1
    assert report["largest"] <= 1.0, report
    # through the lossy rewrite the strips still agree: one codec pass of rounding on top
    assert edge_strips(tiles, "0_0", "E", "1_0", "W") <= 2.0


def test_the_centre_of_each_tile_is_untouched(tiles):
    maps = {"0_0": flat(120), "1_0": flat(128)}
    gains = GE.gains_for(maps, GRID)
    for id_, colour in maps.items():
        out = GE.apply_gains(colour, gains[id_])
        centre = out[:, MAP_PX // 2 - 64:MAP_PX // 2 + 64, MAP_PX // 2 - 64:MAP_PX // 2 + 64]
        assert np.array_equal(centre, colour[:, MAP_PX // 2 - 64:MAP_PX // 2 + 64,
                                    MAP_PX // 2 - 64:MAP_PX // 2 + 64]), id_


def test_the_gain_clamps_at_080_to_125(tiles):
    write_map(tiles, "0_0", flat(100))
    write_map(tiles, "1_0", flat(170))
    report = GE.harmonise(tiles, GRID)
    gains = GE.gains_for({"0_0": flat(100), "1_0": flat(170)}, GRID)
    assert gains["0_0"]["E"] == pytest.approx([1.25, 1.25, 1.25])   # the mean asks for 1.35
    assert gains["1_0"]["W"] == pytest.approx([0.8, 0.8, 0.8])       # the mean asks for 0.794
    # the clamp leaves a difference the harmoniser reports instead of closing: 136 - 125 on the edge texels,
    # 13.75 of strip means (the gain fades over the strip's own four texels)
    assert report["largest"] == pytest.approx(13.75), report
    # and no border texel is moved past what the clamp allows
    out = GE.apply_gains(flat(100), gains["0_0"])
    assert out[:, :, -1].max() <= 125
    assert out[:, :, -1].min() >= 100


def test_a_corner_multiplies_both_gains():
    maps = {"0_0": flat(100), "1_0": flat(110), "0_1": flat(130), "1_1": flat(140)}
    gains = GE.gains_for(maps, CORNER_GRID)
    out = GE.apply_gains(flat(100), gains["0_0"])
    # the east edge alone: 100 towards 105; the south edge alone: 100 towards 115
    assert out[:, 100, -1] == pytest.approx([105, 105, 105])
    assert out[:, -1, 100] == pytest.approx([115, 115, 115])
    # the corner texel takes both: 100 * 1.05 * 1.15 = 120.75 -> 121
    assert out[:, -1, -1] == pytest.approx([121, 121, 121])


def test_a_missing_neighbour_leaves_that_edge_alone(tiles):
    write_map(tiles, "0_0", flat(120))     # 1_0 has no map: the west edge of the frame
    report = GE.harmonise(tiles, GRID)
    assert report["tiles"] == 1
    assert report["edges"] == 0
    assert report["largest"] == 0.0
    assert np.array_equal(read_map(tiles, "0_0"), flat(120)), "the file was rewritten without a neighbour"


def test_running_twice_changes_nothing_but_rounding(tiles):
    write_map(tiles, "0_0", flat(120))
    write_map(tiles, "1_0", flat(128))
    GE.harmonise(tiles, GRID)
    first = {id_: read_map(tiles, id_) for id_ in ("0_0", "1_0")}
    second_report = GE.harmonise(tiles, GRID)
    second = {id_: read_map(tiles, id_) for id_ in ("0_0", "1_0")}
    for id_ in ("0_0", "1_0"):
        # beyond the fade there is nothing left to do: the second run's codec pass is byte for byte the first's
        inner = (slice(None), slice(64, MAP_PX - 64), slice(64, MAP_PX - 64))
        assert np.array_equal(first[id_][inner], second[id_][inner]), id_
        # in the border bands only rounding (one gain level plus a codec pass) may move
        assert int(np.abs(first[id_].astype(int) - second[id_].astype(int)).max()) <= 4, id_
    assert second_report["largest"] <= 1.0, second_report


def test_main_takes_tiles_and_index_and_prints_the_report(tiles, tmp_path):
    write_map(tiles, "0_0", flat(120))
    write_map(tiles, "1_0", flat(128))
    index = {"version": 1, "tile": GRID, "tiles": {"0_0": {"gnd": 1}, "1_0": {"gnd": 1}}}
    (tmp_path / "index.json").write_text(json.dumps(index), encoding="utf-8")
    out = io.StringIO()
    with redirect_stdout(out):
        assert GE.main(["--tiles", str(tiles), "--index", str(tmp_path / "index.json")]) == 0
    report = json.loads(out.getvalue())
    assert report["edges"] == 1
    assert report["largest"] <= 1.0