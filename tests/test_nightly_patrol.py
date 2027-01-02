"""#2645: the nightly patrol's area rotation, state and push text (tools/nightly-patrol/nightly_patrol.py)."""
import importlib.util
import json
import os
import re
import shutil
import subprocess
import sys
from datetime import date
from pathlib import Path
from urllib.error import HTTPError

import pytest

SPEC = importlib.util.spec_from_file_location(
    "nightly_patrol", Path(__file__).resolve().parents[1] / "tools/nightly-patrol/nightly_patrol.py")
patrol = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(patrol)
DONE = {"drive": {"counts": {"water": 2, "road": 1}, "completed": True, "reached_m": 900, "route_m": 900}}
AREA = {"centre": "1,2", "ok": True, "summary": DONE}
KEYS = [f"{n},{n}" for n in range(1, 8)]


@pytest.fixture(autouse=True)
def nothing_real(tmp_path_factory, monkeypatch):
    """No test reads or writes the real state, overview folder or model."""
    home = tmp_path_factory.mktemp("real")
    monkeypatch.setattr(patrol, "STATE", home / "state" / "areas.json")
    monkeypatch.setattr(patrol, "SERVED", home / "served")

    def refuse(*_):
        raise AssertionError("the model was called")

    monkeypatch.setattr(patrol.patrol_explain, "ask_model", refuse)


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
    title, text, priority, _, _ = patrol.report(1, jobs, {"zuerich": {"a"}}, ["zuerich"], {"zuerich": KEYS}, state, date(2026, 12, 28))
    assert state == {"zuerich": {"1,1": ["2026-12-28"], "3,3": ["2026-12-28"]}}
    assert (title, priority) == ("Patrouille: 2 neue Funde", 3)
    assert text == "Zürich: 2 neue Funde (9 insgesamt auf der Strecke) · heute 2 von 3 Gebieten geschafft, bisher 2 von 7" \
                   " · nicht geschafft: 2,2"


def test_report_failedJob_ranksOverNewFindings(monkeypatch):
    monkeypatch.setattr(patrol, "fingerprints", lambda game: {"a", "b"})
    monkeypatch.setattr(patrol, "job_results", lambda run, game, shard: [AREA])
    jobs = [{"name": "patrol (zuerich #1)", "conclusion": "success"}, {"name": "patrol (hochrhein #1)", "conclusion": "failure"}]
    before = {"zuerich": {"a"}, "hochrhein": {"a"}}
    title, _, priority, _, _ = patrol.report(1, jobs, before, ["zuerich", "hochrhein"], {}, {}, date(2026, 12, 28))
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


# --- the push ---------------------------------------------------------------------------------------------------------

class Answer:
    status = 200

    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False


def test_post_text_sendsAttachAndFilename(monkeypatch):
    sent = []
    monkeypatch.setattr(patrol, "ntfy_login", lambda: "Basic x")
    monkeypatch.setattr(patrol.urlrequest, "urlopen", lambda ask, timeout: sent.append(json.loads(ask.data)) or Answer())
    patrol.post_text("T", "text", 3, ["mag"], "https://a/index.html", "https://a/preview.jpg")
    patrol.post_text("T", "text", 3, ["mag"], None)
    assert (sent[0]["click"], sent[0]["attach"], sent[0]["filename"]) == ("https://a/index.html", "https://a/preview.jpg", "preview.jpg")
    assert "attach" not in sent[1] and "filename" not in sent[1] and "click" not in sent[1]


