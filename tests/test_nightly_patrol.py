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
    patrol.save_state(path, {"zuerich": {"1,1": ["2026-12-28"]}})
    assert patrol.load_state(path) == {"zuerich": {"1,1": ["2026-12-28"]}}
    assert [entry.name for entry in path.parent.iterdir()] == ["areas.json"]


def test_save_state_failure_keepsTheOldFile(tmp_path, monkeypatch):
    path = tmp_path / "areas.json"
    patrol.save_state(path, {"zuerich": {"1,1": ["2026-12-27"]}})
    monkeypatch.setattr(patrol.os, "replace", lambda *_: (_ for _ in ()).throw(OSError("disk")))
    with pytest.raises(OSError):
        patrol.save_state(path, {"zuerich": {"1,1": ["2026-12-28"]}})
    assert json.loads(path.read_text()) == {"zuerich": {"1,1": ["2026-12-27"]}}


# --- which areas tonight ----------------------------------------------------------------------------------------------

def test_pick_neverPatrolledFirst_inListOrder():
    assert patrol.pick(KEYS, {}, 3) == ["1,1", "2,2", "3,3"]


def test_pick_afterThatTheLongestAgo():
    done = {"1,1": ["2026-12-20"], "2,2": ["2026-12-10"], "3,3": ["2026-12-15"]}
    assert patrol.pick(KEYS[:3], done, 3) == ["2,2", "3,3", "1,1"]


def test_pick_neverPatrolledBeatsAnyDate():
    assert patrol.pick(KEYS[:3], {"1,1": ["2026-01-01"], "2,2": ["2026-01-02"]}, 1) == ["3,3"]


def test_pick_equalDatesKeepTheListOrder_soTheNightIsDeterministic():
    done = {key: ["2026-12-01"] for key in KEYS}
    assert patrol.pick(KEYS, done, 3) == patrol.pick(KEYS, dict(done), 3) == ["1,1", "2,2", "3,3"]


def test_pick_moreThanThereAre_givesAll_andIgnoresStateOfRemovedAreas():
    assert patrol.pick(["1,1", "2,2"], {"9,9": ["2026-12-01"]}, 9) == ["1,1", "2,2"]


def test_coverage_countsOnlyAreasOfTheCurrentList():
    assert patrol.coverage(KEYS, {"1,1": ["2026-12-01"], "3,3": ["2026-12-02"], "99,99": ["2026-12-03"]}) == (2, 7)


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
    state = {"zuerich": {"1,1": ["2026-12-01"]}}
    results = [{"centre": "1,1", "ok": True, "summary": DONE}, {"centre": "2,2", "ok": False, "summary": DONE},
               {"centre": "77,77", "ok": True, "summary": DONE}, {"centre": None, "ok": True, "summary": DONE}]
    patrol.mark_done(state, "zuerich", results, KEYS, date(2026, 12, 28))
    assert state == {"zuerich": {"1,1": ["2026-12-01", "2026-12-28"]}}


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
    assert state == {"zuerich": {"1,1": ["2026-12-28"], "3,3": ["2026-12-28"]}}
    assert (title, priority) == ("Patrouille: 2 neue Funde", 3)
    assert text == "Zürich: 2 neue Funde (9 insgesamt auf der Strecke) · heute 2 von 3 Gebieten geschafft, bisher 2 von 7" \
                   " · nicht geschafft: 2,2"


def test_report_failedJob_ranksOverNewFindings(monkeypatch):
    monkeypatch.setattr(patrol, "fingerprints", lambda game: {"a", "b"})
    monkeypatch.setattr(patrol, "job_results", lambda run, game, shard: [AREA])
    jobs = [{"name": "patrol (zuerich #1)", "conclusion": "success"}, {"name": "patrol (hochrhein #1)", "conclusion": "failure"}]
    before = {"zuerich": {"a"}, "hochrhein": {"a"}}
    title, _, priority, _ = patrol.report(1, jobs, before, ["zuerich", "hochrhein"], {}, {}, date(2026, 12, 28))
    assert (title, priority) == ("Patrouille: 2 neue Funde, Problem", 4)   # #2794: the problem no longer hides the new findings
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


