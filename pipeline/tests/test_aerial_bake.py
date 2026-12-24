import json

import numpy as np
import pytest
import rasterio

import aerial_bake as B
from ground_photo import MAP_PX

# A two-tile frame of 100 m tiles: small enough to bake in a test, the maps are 512 px all the same.
GRID = {"x0": 0.0, "z0": 0.0, "size": 100, "cols": 2, "rows": 1}
ORIGIN = {"E": 2683000.0, "N": 1248000.0}
YEARS = {"2019": 120, "2022": 124, "2025": 122}


def _fake_read(empty=()):
    """A stand-in for `aerial.read_years`: three flat survey years, nothing at all for the listed tile boxes."""
    def read(box, hrefs, res):
        read.calls.append(box)
        if box in empty:
            return {}
        height, width = round((box[3] - box[1]) / res), round((box[2] - box[0]) / res)
        return {year: np.full((3, height, width), value, np.uint8) for year, value in YEARS.items()}
    read.calls = []
    return read


def _tile(id_):
    """One tile as the tiler writes it: a house and an untagged (asphalt) road across the box."""
    return {
        "id": id_,
        "buildings": [{"ring": [[20.0, 20.0], [40.0, 20.0], [40.0, 40.0], [20.0, 40.0]]}],
        "roads": [{"pts": [[5.0, 70.0], [95.0, 70.0]], "w": 10}],
        "parks": [],
        "forests": [],
    }


def _frame(tmp_path):
    """A data directory the driver can run on: index.json, meta.json and the two tile files."""
    data = tmp_path / "data"
    (data / "tiles").mkdir(parents=True)
    index = {"version": 1, "tile": GRID, "tiles": {"0_0": {"bytes": 1}, "1_0": {"bytes": 1}}}
    meta = {"origin": dict(ORIGIN, crs="EPSG:2056"), "bbox": {"lonlat": [8.5, 47.3, 8.6, 47.4]},
            "sources": ["© OpenStreetMap contributors, ODbL"]}
    (data / "index.json").write_text(json.dumps(index), encoding="utf-8")
    (data / "meta.json").write_text(json.dumps(meta, ensure_ascii=False), encoding="utf-8")
    for id_ in index["tiles"]:
        (data / "tiles" / f"{id_}.json").write_text(json.dumps(_tile(id_)), encoding="utf-8")
    return data


def _argv(data, *extra):
    return ["tiles", "--tiles", str(data / "tiles"), "--meta", str(data / "meta.json"),
            "--index", str(data / "index.json"), "--report", str(data.parent / "report.json"), *extra]


def _run(data, monkeypatch, read, *extra):
    monkeypatch.setattr(B.aerial, "read_years", read)
    monkeypatch.setattr(B.aerial, "hrefs_by_year", lambda bbox: {"2683-1247": {"2019": "href"}})
    return B.main(_argv(data, *extra))


def _read_map(path):
    with rasterio.open(path) as ds:
        return ds.read()


def test_BakeTile_WritesBothMaps_512(tmp_path):
    read = _fake_read()
    row = B.bake_tile(_tile("0_0"), B.tile_box(0, 0, GRID), ORIGIN, {}, [], tmp_path, read=read)
    assert row["years"] == ["2019", "2022", "2025"] and row["usable"] == 1.0
    assert row["agreement"] == 1.0                                 # the untagged road is asphalt, so is the photo
    # the box the reader sees is LV95, grown by the margin, with row 0 of the raster at the north edge
    assert read.calls == [(2683000.0 - B.MARGIN, 1248000.0 - 100 - B.MARGIN,
                           2683000.0 + 100 + B.MARGIN, 1248000.0 + B.MARGIN)]
    assert _read_map(tmp_path / "0_0.gc.webp").shape == (3, 512, 512)
    material = _read_map(tmp_path / "0_0.gm.png")
    assert material.shape == (1, 512, 512)
    house = round(30 * (MAP_PX - 1) / GRID["size"])                 # the texel on the middle of the house
    assert material[0, house, house] == B.ground_photo.NONE


def test_Main_SkipsFinishedTiles_UnlessForce(tmp_path, monkeypatch):
    data = _frame(tmp_path)
    read = _fake_read()
    assert _run(data, monkeypatch, read) == 0
    assert len(read.calls) == 2
    assert _run(data, monkeypatch, read) == 0
    assert len(read.calls) == 2                                    # both tiles are done, nothing is read again
    assert _run(data, monkeypatch, read, "--force") == 0
    assert len(read.calls) == 4


def test_Main_KilledMidLoop_ReportKeepsTheFinishedTiles(tmp_path, monkeypatch):
    data = _frame(tmp_path)
    read = _fake_read()

    def killed(box, hrefs, res):
        if read.calls:                                             # the second tile is where the run dies
            raise KeyboardInterrupt
        return read(box, hrefs, res)

    with pytest.raises(KeyboardInterrupt):
        _run(data, monkeypatch, killed)
    report = json.loads((tmp_path / "report.json").read_text(encoding="utf-8"))
    assert report["tiles"]["0_0"]["years"] == ["2019", "2022", "2025"]
    assert report["frame"]["tiles"] == 1 and "1_0" not in report["tiles"]


def test_Main_MapsWithoutAReportRow_TileIsBakedAgain(tmp_path, monkeypatch):
    data = _frame(tmp_path)
    assert _run(data, monkeypatch, _fake_read()) == 0
    report = json.loads((tmp_path / "report.json").read_text(encoding="utf-8"))
    del report["tiles"]["1_0"]                                      # as a run killed before writing the row leaves it
    (tmp_path / "report.json").write_text(json.dumps(report), encoding="utf-8")

    read = _fake_read()
    assert _run(data, monkeypatch, read) == 0
    assert len(read.calls) == 1                                    # only the tile without a row is read again
    report = json.loads((tmp_path / "report.json").read_text(encoding="utf-8"))
    assert report["tiles"]["1_0"]["years"] == ["2019", "2022", "2025"]
    assert report["frame"]["tiles"] == 2                            # both tiles are in the acceptance numbers again