def test_push_rejectedAttachment_stillSendsTheText(monkeypatch):
    sent = []

    def post(title, text, priority, tags, link, attach=None):
        if attach:
            raise OSError("refused")
        sent.append(title)

    monkeypatch.setattr(patrol, "post_text", post)
    monkeypatch.setattr(patrol.time, "sleep", lambda s: None)
    patrol.push("T", "text", 3, ["mag"], None, "https://a/preview.jpg")
    assert sent == ["T"]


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
    title, text, priority, _, _ = patrol.report(1, jobs, {"zuerich": {"a"}}, ["zuerich"], {"zuerich": KEYS}, state, date(2026, 12, 29))
    assert (title, priority) == ("Patrouille: 3 neue Funde", 3)
    assert "2,2" in text and "keine Strecke" in text
    assert state["zuerich"] == {"1,1": ["2026-12-29"], "3,3": ["2026-12-29"]}
    assert patrol.no_route_keys(state, "zuerich", KEYS) == {"2,2"}
    assert patrol.pick(KEYS, state["zuerich"], 9, skip=patrol.no_route_keys(state, "zuerich", KEYS))[0] == "4,4"


def test_report_failedArea_stillNamesTheNewFindings_andSaysWhichAreaAndWhy(monkeypatch):
    jobs = two_zuerich_jobs(monkeypatch, {1: [result("1,1", "ok")], 2: [result("2,2", "failed", {}), result("3,3", "ok")]})
    title, text, priority, _, _ = patrol.report(1, jobs, {"zuerich": {"a"}}, ["zuerich"], {"zuerich": KEYS}, {}, date(2026, 12, 29))
    assert title.startswith("Patrouille: 3 neue Funde") and "Problem" in title and priority == 4
    assert "3 neue" in text and "2,2" in text and "fehlgeschlagen" in text and "Exit 3" in text


def test_report_blackArea_isSaid_andNotMarkedDone(monkeypatch):
    jobs = two_zuerich_jobs(monkeypatch, {1: [result("1,1", "ok")], 2: [result("2,2", "black", BLACK)]})
    state = {}
    title, text, priority, _, _ = patrol.report(1, jobs, {"zuerich": {"a"}}, ["zuerich"], {"zuerich": KEYS}, state, date(2026, 12, 29))
    assert priority == 4 and "Problem" in title
    assert "2,2" in text and "schwarz" in text and "9 von 10" in text
    assert state["zuerich"] == {"1,1": ["2026-12-29"]}


def test_report_failedJobWithoutAnyArea_isStillAProblem(monkeypatch):
    jobs = two_zuerich_jobs(monkeypatch, {1: [result("1,1", "ok")], 2: []})
    title, text, priority, _, _ = patrol.report(1, jobs, {"zuerich": {"a"}}, ["zuerich"], {"zuerich": KEYS}, {}, date(2026, 12, 29))
    assert priority == 4 and "Problem" in title and "Job: failure" in text


def test_report_onlyNoRouteAreasInAFailedJob_isNotAProblem(monkeypatch):
    jobs = two_zuerich_jobs(monkeypatch, {1: [result("1,1", "ok")], 2: [result("2,2", "noroute", {})]})
    assert patrol.report(1, jobs, {"zuerich": {"a"}}, ["zuerich"], {"zuerich": KEYS}, {}, date(2026, 12, 29))[2] == 3


def test_report_nothingNewButAProblem_titleIsJustProblem(monkeypatch):
    jobs = two_zuerich_jobs(monkeypatch, {1: [result("1,1", "ok")], 2: [result("2,2", "failed", {})]})
    assert patrol.report(1, jobs, {"zuerich": {"a", "b", "c", "d"}}, ["zuerich"], {"zuerich": KEYS}, {}, date(2026, 12, 29))[0] == "Patrouille: Problem"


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
    monkeypatch.setattr(patrol, "report", lambda *args: ("Patrouille: nichts Neues", "Zürich: nichts Neues", 2, ["white_check_mark"], {}))
    monkeypatch.setattr(patrol, "overview", lambda *args, **kwargs: {"lines": {}, "url": None, "preview": None, "missing": []})
    monkeypatch.setattr(patrol, "overview_note", lambda *args: None)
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


# --- the overview of the night ----------------------------------------------------------------------------------------

