"""#2645: the nightly patrol's area rotation, state and push text (tools/nightly-patrol/nightly_patrol.py)."""
import importlib.util
import json
from datetime import date
from pathlib import Path

import pytest

SPEC = importlib.util.spec_from_file_location(
    "nightly_patrol", Path(__file__).resolve().parents[1] / "tools/nightly-patrol/nightly_patrol.py")
patrol = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(patrol)
DONE = {"drive": {"counts": {"water": 2, "road": 1}, "completed": True, "reached_m": 900, "route_m": 900}}
AREA = {"centre": "1,2", "ok": True, "summary": DONE}
KEYS = [f"{n},{n}" for n in range(1, 8)]


# --- the state file ---------------------------------------------------------------------------------------------------

def test_load_state_missingFile_startsOver_andSaysSo(tmp_path, capsys):
    assert patrol.load_state(tmp_path / "areas.json") == {}
    assert "start" in capsys.readouterr().out.lower()


@pytest.mark.parametrize("content", ["{not json", "[]", '{"zuerich": "oops"}', '{"zuerich": {"1,1": 5}}', ""])
def test_load_state_corruptFile_startsOver_andSaysSo(tmp_path, capsys, content):
    path = tmp_path / "areas.json"
    path.write_text(content)
    assert patrol.load_state(path) == {}
    assert "corrupt" in capsys.readouterr().out.lower()


def test_save_state_roundTrips_atomically_andCreatesTheFolder(tmp_path):
    path = tmp_path / "new" / "areas.json"
    patrol.save_state(path, {"zuerich": {"1,1": "2026-12-28"}})
    assert patrol.load_state(path) == {"zuerich": {"1,1": "2026-12-28"}}
    assert [entry.name for entry in path.parent.iterdir()] == ["areas.json"]


def test_save_state_failure_keepsTheOldFile(tmp_path, monkeypatch):
    path = tmp_path / "areas.json"
    patrol.save_state(path, {"zuerich": {"1,1": "2026-12-27"}})
    monkeypatch.setattr(patrol.os, "replace", lambda *_: (_ for _ in ()).throw(OSError("disk")))
    with pytest.raises(OSError):
        patrol.save_state(path, {"zuerich": {"1,1": "2026-12-28"}})
    assert json.loads(path.read_text()) == {"zuerich": {"1,1": "2026-12-27"}}


# --- which areas tonight ----------------------------------------------------------------------------------------------

def test_pick_neverPatrolledFirst_inListOrder():
    assert patrol.pick(KEYS, {}, 3) == ["1,1", "2,2", "3,3"]


def test_pick_afterThatTheLongestAgo():
    done = {"1,1": "2026-12-20", "2,2": "2026-12-10", "3,3": "2026-12-15"}
    assert patrol.pick(KEYS[:3], done, 3) == ["2,2", "3,3", "1,1"]


def test_pick_neverPatrolledBeatsAnyDate():
    assert patrol.pick(KEYS[:3], {"1,1": "2026-01-01", "2,2": "2026-01-02"}, 1) == ["3,3"]


def test_pick_equalDatesKeepTheListOrder_soTheNightIsDeterministic():
    done = {key: "2026-12-01" for key in KEYS}
    assert patrol.pick(KEYS, done, 3) == patrol.pick(KEYS, dict(done), 3) == ["1,1", "2,2", "3,3"]


def test_pick_moreThanThereAre_givesAll_andIgnoresStateOfRemovedAreas():
    assert patrol.pick(["1,1", "2,2"], {"9,9": "2026-12-01"}, 9) == ["1,1", "2,2"]


def test_coverage_countsOnlyAreasOfTheCurrentList():
    assert patrol.coverage(KEYS, {"1,1": "2026-12-01", "3,3": "2026-12-02", "99,99": "2026-12-03"}) == (2, 7)