# --- #2794: an area without a route, a black session, a partly failed night ---------------------------------------------

NO_ROUTE_EXIT, BLACK_EXIT = 4, 5
BLACK = {"photo": {"counts": {"road": 3}, "completed": True, "reached_m": 900, "route_m": 900, "black_shots": 9, "shots": 10}}


def test_area_status_tellsTheFourEndingsApart():
    assert patrol.area_status(0, DONE) == "ok"
    assert patrol.area_status(NO_ROUTE_EXIT, {}) == "noroute"
    assert patrol.area_status(BLACK_EXIT, BLACK) == "black"
    assert patrol.area_status(3, {}) == "failed"
    assert patrol.area_status(1, DONE) == "failed"
    assert patrol.area_status(0, {}) == "failed"
    cut = {"photo": {"counts": {}, "completed": False, "reached_m": 100, "route_m": 900}}
    assert patrol.area_status(0, cut) == "incomplete"


def test_area_ok_isFalseForANoRouteAndABlackArea():
    assert not patrol.area_ok(NO_ROUTE_EXIT, {})
    assert not patrol.area_ok(BLACK_EXIT, BLACK)


def test_area_ok_exitZeroButManyBlackShots_isNotPatrolled():
    assert not patrol.area_ok(0, BLACK)


def test_load_state_acceptsTheNoRouteMemory_andKeepsIt(tmp_path):
    path = tmp_path / "areas.json"
    state = {"zuerich": {"1,1": ["2026-12-28"]}, "_no_route": {"zuerich": {"list": "abc", "areas": {"2,2": "2026-12-29"}}}}
    patrol.save_state(path, state)
    assert patrol.load_state(path) == state


@pytest.mark.parametrize("memory", ["oops", {"zuerich": "x"}, {"zuerich": {"list": 1, "areas": {}}}, {"zuerich": {"list": "a", "areas": {"1,1": 5}}}])
def test_load_state_badNoRouteMemory_startsOver(tmp_path, capsys, memory):
    path = tmp_path / "areas.json"
    path.write_text(json.dumps({"_no_route": memory}))
    assert patrol.load_state(path) == {}
    assert "corrupt" in capsys.readouterr().out.lower()


def test_mark_no_route_recordsTheAreaForThisList():
    state = {}
    results = [{"centre": "2,2", "status": "noroute", "ok": False, "summary": {}}, {"centre": "1,1", "status": "ok", "ok": True, "summary": DONE}]
    patrol.mark_no_route(state, "zuerich", results, KEYS, date(2026, 12, 29))
    assert patrol.no_route_keys(state, "zuerich", KEYS) == {"2,2"}
    assert state["_no_route"]["zuerich"]["areas"] == {"2,2": "2026-12-29"}


def test_no_route_isForgotten_whenTheAreaListChanges():
    state = {}
    patrol.mark_no_route(state, "zuerich", [{"centre": "2,2", "status": "noroute", "ok": False, "summary": {}}], KEYS, date(2026, 12, 29))
    assert patrol.no_route_keys(state, "zuerich", KEYS + ["9,9"]) == set()
    assert patrol.no_route_keys(state, "zuerich", KEYS[:6]) == set()   # a shorter list is a different list too


def test_mark_no_route_onAChangedList_startsTheMemoryOver():
    state = {}
    old = [{"centre": "2,2", "status": "noroute", "ok": False, "summary": {}}]
    patrol.mark_no_route(state, "zuerich", old, KEYS, date(2026, 12, 29))
    patrol.mark_no_route(state, "zuerich", [{"centre": "3,3", "status": "noroute", "ok": False, "summary": {}}], KEYS + ["9,9"], date(2026, 12, 30))
    assert patrol.no_route_keys(state, "zuerich", KEYS + ["9,9"]) == {"3,3"}