DAY = date(2026, 12, 31)
STARTED = "2026-12-31T04:30:00+00:00"
RUN = "https://github.com/freaxnx01/game-rhyflitzer/actions/runs/7"
BASE = "https://anomaly.home.freaxnx01.ch/overview/2026-12-31"


def png(colour=(90, 120, 200)):
    from io import BytesIO
    from PIL import Image
    buffer = BytesIO()
    Image.new("RGB", (640, 360), colour).save(buffer, "PNG")
    return buffer.getvalue()


def anomaly(number=1, status="open", seen="2026-12-31T04:50:00+00:00", x=10.0, source="patrol"):
    return {"fingerprint": f"zuerich:road:{number}", "game": "zuerich", "kind": "road", "text": f"Strasse {number}", "png": "a.png",
            "status": status, "source": source, "last_seen": seen, "pose": {"x": x, "z": 0.0}}


def answer_all(folder, prompt):
    ids = [json.loads(line)["id"] for line in prompt.splitlines() if line.startswith('{"id"')]
    return json.dumps({identifier: "Ein Loch." for identifier in ids})


class Night:
    """A tmp world for overview(): a 1 km road, fake anomaly service and model."""

    def __init__(self, tmp_path, monkeypatch, records=(), results=None, before=frozenset()):
        pytest.importorskip("PIL")
        self.root, self.history = tmp_path / "overview", tmp_path / "state" / "drives"
        roads = tmp_path / "roads"
        roads.mkdir()
        for game in patrol.GAMES:
            (roads / f"roads-{game}.json").write_text(json.dumps({"game": game, "roads": [[0, 0, 1000, 0]]}))
        monkeypatch.setattr(patrol, "ROADS_DIR", roads)
        self.records = {"zuerich": list(records), "hochrhein": []}
        monkeypatch.setattr(patrol, "reports", lambda game: self.records[game])
        monkeypatch.setattr(patrol, "fetch_png", lambda fp: png())
        monkeypatch.setattr(patrol.patrol_explain, "ask_model", answer_all)
        self.results = {"zuerich": [{"centre": "1,1", "ok": True, "trace": [[[0, 0], [500, 0]]]}]} if results is None else results
        self.before = {"zuerich": set(before), "hochrhein": set()}
        self.state = {"zuerich": {"1,1": ["2026-12-31"]}}

    def run(self, games=("zuerich",), keys=KEYS):
        return patrol.overview(list(games), self.results, self.state, {game: keys for game in games}, self.before, STARTED, DAY,
                               self.root, self.history, run_url=RUN)

    def page(self):
        return (self.root / "2026-12-31" / "index.html").read_text(encoding="utf-8")

    def store(self):
        return json.loads((self.history.parent / "explanations.json").read_text())


def test_overview_success_writesPageDriveAndStore_andNamesTheLinks(tmp_path, monkeypatch):
    night = Night(tmp_path, monkeypatch, [anomaly()])
    made = night.run()
    assert (made["url"], made["preview"], made["missing"]) == (BASE + "/index.html", BASE + "/preview.jpg", [])
    assert made["lines"]["zuerich"].startswith("1 von 1 km (") and made["lines"]["zuerich"].endswith("1 von 7 Gebieten")
    assert "Ein Loch." in night.page() and RUN in night.page()
    assert (night.history / "zuerich" / "2026-12-31.json").exists() and night.store()["zuerich:road:1"]["text"] == "Ein Loch."


def test_overview_noNewFinding_writesThePage_withoutPreview(tmp_path, monkeypatch):
    night = Night(tmp_path, monkeypatch, [anomaly(seen="2026-12-20T04:00:00+00:00")], before={"zuerich:road:1"})
    made = night.run()
    assert made["url"] and made["preview"] is None and "keine neuen Funde" in night.page()


