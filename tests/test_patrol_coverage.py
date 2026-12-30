"""The patrol's drive history and driven km (tools/nightly-patrol/patrol_coverage.py)."""
import importlib.util
from datetime import date
from pathlib import Path

import pytest

SPEC = importlib.util.spec_from_file_location(
    "patrol_coverage", Path(__file__).resolve().parents[1] / "tools/nightly-patrol/patrol_coverage.py")
cov = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(cov)

ROAD = {"game": "zuerich", "roads": [[0, 0, 100, 0]]}
# the pieces have their midpoints at 5, 15, ... 95: a trace that ends at 45 reaches (8 m) the first five
HALF = [[[0, 0], [45, 0]]]
MONDAY, TUESDAY = date(2026, 12, 28), date(2026, 12, 29)


def driven(tmp_path, day, document=ROAD):
    return cov.coverage(cov.split_roads(document), cov.load_drives(tmp_path, "zuerich"), day.isoformat())


def test_split_roads_longRoad_cutIntoPiecesOfAtMostTenMetres():
    pieces = cov.split_roads({"roads": [[0, 0, 25, 0, 25, 4]]})
    assert [(p[0], p[2]) for p in pieces[:3]] == [(0, 25 / 3), (25 / 3, 50 / 3), (50 / 3, 25)]
    assert pieces[3] == (25, 0, 25, 4)


def test_split_roads_duplicateAndEmptySegments_countedOnce():
    document = {"roads": [[0, 0, 10, 0], [0, 0, 10, 0], [10, 0, 0, 0], [5, 5, 5, 5]]}
    assert cov.split_roads(document) == [(0, 0, 10, 0)]


def test_coverage_traceOverHalfTheRoad_countsThatHalf(tmp_path):
    cov.save_drive(tmp_path, "zuerich", MONDAY, HALF)
    result = driven(tmp_path, MONDAY)
    assert result["driven_km"] == 0.05
    assert result["total_km"] == 0.1
    assert result["tonight"] == {0, 1, 2, 3, 4}
    assert result["earlier"] == set()


def test_coverage_midpointWithinReachBeyondTraceEnd_counts(tmp_path):
    cov.save_drive(tmp_path, "zuerich", MONDAY, [[[0, 0], [50, 0]]])
    assert driven(tmp_path, MONDAY)["driven_km"] == 0.06


def test_coverage_sameTraceOnTwoNights_countsOnce(tmp_path):
    cov.save_drive(tmp_path, "zuerich", MONDAY, HALF)
    cov.save_drive(tmp_path, "zuerich", TUESDAY, HALF)
    result = driven(tmp_path, TUESDAY)
    assert result["driven_km"] == 0.05
    assert result["tonight"] == set()
    assert result["earlier"] == {0, 1, 2, 3, 4}


def test_save_drive_sameTraceTwiceOnOneNight_keptOnce(tmp_path):
    cov.save_drive(tmp_path, "zuerich", MONDAY, HALF)
    cov.save_drive(tmp_path, "zuerich", MONDAY, HALF)
    assert cov.load_drives(tmp_path, "zuerich") == {"2026-12-28": HALF}
    assert driven(tmp_path, MONDAY)["driven_km"] == 0.05


def test_save_drive_secondRunOfADay_mergesBoth(tmp_path):
    other = [[[60, 0], [85, 0]]]
    cov.save_drive(tmp_path, "zuerich", MONDAY, HALF)
    cov.save_drive(tmp_path, "zuerich", MONDAY, other)
    assert cov.load_drives(tmp_path, "zuerich") == {"2026-12-28": HALF + other}
    assert [p.name for p in (tmp_path / "zuerich").iterdir()] == ["2026-12-28.json"]


def test_coverage_laterNight_notCounted(tmp_path):
    cov.save_drive(tmp_path, "zuerich", TUESDAY, HALF)
    assert driven(tmp_path, MONDAY)["driven_km"] == 0


def test_coverage_traceTwentyMetresBesideTheRoad_countsNothing(tmp_path):
    cov.save_drive(tmp_path, "zuerich", MONDAY, [[[0, 20], [100, 20]]])
    assert driven(tmp_path, MONDAY)["driven_km"] == 0