def test_mode_of_rotatesByDate_throughAllThree():
    modes = [patrol.mode_of(date(2026, 12, day)) for day in range(1, 7)]
    assert set(modes) == {"derived", "procedural", "photo"} and modes[:3] == modes[3:]


# --- what counts as patrolled ----------------------------------------------------------------------------------------

def test_area_ok_needsExitZeroAndMostOfTheRoute():
    assert patrol.area_ok(0, DONE)
    assert not patrol.area_ok(1, DONE)
    assert not patrol.area_ok(0, {})
    assert not patrol.area_ok(0, {"drive": {"counts": {}, "completed": True, "reached_m": 0, "route_m": 0}})
    assert not patrol.area_ok(0, {"drive": {"counts": {}, "completed": False, "reached_m": 300, "route_m": 900}})
    assert patrol.area_ok(0, {"drive": {"counts": {}, "completed": False, "reached_m": 760, "route_m": 900}})


def test_mark_done_onlyOkAreasOfTheList():
    state = {"zuerich": {"1,1": "2026-12-01"}}
    results = [{"centre": "1,1", "ok": True, "summary": DONE}, {"centre": "2,2", "ok": False, "summary": DONE},
               {"centre": "77,77", "ok": True, "summary": DONE}, {"centre": None, "ok": True, "summary": DONE}]
    patrol.mark_done(state, "zuerich", results, KEYS, date(2026, 12, 28))
    assert state == {"zuerich": {"1,1": "2026-12-28"}}


# --- the push ---------------------------------------------------------------------------------------------------------

def test_game_line_counts_new_findings_todaysAreas_andCoverage():
    line = patrol.game_line("zuerich", "success", [AREA], {"a"}, {"a", "b", "c"}, (27, 190))
    assert line == ("Zürich: 2 neue Funde (3 insgesamt auf der Strecke) · heute 1 von 1 Gebieten geschafft, bisher 27 von 190", True)


def test_game_line_oneNewFinding_isSingular():
    assert patrol.game_line("zuerich", "success", [AREA], {"a"}, {"a", "b"}, None)[0].startswith("Zürich: 1 neuer Fund (3 insgesamt")


def test_game_line_withoutAreaList_hasNoCoverage():
    line = patrol.game_line("zuerich", "success", [AREA], {"a"}, {"a", "b"}, None)[0]
    assert line.endswith("· heute 1 von 1 Gebieten geschafft") and "bisher" not in line


def test_game_line_areasAreAddedUp_modesOfOneAreaAreNot():
    modes = {"derived": DONE["drive"], "photo": {"counts": {"water": 4}, "completed": True}}
    results = [{"centre": "1,1", "ok": True, "summary": modes}, {"centre": "2,2", "ok": True, "summary": DONE}]
    assert "(7 insgesamt" in patrol.game_line("zuerich", "success", results, set(), set(), None)[0]


def test_game_line_unreadable_service_is_not_zero_new():
    line, fine = patrol.game_line("hochrhein", "success", [AREA], None, {"a"}, (1, 4))
    assert "unbekannt" in line and not fine


def test_game_line_incompleteAreaIsSaid():
    cut = {"summary": {"drive": {"counts": {}, "completed": False}}, "ok": False, "centre": "1,1"}
    assert "Strecke nicht ganz abgefahren" in patrol.game_line("zuerich", "success", [cut], set(), set(), None)[0]


def test_game_line_oneFailedArea_keepsTheOthersFindings_andNamesIt():
    """Night of 2026-12-29: one Zürich area had no route, which hid the findings of the other eight."""
    lost = {"centre": "314,-891", "ok": False, "summary": {}}
    line, fine = patrol.game_line("zuerich", "failure", [AREA, lost], {"a"}, {"a", "b"}, (17, 190))
    assert line == "Zürich: 1 neuer Fund (3 insgesamt auf der Strecke) · heute 1 von 2 Gebieten geschafft, bisher 17 von 190" \
                   " · nicht geschafft: 314,-891"
    assert not fine