def test_overview_tonight_isNewOrRegressed_seenSinceTheStart_patrolOnly(tmp_path, monkeypatch):
    records = [anomaly(1), anomaly(2, x=100.0), anomaly(3, status="regressed", x=200.0),
               anomaly(4, x=300.0, seen="2026-12-31T04:00:00+00:00"), anomaly(5, x=400.0, source="manual")]
    seen = {}
    night = Night(tmp_path, monkeypatch, records, before={"zuerich:road:2", "zuerich:road:3"})
    monkeypatch.setattr(patrol.patrol_page, "write_night", lambda root, day, nights, store, fetch, run_url=None:
                        seen.update(night=nights[0]) or root.mkdir(parents=True) or False)
    night.run()
    assert seen["night"].tonight == {"zuerich:road:1", "zuerich:road:3"} and seen["night"].regressed == {"zuerich:road:3"}
    assert "zuerich:road:5" not in {r["fingerprint"] for group in seen["night"].groups for r in group}


def test_overview_fixedRecordsReachTheQueue_andTheStoreIsSavedEvenWithNothingToExplain(tmp_path, monkeypatch):
    night = Night(tmp_path, monkeypatch, [anomaly(status="fixed", seen="2026-12-20T04:00:00+00:00")], before={"zuerich:road:1"})
    night.history.parent.mkdir(parents=True)
    (night.history.parent / "explanations.json").write_text(
        json.dumps({"zuerich:road:1": {"text": "alt", "day": "2026-12-01", "regressed": True}}))
    night.run()
    assert night.store() == {"zuerich:road:1": {"text": "alt", "day": "2026-12-01"}}   # a second return is explained again


def test_overview_explainsAtMostThirtyGroups(tmp_path, monkeypatch):
    night = Night(tmp_path, monkeypatch, [anomaly(n, x=100.0 * n) for n in range(35)])
    night.run()
    assert len(night.store()) == 30


def test_overview_gameWithoutArtifact_saysNoTrace_andKeepsItsKilometres(tmp_path, monkeypatch):
    night = Night(tmp_path, monkeypatch, results={"zuerich": []})
    patrol.patrol_coverage.save_drive(night.history, "zuerich", date(2026, 12, 30), [[[0, 0], [1000, 0]]])
    made = night.run()
    assert made["missing"] == ["Zürich: keine Spur"] and made["lines"]["zuerich"].startswith("1 von 1 km (100.0 %)")
    assert "Fehlt: keine Spur" in night.page()


def test_overview_visitedAreaWithoutTrace_isUnknown(tmp_path, monkeypatch):
    night = Night(tmp_path, monkeypatch)
    night.state = {"zuerich": {"1,1": ["2026-12-31"], "5000,5000": ["2026-12-01"]}}
    made = {}
    monkeypatch.setattr(patrol.patrol_page, "write_night", lambda root, day, nights, store, fetch, run_url=None:
                        made.update(night=nights[0]) or root.mkdir(parents=True) or False)
    night.run(keys=["1,1", "5000,5000", "9000,9000"])
    assert made["night"].unknown_areas == [(5000.0, 5000.0)] and made["night"].radius == 400


def test_overview_unreachableScreenshots_areNamedMissing_andNotTriedForever(tmp_path, monkeypatch):
    night = Night(tmp_path, monkeypatch, [anomaly(n, x=100.0 * n) for n in range(8)])
    tried = []

    def down(fp):
        tried.append(fp)
        raise OSError("refused")

    monkeypatch.setattr(patrol, "fetch_png", down)
    made = night.run()
    assert len(tried) == 3 and made["url"] and made["preview"] is None
    assert any("Screenshots nicht abrufbar" in reason for reason in made["missing"]) and "Screenshots nicht abrufbar" in night.page()


def test_overview_aScreenshotThatDoesNotExist_isNotAnOutage(tmp_path, monkeypatch):
    night = Night(tmp_path, monkeypatch, [anomaly()])

    def gone(fp):
        raise HTTPError("u", 404, "gone", None, None)

    monkeypatch.setattr(patrol, "fetch_png", gone)
    assert not any("Screenshots" in reason for reason in night.run()["missing"])