def test_pick_skipsAreasWithoutRoute_andTakesTheNextOnes():
    assert patrol.pick(KEYS, {}, 3, skip={"1,1"}) == ["2,2", "3,3", "4,4"]


def test_coverage_leavesAreasWithoutRouteOutOfTheTotal():
    assert patrol.coverage(KEYS, {"1,1": ["2026-12-01"]}, skip={"2,2"}) == (1, 6)


def two_zuerich_jobs(monkeypatch, shard_results):
    monkeypatch.setattr(patrol, "fingerprints", lambda game: {"a", "b", "c", "d"})
    monkeypatch.setattr(patrol, "job_results", lambda run, game, shard: shard_results[shard])
    return [{"name": f"patrol (zuerich #{n})", "conclusion": c} for n, c in ((1, "success"), (2, "failure"))]


def result(centre, status, summary=DONE):
    return {"centre": centre, "status": status, "ok": status == "ok", "code": {"ok": 0, "noroute": NO_ROUTE_EXIT, "black": BLACK_EXIT, "failed": 3}[status],
            "summary": summary}


def test_report_areaWithoutRoute_isNoted_notAProblem_andNeverPickedAgain(monkeypatch):
    jobs = two_zuerich_jobs(monkeypatch, {1: [result("1,1", "ok")], 2: [result("2,2", "noroute", {}), result("3,3", "ok")]})
    state = {}
    title, text, priority, _ = patrol.report(1, jobs, {"zuerich": {"a"}}, ["zuerich"], {"zuerich": KEYS}, state, date(2026, 12, 29))
    assert (title, priority) == ("Patrouille: 3 neue Funde", 3)
    assert "2,2" in text and "keine Strecke" in text
    assert state["zuerich"] == {"1,1": ["2026-12-29"], "3,3": ["2026-12-29"]}
    assert patrol.no_route_keys(state, "zuerich", KEYS) == {"2,2"}
    assert patrol.pick(KEYS, state["zuerich"], 9, skip=patrol.no_route_keys(state, "zuerich", KEYS))[0] == "4,4"


def test_report_failedArea_stillNamesTheNewFindings_andSaysWhichAreaAndWhy(monkeypatch):
    jobs = two_zuerich_jobs(monkeypatch, {1: [result("1,1", "ok")], 2: [result("2,2", "failed", {}), result("3,3", "ok")]})
    title, text, priority, _ = patrol.report(1, jobs, {"zuerich": {"a"}}, ["zuerich"], {"zuerich": KEYS}, {}, date(2026, 12, 29))
    assert title.startswith("Patrouille: 3 neue Funde") and "Problem" in title and priority == 4
    assert "3 neue" in text and "2,2" in text and "fehlgeschlagen" in text and "Exit 3" in text


def test_report_blackArea_isSaid_andNotMarkedDone(monkeypatch):
    jobs = two_zuerich_jobs(monkeypatch, {1: [result("1,1", "ok")], 2: [result("2,2", "black", BLACK)]})
    state = {}
    title, text, priority, _ = patrol.report(1, jobs, {"zuerich": {"a"}}, ["zuerich"], {"zuerich": KEYS}, state, date(2026, 12, 29))
    assert priority == 4 and "Problem" in title
    assert "2,2" in text and "schwarz" in text and "9 von 10" in text
    assert state["zuerich"] == {"1,1": ["2026-12-29"]}


def test_report_failedJobWithoutAnyArea_isStillAProblem(monkeypatch):
    jobs = two_zuerich_jobs(monkeypatch, {1: [result("1,1", "ok")], 2: []})
    title, text, priority, _ = patrol.report(1, jobs, {"zuerich": {"a"}}, ["zuerich"], {"zuerich": KEYS}, {}, date(2026, 12, 29))
    assert priority == 4 and "Problem" in title and "Job: failure" in text


