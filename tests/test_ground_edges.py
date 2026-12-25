"""#2445 Task 1: the post-bake harmonise of the tile ground colour maps (pipeline/ground_edges.py).

Neighbouring tiles are baked with their own Otsu shadow threshold, so a shared edge carries a residual tone step, and a
building that crosses an edge exists in one tile's footprints only, so the neighbour treats its ground as open. The
harmonise takes the mean colour of both sides' outer strip, computes the per-channel gain that brings each side to the
mean of the two, and fades that gain out over a border band, once, in the data -- the shader then pays nothing for seams.

The array tests run the core (harmonise_arrays) on synthetic 512 px maps where the numbers are exact; the file test runs
harmonise() over a temp tile directory with real .gc.webp files, as the pipeline does.
"""
import sys
from pathlib import Path

import numpy as np
import pytest

sys.path.insert(0, str(Path(__file__).parents[1] / "pipeline"))
import ground_edges

MAP_PX = 512
LEVELS = dict(A=100, B=108, WIDE=180, EAST=120, SOUTH=140)


def uniform(level):
    return np.full((3, MAP_PX, MAP_PX), level, np.uint8)


def maps(**ids):
    """{(i, j): ndarray} from keyword arguments: the level's name -> its cell (i, j)."""
    return {cell: uniform(LEVELS[key]) for key, cell in ids.items()}


def strip_mean(data, edge, strip=ground_edges.STRIP):
    """The mean colour of the outer `strip` texels on `edge` ('east', 'west', 'north', 'south')."""
    band = {
        "east": data[:, :, data.shape[2] - strip:],
        "west": data[:, :, :strip],
        "north": data[:, :strip, :],
        "south": data[:, data.shape[1] - strip:, :],
    }[edge]
    return band.astype(np.float64).mean(axis=(1, 2))


OPPOSITES = {"east": "west", "west": "east", "north": "south", "south": "north"}


def test_harmonise_arrays_tilesEightLevelsApart_meetWithinOneLevel():
    data = maps(A=(0, 0), B=(1, 0))
    ground_edges.harmonise_arrays(data, {"cols": 2, "rows": 1})
    east = strip_mean(data[(0, 0)], "east")
    west = strip_mean(data[(1, 0)], "west")
    assert np.abs(east - west).max() <= 1.0, (east, west)


def test_harmonise_arrays_centreOfEachTileUntouched():
    data = maps(A=(0, 0), B=(1, 0))
    ground_edges.harmonise_arrays(data, {"cols": 2, "rows": 1})
    for cell, level in [((0, 0), 100), ((1, 0), 108)]:
        centre = data[cell][:, MAP_PX // 2, MAP_PX // 2]
        assert (centre == level).all(), (cell, centre)


def test_harmonise_arrays_gainClampedToBand():
    data = maps(A=(0, 0), WIDE=(1, 0))   # 80 levels apart: 1.4 and 0.78 both clamp
    ground_edges.harmonise_arrays(data, {"cols": 2, "rows": 1})
    assert (data[(0, 0)][:, :, -1] == 125).all(), "100 clamped up by at most 1.25"
    assert (data[(1, 0)][:, :, 0] == 144).all(), "180 clamped down by at most 0.8"


def test_harmonise_arrays_corner_multipliesBothGains():
    data = maps(A=(0, 0), EAST=(1, 0), SOUTH=(0, 1))
    ground_edges.harmonise_arrays(data, {"cols": 2, "rows": 2})
    # east gain 1.1 (target 110), south gain 1.2 (target 120): the corner texel takes both
    assert (data[(0, 0)][:, -1, -1] == 132).all(), data[(0, 0)][:, -1, -1]


def test_harmonise_arrays_missingNeighbour_leavesThatEdgeAlone():
    data = maps(A=(0, 0), B=(1, 0))
    ground_edges.harmonise_arrays(data, {"cols": 2, "rows": 1})
    assert (data[(0, 0)][:, :, 0] == 100).all(), "the west edge has no neighbour: untouched"
    assert (data[(1, 0)][:, :, -1] == 108).all()


def test_harmonise_arrays_runningTwice_changesNothing():
    data = maps(A=(0, 0), B=(1, 0))
    ground_edges.harmonise_arrays(data, {"cols": 2, "rows": 1})
    once = {cell: value.copy() for cell, value in data.items()}
    ground_edges.harmonise_arrays(data, {"cols": 2, "rows": 1})
    for cell, value in once.items():
        assert (data[cell] == value).all(), f"{cell} changed on the second run"


def write_tile(directory, cell, level, px=MAP_PX):
    """A uniform .gc.webp of `level`, as the bake writes them."""
    path = Path(directory) / f"{cell[0]}_{cell[1]}.gc.webp"
    ground_edges._write_map(path, np.full((3, px, px), level, np.uint8))
    return path


def test_harmonise_files_rewriteMapsAndReportTheLargestEdge(tmp_path):
    write_tile(tmp_path, (0, 0), 100)
    write_tile(tmp_path, (1, 0), 108)
    report = ground_edges.harmonise(tmp_path, {"cols": 2, "rows": 1})
    assert report["edges"] == 1
    assert report["largest"] <= 2.0, report
    assert strip_mean(ground_edges._read_map(tmp_path / "0_0.gc.webp"), "east")[0] == pytest.approx(
        strip_mean(ground_edges._read_map(tmp_path / "1_0.gc.webp"), "west")[0], abs=1.0)


def test_harmonise_files_skipMissingMaps(tmp_path):
    write_tile(tmp_path, (0, 0), 100)
    report = ground_edges.harmonise(tmp_path, {"cols": 2, "rows": 1})   # the neighbour's map is missing
    assert report == {"edges": 0, "largest": 0.0}
    assert (ground_edges._read_map(tmp_path / "0_0.gc.webp") == 100).all()