def test_overview_unreadableService_isNamed_andThePageStillWritten(tmp_path, monkeypatch):
    night = Night(tmp_path, monkeypatch)
    monkeypatch.setattr(patrol, "reports", lambda game: (_ for _ in ()).throw(OSError("down")))
    made = night.run()
    assert made["url"] and made["missing"] == ["Zürich: Anomalie-Dienst nicht lesbar"] and "1 von 1 km" not in "".join(made["missing"])


def test_overview_unknownStateBefore_saysNewFindingsUnknown(tmp_path, monkeypatch):
    night = Night(tmp_path, monkeypatch, [anomaly()])
    night.before["zuerich"] = None
    assert night.run()["missing"] == ["Zürich: neue Funde unbekannt"]


def test_overview_failingModelCall_keepsThePage_andSaysSo(tmp_path, monkeypatch):
    night = Night(tmp_path, monkeypatch, [anomaly()])
    monkeypatch.setattr(patrol.patrol_explain, "ask_model", lambda *_: (_ for _ in ()).throw(RuntimeError("limit")))
    made = night.run()
    assert made["url"] and made["missing"] == ["Erklärungen für 1 Fundgruppen"]


def test_overview_pageRaising_givesNoLinks_butKeepsTheLinesAndTheReason(tmp_path, monkeypatch):
    night = Night(tmp_path, monkeypatch, [anomaly()])
    monkeypatch.setattr(patrol.patrol_page, "write_night", lambda *_, **__: (_ for _ in ()).throw(RuntimeError("boom")))
    made = night.run()
    assert (made["url"], made["preview"], made["missing"]) == (None, None, ["boom"]) and made["lines"]["zuerich"]
    assert (night.history / "zuerich" / "2026-12-31.json").exists() and (night.history.parent / "explanations.json").exists()


@pytest.mark.parametrize("name", ["load_store", "queue", "explain", "save_store"])
def test_overview_explanationStepRaising_stillWritesPageAndPreview(tmp_path, monkeypatch, name):
    night = Night(tmp_path, monkeypatch, [anomaly()])
    monkeypatch.setattr(patrol.patrol_explain, name, lambda *_, **__: (_ for _ in ()).throw(OSError("boom")))
    made = night.run()
    assert (made["url"], made["preview"]) == (BASE + "/index.html", BASE + "/preview.jpg")
    assert made["missing"] == ["Erklärungen (boom)"] and "Fehlt: Erklärungen (boom)" in night.page()


def test_overview_unreadableStore_isNeverOverwritten(tmp_path, monkeypatch):
    night = Night(tmp_path, monkeypatch, [anomaly()])
    night.history.parent.mkdir(parents=True)
    path = night.history.parent / "explanations.json"
    path.write_text('{"old": {"text": "alt", "day": "2026-12-01"}}')
    path.chmod(0)
    try:
        made = night.run()
    finally:
        path.chmod(0o644)
    assert made["url"] and made["missing"][0].startswith("Erklärungen (")
    assert night.store() == {"old": {"text": "alt", "day": "2026-12-01"}}


def test_overview_failedGame_takesNoExplanationPlaces(tmp_path, monkeypatch):
    night = Night(tmp_path, monkeypatch, [anomaly()])
    night.records["hochrhein"] = [anomaly(2) | {"game": "hochrhein", "fingerprint": "hochrhein:road:2"}]
    (patrol.ROADS_DIR / "roads-hochrhein.json").unlink()
    night.run(games=("zuerich", "hochrhein"))
    assert list(night.store()) == ["zuerich:road:1"]


def test_overview_brokenRoadFile_skipsThatGameOnly(tmp_path, monkeypatch):
    night = Night(tmp_path, monkeypatch)
    (patrol.ROADS_DIR / "roads-hochrhein.json").unlink()
    made = night.run(games=("zuerich", "hochrhein"))
    assert made["url"] and list(made["lines"]) == ["zuerich"] and any(r.startswith("Hochrhein: ") for r in made["missing"])