def test_Main_IdsWithoutAnyId_BakesNothing(tmp_path, monkeypatch):
    data = _frame(tmp_path)
    read = _fake_read()
    assert _run(data, monkeypatch, read, "--ids") == 0
    assert read.calls == []
    assert not (data / "tiles" / "0_0.gc.webp").exists()


def test_Main_NoYearForATile_TileSkipped_RunCompletes(tmp_path, monkeypatch):
    data = _frame(tmp_path)
    blind = B.lv95_box(B.tile_box(1, 0, GRID), ORIGIN)
    assert _run(data, monkeypatch, _fake_read(empty=(blind,))) == 0
    index = json.loads((data / "index.json").read_text(encoding="utf-8"))
    assert index["tiles"]["0_0"]["gnd"] == 1 and "gnd" not in index["tiles"]["1_0"]
    assert not (data / "tiles" / "1_0.gc.webp").exists()
    report = json.loads((tmp_path / "report.json").read_text(encoding="utf-8"))
    assert report["tiles"]["1_0"]["years"] == [] and report["frame"]["tiles"] == 1


def test_Main_UpdatesIndexMetaAndCoarse(tmp_path, monkeypatch):
    data = _frame(tmp_path)
    assert _run(data, monkeypatch, _fake_read()) == 0
    assert _run(data, monkeypatch, _fake_read(), "--force") == 0    # a second run must not write anything twice
    index = json.loads((data / "index.json").read_text(encoding="utf-8"))
    assert index["ground"] == {"px": 512, "materials": list(B.MATERIALS)}
    assert index["tiles"]["0_0"]["gnd"] == 1 and index["tiles"]["1_0"]["gnd"] == 1
    assert index["version"] == 1 and index["tiles"]["0_0"]["bytes"] == 1
    meta = json.loads((data / "meta.json").read_text(encoding="utf-8"))
    assert meta["sources"].count(B.SOURCE_LINE) == 1
    coarse = _read_map(data / "ground-coarse.webp")
    assert coarse.shape == (3, GRID["rows"] * B.COARSE_PX, GRID["cols"] * B.COARSE_PX)
    assert coarse.min() > 0                                         # both tiles are in it
    report = json.loads((tmp_path / "report.json").read_text(encoding="utf-8"))
    assert report["frame"]["tiles"] == 2 and report["frame"]["usable"] == 1.0


def test_BakeTile_Water_NeutralDarkColour_NoMaterial(tmp_path):
    # A cyan lake in the photo: the colour map carries the neutral water value, the material map NONE, and the
    # lake takes no part in the ground colour around it.
    def read(box, hrefs, res):
        height, width = round((box[3] - box[1]) / res), round((box[2] - box[0]) / res)
        rgb = np.full((3, len(YEARS), height, width), 122, np.uint8)
        rgb[:, :, : height // 2, :] = np.array([40, 200, 200], np.uint8)[:, None, None, None]    # the north half
        return {year: rgb[:, n] for n, year in enumerate(YEARS)}

    lake = {"rings": [[[-20.0, -20.0], [120.0, -20.0], [120.0, 50.0], [-20.0, 50.0]]]}
    B.bake_tile(_tile("0_0"), B.tile_box(0, 0, GRID), ORIGIN, {}, [], tmp_path, read=read, water=[lake])
    colour = _read_map(tmp_path / "0_0.gc.webp")
    material = _read_map(tmp_path / "0_0.gm.png")
    wet, dry = round(25 * (MAP_PX - 1) / 100), round(90 * (MAP_PX - 1) / 100)
    assert abs(int(colour[0, wet, 450]) - B.ground_photo.WATER_RGB[0]) <= 12 and colour[:, wet, 450].max() < 80
    assert material[0, wet, 450] == B.ground_photo.NONE and material[0, dry, 450] != B.ground_photo.NONE


def test_WaterNear_KeepsOnlyBodiesReachingTheBox():
    near = {"rings": [[[90.0, 10.0], [130.0, 10.0], [130.0, 30.0]]]}
    far = {"rings": [[[900.0, 10.0], [930.0, 10.0], [930.0, 30.0]]]}
    assert B.water_near([near, far], B.tile_box(0, 0, GRID)) == [near]


def test_BakeTile_SoilForest_AgreementNotDraggedDown(tmp_path):
    tile = dict(_tile("0_0"), forests=[{"ring": [[0.0, 0.0], [100.0, 0.0], [100.0, 60.0], [0.0, 60.0]]}])
    row = B.bake_tile(tile, B.tile_box(0, 0, GRID), ORIGIN, {}, [], tmp_path, read=_fake_read())
    assert row["agreement"] == 1.0                                 # only the asphalt road is a test of the photo rule
    assert row["excluded"] > row["pixels"] and 0.0 < row["excludedShare"] < 1.0


def test_FrameTotals_ExcludedSummed():
    rows = {"a": {"years": ["2019"], "usable": 0.6, "pixels": 10, "agree": 5, "excluded": 30},
            "b": {"years": ["2019"], "usable": 0.8, "pixels": 10, "agree": 10, "excluded": 10}}
    totals = B._frame_totals(rows)
    assert totals["agreement"] == 0.75 and totals["excluded"] == 40 and totals["excludedShare"] == 0.6667