def test_report_onlyNoRouteAreasInAFailedJob_isNotAProblem(monkeypatch):
    jobs = two_zuerich_jobs(monkeypatch, {1: [result("1,1", "ok")], 2: [result("2,2", "noroute", {})]})
    assert patrol.report(1, jobs, {"zuerich": {"a"}}, ["zuerich"], {"zuerich": KEYS}, {}, date(2026, 12, 29))[2] == 3


def test_report_nothingNewButAProblem_titleIsJustProblem(monkeypatch):
    jobs = two_zuerich_jobs(monkeypatch, {1: [result("1,1", "ok")], 2: [result("2,2", "failed", {})]})
    assert patrol.report(1, jobs, {"zuerich": {"a", "b", "c", "d"}}, ["zuerich"], {"zuerich": KEYS}, {}, date(2026, 12, 29))[0] == "Patrouille: Problem"


def test_main_sendsTheSheetAlsoWhenAnAreaFailed(tmp_path, monkeypatch):
    pytest.importorskip("PIL")
    sent = []
    monkeypatch.setattr(patrol, "load_areas", lambda game, ref: KEYS)
    monkeypatch.setattr(patrol, "fingerprints", lambda game: {"a"})
    monkeypatch.setattr(patrol, "start", lambda extra, ref="main": 7)
    monkeypatch.setattr(patrol, "wait", lambda run_id: [{"name": "patrol (zuerich #1)", "conclusion": "failure"}])
    monkeypatch.setattr(patrol, "report", lambda *args: ("Patrouille: 5 neue Funde, Problem", "Zürich: 5 neue", 4, ["warning"]))
    monkeypatch.setattr(patrol, "night_sheet", lambda *args: b"\xff\xd8sheet")
    monkeypatch.setattr(patrol, "automation_lines", lambda *args, **kwargs: [])   # never touch the live service from a test
    monkeypatch.setattr(patrol, "push", lambda *args, **kwargs: sent.append((args, kwargs)))
    assert patrol.main(["--state", str(tmp_path / "areas.json"), "-f", "game=zuerich"]) == 0
    assert sent and sent[0][1].get("image") == b"\xff\xd8sheet"


# --- state history: the last 10 clean nights per area (anomaly automation, stage A) -----------------------------------

def test_load_state_oldShape_aStringBecomesAOneEntryList(tmp_path):
    path = tmp_path / "areas.json"
    path.write_text(json.dumps({"zuerich": {"1,1": "2026-12-28"}, "_no_route": {"zuerich": {"list": "abc", "areas": {"2,2": "2026-12-29"}}}}))
    assert patrol.load_state(path) == {"zuerich": {"1,1": ["2026-12-28"]}, "_no_route": {"zuerich": {"list": "abc", "areas": {"2,2": "2026-12-29"}}}}


@pytest.mark.parametrize("content", ['{"zuerich": {"1,1": []}}', '{"zuerich": {"1,1": [5]}}', '{"zuerich": {"1,1": ["x"]}}'])
def test_load_state_badHistory_startsOver(tmp_path, content):
    path = tmp_path / "areas.json"
    path.write_text(content)
    assert patrol.load_state(path) == {}


def test_mark_done_appendsTheDay_newestLast_noDuplicateOfTheSameDay():
    state = {"zuerich": {"1,1": ["2026-12-01"]}}
    results = [{"centre": "1,1", "ok": True, "summary": DONE}]
    patrol.mark_done(state, "zuerich", results, KEYS, date(2026, 12, 28))
    patrol.mark_done(state, "zuerich", results, KEYS, date(2026, 12, 28))
    assert state == {"zuerich": {"1,1": ["2026-12-01", "2026-12-28"]}}


def test_mark_done_keepsOnlyTheLastTenNights():
    state = {"zuerich": {"1,1": [f"2026-12-{d:02d}" for d in range(1, 11)]}}
    patrol.mark_done(state, "zuerich", [{"centre": "1,1", "ok": True, "summary": DONE}], KEYS, date(2026, 12, 28))
    assert state["zuerich"]["1,1"] == [f"2026-12-{d:02d}" for d in range(2, 11)] + ["2026-12-28"]
    assert len(state["zuerich"]["1,1"]) == 10