def test_overview_filesAreReadableUnderATightUmask(tmp_path, monkeypatch):
    night = Night(tmp_path, monkeypatch, [anomaly()])
    old = os.umask(0o077)
    try:
        night.run()
    finally:
        os.umask(old)
    day = night.root / "2026-12-31"
    for path in (day / "index.html", day / "preview.jpg", night.root / "latest.html", night.root / "nights.js"):
        assert path.stat().st_mode & 0o444 == 0o444, path
    assert day.stat().st_mode & 0o555 == 0o555 and night.root.stat().st_mode & 0o555 == 0o555


# --- job_results ------------------------------------------------------------------------------------------------------

def test_job_results_returnsTheTraceOfEveryFindingsJson(monkeypatch):
    def download(*args):
        area = Path(args[args.index("-D") + 1]) / "area-1"
        for mode, trace in (("photo", [[[0, 0], [1, 1]]]), ("derived", [[[2, 2], [3, 3]]]), ("procedural", "junk")):
            (area / mode).mkdir(parents=True)
            (area / mode / "findings.json").write_text(json.dumps({"trace": trace}))
        (area / "broken").mkdir()
        (area / "broken" / "findings.json").write_text("{")
        (area.parent / "areas.json").write_text(json.dumps([{"centre": "1,1", "dir": "area-1", "exit": 0}]))

    monkeypatch.setattr(patrol, "gh", download)
    (result,) = patrol.job_results(7, "zuerich", 1)
    assert result["trace"] == [[[2, 2], [3, 3]], [[0, 0], [1, 1]]]


# --- the later run for missing explanations ---------------------------------------------------------------------------

def out_of_credits(*_):
    raise RuntimeError("out of usage credits")


def night_without_explanations(tmp_path, monkeypatch, records=None):
    night = Night(tmp_path, monkeypatch, [anomaly()] if records is None else records)
    monkeypatch.setattr(patrol.patrol_explain, "ask_model", out_of_credits)
    night.run()
    monkeypatch.setattr(patrol.patrol_explain, "ask_model", answer_all)
    monkeypatch.setattr(patrol, "STATE", night.history.parent / "areas.json")
    for name in ("push", "start", "automation_lines"):
        monkeypatch.setattr(patrol, name, lambda *a, _name=name, **k: pytest.fail(f"{_name} was called"))
    return night


def test_explainOnly_fillsTheMissingExplanations_andRebuildsTheSamePage(tmp_path, monkeypatch):
    night = night_without_explanations(tmp_path, monkeypatch)
    before = night.page()
    assert "noch nicht erklärt" in before and "Erklärungen für 1 Fundgruppen" in before
    assert patrol.main(["--explain-only"]) == 0
    after = night.page()
    assert "Ein Loch." in after and "noch nicht erklärt" not in after and "Erklärungen für" not in after
    assert RUN in after and '<b class="badge">neu</b>' in after
    assert (night.root / "2026-12-31" / "preview.jpg").is_file()
    assert night.store()["zuerich:road:1"] == {"text": "Ein Loch.", "day": "2026-12-31"}


def test_explainOnly_nothingMissing_asksNeitherServiceNorModel(tmp_path, monkeypatch):
    night = night_without_explanations(tmp_path, monkeypatch)
    assert patrol.main(["--explain-only"]) == 0
    before = night.page()
    monkeypatch.setattr(patrol, "reports", lambda game: pytest.fail("the service was asked"))
    monkeypatch.setattr(patrol.patrol_explain, "ask_model", out_of_credits)
    assert patrol.main(["--explain-only"]) == 0 and night.page() == before


def test_explainOnly_noNightYet_doesNothing(tmp_path, monkeypatch):
    monkeypatch.setattr(patrol, "reports", lambda game: pytest.fail("the service was asked"))
    assert patrol.main(["--explain-only"]) == 0


