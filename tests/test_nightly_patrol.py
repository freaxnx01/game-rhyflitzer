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
    assert not patrol.area_ok(0, {"drive": {"counts": {}, "completed": False, "reached_m": 300, "route_m": 900}})
    assert patrol.area_ok(0, {"drive": {"counts": {}, "completed": False, "reached_m": 760, "route_m": 900}})


def test_mark_done_onlyOkAreasOfTheList():
    state = {"zuerich": {"1,1": "2026-12-01"}}
    results = [{"centre": "1,1", "ok": True, "summary": DONE}, {"centre": "2,2", "ok": False, "summary": DONE},
               {"centre": "77,77", "ok": True, "summary": DONE}, {"centre": None, "ok": True, "summary": DONE}]
    patrol.mark_done(state, "zuerich", results, KEYS, date(2026, 12, 28))
    assert state == {"zuerich": {"1,1": "2026-12-28"}}


# --- the push ---------------------------------------------------------------------------------------------------------

def test_game_line_counts_new_findings_and_coverage():
    line = patrol.game_line("zuerich", "success", [AREA], {"a"}, {"a", "b"}, (27, 190))
    assert line == ("Zürich: 1 neue (3 Funde auf der Strecke) · 27 von 190 Gebieten geprüft", True)


def test_game_line_withoutAreaList_hasNoCoverage():
    assert patrol.game_line("zuerich", "success", [AREA], {"a"}, {"a", "b"}, None)[0] == "Zürich: 1 neue (3 Funde auf der Strecke)"


def test_game_line_areasAreAddedUp_modesOfOneAreaAreNot():
    modes = {"derived": DONE["drive"], "photo": {"counts": {"water": 4}, "completed": True}}
    results = [{"centre": "1,1", "ok": True, "summary": modes}, {"centre": "2,2", "ok": True, "summary": DONE}]
    assert "(7 Funde" in patrol.game_line("zuerich", "success", results, set(), set(), None)[0]


def test_game_line_unreadable_service_is_not_zero_new():
    line, fine = patrol.game_line("hochrhein", "success", [AREA], None, {"a"}, (1, 4))
    assert "unbekannt" in line and not fine


def test_game_line_incompleteAreaIsSaid():
    cut = {"summary": {"drive": {"counts": {}, "completed": False}}, "ok": False, "centre": "1,1"}
    assert "Strecke nicht ganz abgefahren" in patrol.game_line("zuerich", "success", [cut], set(), set(), None)[0]


def test_game_line_skipped_or_missing_job_is_a_failure():
    assert patrol.game_line("zuerich", "skipped", [], set(), set(), None) == ("Zürich: fehlgeschlagen (skipped)", False)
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
    assert text == "Zürich: 2 neue (9 Funde auf der Strecke) · 2 von 7 Gebieten geprüft"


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
    assert fields == {"zuerich_centres": "1,1;2,2", "hochrhein_centres": "3,3", "modes": patrol.mode_of(date(2026, 12, 28))}


def test_dispatch_fields_gameWithoutAreaList_isLeftToTheWorkflowsDefault():
    assert patrol.dispatch_fields({"zuerich": None, "hochrhein": ["3,3"]}, date(2026, 12, 28)) == {
        "hochrhein_centres": "3,3", "modes": patrol.mode_of(date(2026, 12, 28))}


def test_keys_of_readsTheAreaFile_andRefusesGarbage():
    assert patrol.keys_of({"areas": [{"cx": 1, "cz": -2, "metres": 9}, {"cx": 3.5, "cz": 4}]}) == ["1,-2", "3.5,4"]
    for bad in ({}, {"areas": []}, {"areas": [{"cx": "x", "cz": 1}]}, {"areas": [{"cx": 1}]}):
        with pytest.raises(ValueError):
            patrol.keys_of(bad)