def test_pick_usesTheNewestDateOfTheHistory():
    done = {"1,1": ["2026-12-01", "2026-12-25"], "2,2": ["2026-12-10"]}
    assert patrol.pick(KEYS[:2], done, 2) == ["2,2", "1,1"]


# --- the anomaly automation after the run (stage A) -------------------------------------------------------------------

class FakeAutomation:
    def __init__(self, lines=None, error=None):
        self.lines, self.error, self.calls = lines or [], error, []

    def run(self, games, state, day, dry_run, command=None):
        self.calls.append((games, dry_run, command))
        if self.error:
            raise self.error
        return self.lines


def test_automation_lines_returnsTheModulesSummaryLines(monkeypatch):
    fake = FakeAutomation(["Zürich: 1 zugeordnet"])
    monkeypatch.setattr(patrol, "automation_module", lambda: fake)
    assert patrol.automation_lines(["zuerich"], {}, date(2026, 12, 29), dry_run=False) == ["Zürich: 1 zugeordnet"]
    assert fake.calls == [(["zuerich"], False, patrol.GH)]


@pytest.mark.parametrize("error", [RuntimeError("GitHub token rejected: HTTP 401"), OSError("service down"), KeyError("x"), ImportError("no module")])
def test_automation_lines_anyFailureBecomesOneLine_neverRaises(monkeypatch, error):
    monkeypatch.setattr(patrol, "automation_module", lambda: FakeAutomation(error=error))
    (line,) = patrol.automation_lines(["zuerich"], {}, date(2026, 12, 29), dry_run=False)
    assert line.startswith("Automatik fehlgeschlagen: ") and "\n" not in line and len(line) < 200


def test_automation_module_importsTheFileNextToTheScript():
    assert patrol.automation_module().LINK_RADIUS == 40


def main_with(tmp_path, monkeypatch, automation, extra=()):
    sent = []
    monkeypatch.setattr(patrol, "load_areas", lambda game, ref: KEYS)
    monkeypatch.setattr(patrol, "fingerprints", lambda game: {"a"})
    monkeypatch.setattr(patrol, "start", lambda extra, ref="main": 7)
    monkeypatch.setattr(patrol, "wait", lambda run_id: [{"name": "patrol (zuerich #1)", "conclusion": "success"}])
    monkeypatch.setattr(patrol, "report", lambda *args: ("Patrouille: nichts Neues", "Zürich: nichts Neues", 2, ["white_check_mark"]))
    monkeypatch.setattr(patrol, "night_sheet", lambda *args: None)
    monkeypatch.setattr(patrol, "automation_module", lambda: automation)
    monkeypatch.setattr(patrol, "push", lambda *args, **kwargs: sent.append(args))
    assert patrol.main(["--state", str(tmp_path / "areas.json"), "-f", "game=zuerich", *extra]) == 0
    return sent


def test_main_appendsTheAutomationLinesToThePush_afterTheStateIsSaved(tmp_path, monkeypatch):
    fake = FakeAutomation(["Zürich: 5 zugeordnet · 4 neu"])
    sent = main_with(tmp_path, monkeypatch, fake)
    assert sent[0][1] == "Zürich: nichts Neues\nZürich: 5 zugeordnet · 4 neu"
    assert fake.calls == [(["zuerich"], False, patrol.GH)] and (tmp_path / "areas.json").exists()


def test_main_automationFailure_neverStopsThePush(tmp_path, monkeypatch):
    sent = main_with(tmp_path, monkeypatch, FakeAutomation(error=RuntimeError("service down")))
    assert len(sent) == 1 and sent[0][1].endswith("Automatik fehlgeschlagen: service down")


def test_main_noPushTrial_runsTheAutomationAsDryRun(tmp_path, monkeypatch):
    fake = FakeAutomation(["Zürich: nichts zugeordnet"])
    main_with(tmp_path, monkeypatch, fake, extra=("--no-push",))
    assert fake.calls[0][1] is True