def test_explainOnly_modelStillFails_leavesThePage_andFails(tmp_path, monkeypatch, capsys):
    night = night_without_explanations(tmp_path, monkeypatch)
    before = night.page()
    monkeypatch.setattr(patrol.patrol_explain, "ask_model", out_of_credits)
    assert patrol.main(["--explain-only"]) == 1 and night.page() == before
    assert "out of usage credits" in capsys.readouterr().out


def test_explainOnly_unreadableService_leavesThePage_andFails(tmp_path, monkeypatch):
    night = night_without_explanations(tmp_path, monkeypatch)
    before = night.page()
    monkeypatch.setattr(patrol, "reports", lambda game: (_ for _ in ()).throw(OSError("down")))
    assert patrol.main(["--explain-only"]) == 1 and night.page() == before


def test_explainOnly_recordsFoundAfterTheNight_areNotAdded(tmp_path, monkeypatch):
    night = night_without_explanations(tmp_path, monkeypatch)
    night.records["zuerich"].append(anomaly(2, x=500.0))
    assert patrol.main(["--explain-only"]) == 0
    assert "Strasse 2" not in night.page() and "zuerich:road:2" not in night.store()


def test_explainUnit_runsTheInstalledScript_afterTheNight_withoutPush():
    folder = Path(__file__).resolve().parents[1] / "tools/nightly-patrol"
    service = (folder / "rhyflitzer-patrol-explain.service").read_text()
    timer = (folder / "rhyflitzer-patrol-explain.timer").read_text()
    assert "ExecStart=/usr/bin/python3 %h/bin/nightly_patrol.py --explain-only\n" in service
    assert "After=rhyflitzer-patrol.service" in service
    assert re.findall(r"^OnCalendar=.* (\d\d:\d\d):00 Europe/Zurich$", timer, re.M) == ["11:00", "15:00"]


# --- main: the push with the overview, and trials ---------------------------------------------------------------------

def main_overview(monkeypatch, made, argv=(), text="Zürich: 1 neuer Fund\nGebiet 2,2: fehlgeschlagen"):
    sent, asked = [], []
    monkeypatch.setattr(patrol, "load_areas", lambda game, ref: KEYS)
    monkeypatch.setattr(patrol, "fingerprints", lambda game: {"a"})
    monkeypatch.setattr(patrol, "start", lambda extra, ref="main": 7)
    monkeypatch.setattr(patrol, "wait", lambda run_id: [])
    monkeypatch.setattr(patrol, "report", lambda *args: ("Patrouille: 1 neuer Fund", text, 3, ["mag"], {"zuerich": []}))
    monkeypatch.setattr(patrol, "automation_lines", lambda *args, **kwargs: ["Zürich: 4 neu"])
    monkeypatch.setattr(patrol, "push", lambda *args: sent.append(args))

    def overview(*args, **kwargs):
        asked.append((args, kwargs))
        if isinstance(made, Exception):
            raise made
        return made

    monkeypatch.setattr(patrol, "overview", overview)
    assert patrol.main(["-f", "game=zuerich", *argv]) == 0
    return sent, asked


GOOD = {"lines": {"zuerich": "5 km"}, "url": BASE + "/index.html", "preview": BASE + "/preview.jpg", "missing": []}


def test_main_realNight_usesTheServedFolder_andPushesLinksAndProgress(monkeypatch):
    sent, asked = main_overview(monkeypatch, GOOD)
    _, text, _, _, link, attach = sent[0]
    assert text == "Zürich: 1 neuer Fund · 5 km\nGebiet 2,2: fehlgeschlagen\nZürich: 4 neu"
    assert (link, attach) == (BASE + "/index.html", BASE + "/preview.jpg")
    args, kwargs = asked[0]
    assert args[-2:] == (patrol.SERVED, patrol.STATE.parent / "drives") and kwargs["run_url"] == RUN
    assert args[5].startswith("20") and args[5].endswith("+00:00")