def test_game_line_failedJob_withGoodAreas_saysTheJob():
    line, fine = patrol.game_line("zuerich", "failure", [AREA], set(), set(), None)
    assert line.endswith("· Job: failure") and not fine


def test_game_line_skipped_or_missing_job_is_a_failure():
    assert patrol.game_line("zuerich", "skipped", [], set(), set(), None) == ("Zürich: fehlgeschlagen, kein Ergebnis (skipped)", False)
    assert not patrol.game_line("zuerich", None, [], set(), set(), None)[1]
    assert not patrol.game_line("zuerich", "success", [], set(), set(), None)[1]


def test_job_ident_readsTheWorkflowsJobNames():
    assert patrol.job_ident("patrol (zuerich #2)") == ("zuerich", 2)
    assert patrol.job_ident("patrol (hochrhein #1)") == ("hochrhein", 1)
    assert patrol.job_ident("guard") is None


def test_game_conclusion_allJobsMustSucceed():
    jobs = [{"name": "patrol (zuerich #1)", "conclusion": "success"}, {"name": "patrol (zuerich #2)", "conclusion": "failure"},
            {"name": "patrol (hochrhein #1)", "conclusion": "success"}]
    assert patrol.game_conclusion(jobs, "zuerich") == "failure"
    assert patrol.game_conclusion(jobs, "hochrhein") == "success"
    assert patrol.game_conclusion(jobs[:1], "hochrhein") is None


def test_report_usesTheNightsOwnCount_marksOnlyGoodAreas_andSaysTheCoverage(monkeypatch):
    monkeypatch.setattr(patrol, "fingerprints", lambda game: {"a", "b", "c"})
    monkeypatch.setattr(patrol, "job_results", lambda run, game, shard: [
        {"centre": f"{shard},{shard}", "ok": shard != 2, "summary": DONE}])
    jobs = [{"name": f"patrol (zuerich #{n})", "conclusion": "success"} for n in (1, 2, 3)]
    state = {}
    title, text, priority, _ = patrol.report(1, jobs, {"zuerich": {"a"}}, ["zuerich"], {"zuerich": KEYS}, state, date(2026, 12, 28))
    assert state == {"zuerich": {"1,1": "2026-12-28", "3,3": "2026-12-28"}}
    assert (title, priority) == ("Patrouille: 2 neue Funde", 3)
    assert text == "Zürich: 2 neue Funde (9 insgesamt auf der Strecke) · heute 2 von 3 Gebieten geschafft, bisher 2 von 7" \
                   " · nicht geschafft: 2,2"


def test_report_failedJob_ranksOverNewFindings(monkeypatch):
    monkeypatch.setattr(patrol, "fingerprints", lambda game: {"a", "b"})
    monkeypatch.setattr(patrol, "job_results", lambda run, game, shard: [AREA])
    jobs = [{"name": "patrol (zuerich #1)", "conclusion": "success"}, {"name": "patrol (hochrhein #1)", "conclusion": "failure"}]
    before = {"zuerich": {"a"}, "hochrhein": {"a"}}
    title, _, priority, _ = patrol.report(1, jobs, before, ["zuerich", "hochrhein"], {}, {}, date(2026, 12, 28))
    assert (title, priority) == ("Patrouille: Problem", 4)
    jobs[1]["conclusion"] = "success"
    assert patrol.report(1, jobs, before, ["zuerich", "hochrhein"], {}, {}, date(2026, 12, 28))[0] == "Patrouille: 2 neue Funde"
    assert patrol.report(1, jobs, {"zuerich": {"a", "b"}, "hochrhein": {"a", "b"}}, ["zuerich", "hochrhein"], {}, {}, date(2026, 12, 28))[2] == 2


# --- the dispatch -----------------------------------------------------------------------------------------------------