def test_coverage_traceAcrossGridCells_findsThePieces(tmp_path):
    road = {"roads": [[-120, 49, 120, 49]]}
    cov.save_drive(tmp_path, "zuerich", MONDAY, [[[-120, 52], [120, 52]]])
    result = driven(tmp_path, MONDAY, road)
    assert result["driven_km"] == result["total_km"] == 0.24


def test_load_drives_noFolder_isEmpty(tmp_path):
    assert cov.load_drives(tmp_path, "zuerich") == {}


def test_load_drives_corruptFile_skippedWithNote(tmp_path, capsys):
    cov.save_drive(tmp_path, "zuerich", MONDAY, HALF)
    for day, content in (("24", "{not json"), ("25", "{}"), ("26", '[[["a", 0], [1, 0]]]'), ("27", "[[[1]]]")):
        (tmp_path / "zuerich" / f"2026-12-{day}.json").write_text(content)
    assert cov.load_drives(tmp_path, "zuerich") == {"2026-12-28": HALF}
    out = capsys.readouterr().out
    assert all(f"2026-12-{day}.json" in out for day in ("24", "25", "26", "27"))


@pytest.mark.parametrize("content", [b"{not json", b"{}", b"\xff\xfe", b"[[[NaN, 0], [1, 0]]]"])
def test_save_drive_unusableFileOfTheDay_movedAsideNotOverwritten(tmp_path, capsys, content):
    path = tmp_path / "zuerich" / "2026-12-28.json"
    path.parent.mkdir()
    path.write_bytes(content)
    cov.save_drive(tmp_path, "zuerich", MONDAY, HALF)
    path.write_bytes(content + b" ")
    cov.save_drive(tmp_path, "zuerich", MONDAY, HALF)
    aside = sorted(p for p in path.parent.iterdir() if p != path)
    assert [p.read_bytes() for p in aside] == [content, content + b" "]
    assert not any(p.match("*.json") for p in aside)
    assert cov.load_drives(tmp_path, "zuerich") == {"2026-12-28": HALF}
    assert aside[0].name in capsys.readouterr().out


@pytest.mark.parametrize("bad", [[None, 0], [float("nan"), 0], [0, float("inf")], [1], "x"])
def test_save_drive_badIncomingPoint_leftOutAndGoodDataKept(tmp_path, capsys, bad):
    cov.save_drive(tmp_path, "zuerich", MONDAY, HALF)
    cov.save_drive(tmp_path, "zuerich", MONDAY, [[[60, 0], [70, 0], bad, [80, 0], [85, 0]], [bad], None])
    assert cov.load_drives(tmp_path, "zuerich") == {
        "2026-12-28": HALF + [[[60, 0], [70, 0]], [[80, 0], [85, 0]]]}
    assert "left out" in capsys.readouterr().out


@pytest.mark.parametrize("value", ["NaN", "Infinity", "-Infinity"])
def test_load_drives_nonFiniteCoordinate_skippedWithNote(tmp_path, capsys, value):
    (tmp_path / "zuerich").mkdir()
    (tmp_path / "zuerich" / "2026-12-28.json").write_text(f"[[[{value}, 0], [1, 0]]]")
    assert cov.load_drives(tmp_path, "zuerich") == {}
    assert "skipped" in capsys.readouterr().out


def test_save_drive_syncsBeforeReplacing(tmp_path, monkeypatch):
    calls = []
    fsync, replace = cov.os.fsync, cov.os.replace
    monkeypatch.setattr(cov.os, "fsync", lambda fd: (calls.append(("fsync", cov.os.fstat(fd).st_size)), fsync(fd)))
    monkeypatch.setattr(cov.os, "replace", lambda a, b: (calls.append(("replace", a.stat().st_size)), replace(a, b)))
    cov.save_drive(tmp_path, "zuerich", MONDAY, HALF)
    assert [name for name, _ in calls] == ["fsync", "replace"]
    assert calls[0][1] == calls[1][1] > 0