@pytest.mark.parametrize("made", [{"lines": {}, "url": None, "preview": None, "missing": ["boom"]}, RuntimeError("boom")])
def test_main_failedOverview_endsWithTheReason_linksTheRun_noAttachment(monkeypatch, made):
    sent, _ = main_overview(monkeypatch, made)
    assert sent[0][1].endswith("\nÜbersicht fehlt: boom") and sent[0][4:] == (RUN, None)


def test_main_partlyMissing_keepsTheLinks_andNamesIt(monkeypatch):
    sent, _ = main_overview(monkeypatch, GOOD | {"missing": ["Zürich: keine Spur"]})
    assert sent[0][1].endswith("\nIn der Übersicht fehlt: Zürich: keine Spur") and sent[0][4] == GOOD["url"]


def test_main_ownState_writesBesideIt_andLinksNothingThatIsNotServed(tmp_path, monkeypatch):
    sent, asked = main_overview(monkeypatch, GOOD, argv=("--state", str(tmp_path / "areas.json")))
    assert asked[0][0][-2:] == (tmp_path / "overview", tmp_path / "drives")
    assert sent[0][4:] == (RUN, None)


def test_main_ownState_withTheServedFolderAsked_linksIt(tmp_path, monkeypatch):
    sent, _ = main_overview(monkeypatch, GOOD, argv=("--state", str(tmp_path / "areas.json"), "--overview", str(patrol.SERVED)))
    assert sent[0][4:] == (GOOD["url"], GOOD["preview"])


@pytest.mark.parametrize("argv", [["--no-push"], ["--no-push", "--overview", "SERVED", "--state", "OWN"], ["--state", "BESIDE"]])
def test_main_trialThatWouldWriteRealData_skipsTheOverview(tmp_path, monkeypatch, argv, capsys):
    named = {"SERVED": str(patrol.SERVED), "OWN": str(tmp_path / "areas.json"), "BESIDE": str(patrol.STATE.parent / "trial.json")}
    sent, asked = main_overview(monkeypatch, GOOD, argv=[named.get(word, word) for word in argv])
    assert asked == []
    assert "Probelauf" in (sent[0][1] if sent else capsys.readouterr().out)


# --- the install line of docs/ci/nightly-timer.md ---------------------------------------------------------------------

def test_documentedInstall_givesAWorkingScript(tmp_path):
    repo = Path(__file__).resolve().parents[1]
    command = re.search(r"Install: `(install -m 755 [^`]+ ~/bin/)`", (repo / "docs/ci/nightly-timer.md").read_text()).group(1)
    for name in command.split()[3:-1]:
        shutil.copy(repo / name, tmp_path)
    script = tmp_path / "nightly_patrol.py"
    assert subprocess.run([sys.executable, "-I", str(script), "--help"], cwd=tmp_path, capture_output=True).returncode == 0
    probe = ("import sys; sys.path.insert(0, sys.argv[1]); import nightly_patrol, anomaly_automation\n"
             "for game in nightly_patrol.GAMES: assert (nightly_patrol.ROADS_DIR / f'roads-{game}.json').is_file() and nightly_patrol.ground(game)['water']\n"
             "assert all(m.__file__.startswith(sys.argv[1]) for n, m in sys.modules.items() if n.startswith(('patrol_', 'anomaly_')))")
    done = subprocess.run([sys.executable, "-I", "-c", probe, str(tmp_path)], cwd=tmp_path, capture_output=True, text=True)
    assert done.returncode == 0, done.stderr


def test_serviceTimeout_leavesAnHourAndAHalfAfterTheWaitLimit():
    unit = (Path(__file__).resolve().parents[1] / "tools/nightly-patrol/rhyflitzer-patrol.service").read_text()
    hours = int(re.search(r"^TimeoutStartSec=(\d+)h$", unit, re.M).group(1))
    assert hours * 3600 - patrol.LIMIT_S >= 1.5 * 3600