def test_dispatch_fields_carryCentresAndTheNightsMode():
    fields = patrol.dispatch_fields({"zuerich": ["1,1", "2,2"], "hochrhein": ["3,3"]}, date(2026, 12, 28))
    assert fields == {"zuerich_centres": "1,1;2,2", "hochrhein_centres": "3,3", "modes": patrol.mode_of(date(2026, 12, 28)), "budget": "28"}


def test_dispatch_fields_gameWithoutAreaList_isLeftToTheWorkflowsDefault():
    assert patrol.dispatch_fields({"zuerich": None, "hochrhein": ["3,3"]}, date(2026, 12, 28)) == {
        "hochrhein_centres": "3,3", "modes": patrol.mode_of(date(2026, 12, 28)), "budget": "28"}


def test_keys_of_readsTheAreaFile_andRefusesGarbage():
    assert patrol.keys_of({"areas": [{"cx": 1, "cz": -2, "metres": 9}, {"cx": 3.5, "cz": 4}]}) == ["1,-2", "3.5,4"]
    for bad in ({}, {"areas": []}, {"areas": [{"cx": "x", "cz": 1}]}, {"areas": [{"cx": 1}]}):
        with pytest.raises(ValueError):
            patrol.keys_of(bad)


# --- the picture of the night's new findings ---------------------------------------------------------------------------

def record(game, kind, number, png=True):
    return {"fingerprint": f"{game}:{kind}:{number}", "game": game, "kind": kind, "text": f"Strasse {number} / Ecke", "png": "x.png" if png else None}


def test_pick_tiles_interleavesGames_capsAtTwelve_andCountsTheRest():
    new = {"zuerich": [record("zuerich", "road", n) for n in range(20)], "hochrhein": [record("hochrhein", "water", n) for n in range(3)]}
    tiles, more = patrol.pick_tiles(new, 12)
    assert len(tiles) == 12 and more == 11
    assert [t["game"] for t in tiles[:4]] == ["zuerich", "hochrhein", "zuerich", "hochrhein"]


def test_pick_tiles_findingsWithoutPictureAreOnlyCounted():
    tiles, more = patrol.pick_tiles({"zuerich": [record("zuerich", "road", 1, png=False), record("zuerich", "road", 2)]}, 12)
    assert [t["fingerprint"] for t in tiles] == ["zuerich:road:2"] and more == 1


def test_pick_tiles_nothingNew_isNoTiles():
    assert patrol.pick_tiles({"zuerich": []}, 12) == ([], 0)


def test_caption_namesGameKindAndShortPlace():
    text = patrol.caption(record("zuerich", "road", 7) | {"text": "x" * 80})
    assert text.startswith("Zürich · road · ") and len(text) < 70


def png_bytes(color):
    from io import BytesIO
    from PIL import Image
    buffer = BytesIO()
    Image.new("RGB", (1280, 720), color).save(buffer, "PNG")
    return buffer.getvalue()


def test_make_sheet_pillow_givesASmallJpegWithAllTiles():
    pytest.importorskip("PIL")
    from io import BytesIO
    from PIL import Image
    items = [(record("zuerich", "road", n), png_bytes((n * 20, 90, 200))) for n in range(12)]
    data = patrol.make_sheet(items, 5)
    assert data[:2] == b"\xff\xd8" and len(data) < 1_000_000
    assert Image.open(BytesIO(data)).size[0] >= 900


def test_make_sheet_withoutPillow_triesFfmpeg(monkeypatch):
    monkeypatch.setattr(patrol, "sheet_with_pillow", lambda items, more: (_ for _ in ()).throw(ImportError("no PIL")))
    monkeypatch.setattr(patrol, "sheet_with_ffmpeg", lambda items: b"\xff\xd8ffmpeg")
    assert patrol.make_sheet([(record("zuerich", "road", 1), b"png")], 0) == b"\xff\xd8ffmpeg"


def test_make_sheet_everythingFails_isNone_notAnError(monkeypatch):
    monkeypatch.setattr(patrol, "sheet_with_pillow", lambda items, more: (_ for _ in ()).throw(ImportError("no PIL")))
    monkeypatch.setattr(patrol, "sheet_with_ffmpeg", lambda items: (_ for _ in ()).throw(OSError("no ffmpeg")))
    assert patrol.make_sheet([(record("zuerich", "road", 1), b"png")], 0) is None


def test_night_sheet_keepsALocalCopy_andPrunesOldOnes(tmp_path, monkeypatch):
    monkeypatch.setattr(patrol, "reports", lambda game: [record(game, "road", n) for n in range(3)])
    monkeypatch.setattr(patrol, "fetch_png", lambda fp: b"png")
    monkeypatch.setattr(patrol, "make_sheet", lambda items, more: b"\xff\xd8sheet")
    sheets = tmp_path / "sheets"
    sheets.mkdir()
    (sheets / "2026-10-01.jpg").write_bytes(b"old")
    (sheets / "2026-12-20.jpg").write_bytes(b"recent")
    data = patrol.night_sheet({"zuerich": {"zuerich:road:0"}}, {"zuerich": {"zuerich:road:0", "zuerich:road:1", "zuerich:road:2"}}, sheets, date(2026, 12, 28))
    assert data == b"\xff\xd8sheet" and (sheets / "2026-12-28.jpg").read_bytes() == data
    assert not (sheets / "2026-10-01.jpg").exists() and (sheets / "2026-12-20.jpg").exists()


def test_night_sheet_noNewFinding_orUnreadableService_isNone(tmp_path):
    assert patrol.night_sheet({"zuerich": {"a"}}, {"zuerich": {"a"}}, tmp_path, date(2026, 12, 28)) is None
    assert patrol.night_sheet({"zuerich": None}, {"zuerich": {"a"}}, tmp_path, date(2026, 12, 28)) is None


def test_night_sheet_failure_isNone_notAnError(tmp_path, monkeypatch):
    monkeypatch.setattr(patrol, "reports", lambda game: (_ for _ in ()).throw(RuntimeError("boom")))
    assert patrol.night_sheet({"zuerich": set()}, {"zuerich": {"a"}}, tmp_path, date(2026, 12, 28)) is None


def test_push_failedPicture_stillSendsTheText(monkeypatch):
    sent = []
    monkeypatch.setattr(patrol, "ntfy_login", lambda: "Basic x")
    monkeypatch.setattr(patrol, "put_picture", lambda *args: (_ for _ in ()).throw(OSError("too big")))
    monkeypatch.setattr(patrol, "post_text", lambda *args: sent.append(args))
    monkeypatch.setattr(patrol.time, "sleep", lambda s: None)
    patrol.push("T", "text", 3, ["mag"], None, b"\xff\xd8")
    assert sent and sent[0][0] == "T"


def test_night_sheet_blackScreenshotsAreSkipped_andCounted(tmp_path, monkeypatch):
    pytest.importorskip("PIL")
    seen = {}
    monkeypatch.setattr(patrol, "reports", lambda game: [record(game, "road", n) for n in range(4)])
    monkeypatch.setattr(patrol, "fetch_png", lambda fp: png_bytes((0, 0, 0) if fp.endswith(("0", "1")) else (90, 120, 200)))
    monkeypatch.setattr(patrol, "make_sheet", lambda items, more: seen.update(n=len(items), more=more) or b"\xff\xd8")
    now = {f"zuerich:road:{n}" for n in range(4)}
    assert patrol.night_sheet({"zuerich": set()}, {"zuerich": now}, tmp_path, date(2026, 12, 28))
    assert seen == {"n": 2, "more": 2}


def test_is_black_tellsBlackFromScene_andNeverRaises():
    pytest.importorskip("PIL")
    assert patrol.is_black(png_bytes((0, 0, 0))) and not patrol.is_black(png_bytes((90, 120, 200)))
    assert not patrol.is_black(b"not an image")
