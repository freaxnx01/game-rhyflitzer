"""#2645: the nightly patrol's push text (tools/nightly-patrol/nightly_patrol.py)."""
import importlib.util
from pathlib import Path

SPEC = importlib.util.spec_from_file_location(
    "nightly_patrol", Path(__file__).resolve().parents[1] / "tools/nightly-patrol/nightly_patrol.py")
patrol = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(patrol)
DONE = {"drive": {"counts": {"water": 2, "road": 1}, "completed": True}}


def test_game_line_counts_new_and_all_findings():
    assert patrol.game_line("zuerich", "success", DONE, {"a"}, {"a", "b"}) == ("Zürich: 1 neue (3 Funde auf der Strecke)", True)


def test_game_line_modes_on_one_route_are_not_added_up():
    modes = {"derived": DONE["drive"], "photo": {"counts": {"water": 4}, "completed": True}}
    assert "(4 Funde" in patrol.game_line("zuerich", "success", modes, set(), set())[0]


def test_game_line_unreadable_service_is_not_zero_new():
    line, fine = patrol.game_line("hochrhein", "success", DONE, None, {"a"})
    assert "unbekannt" in line and not fine


def test_game_line_skipped_or_missing_job_is_a_failure():
    assert patrol.game_line("zuerich", "skipped", {}, set(), set()) == ("Zürich: fehlgeschlagen (skipped)", False)
    assert not patrol.game_line("zuerich", None, {}, set(), set())[1]
    assert not patrol.game_line("zuerich", "success", {}, set(), set())[1]


def test_report_ranks_failure_over_new_findings(monkeypatch):
    monkeypatch.setattr(patrol, "fingerprints", lambda game: {"a", "b"})
    monkeypatch.setattr(patrol, "summary_of", lambda run, game: DONE)
    jobs = [{"name": "patrol (zuerich)", "conclusion": "success"}, {"name": "patrol (hochrhein)", "conclusion": "failure"}]
    title, _, priority, _ = patrol.report(1, jobs, {"zuerich": {"a"}, "hochrhein": {"a"}}, ["zuerich", "hochrhein"])
    assert (title, priority) == ("Patrouille: Problem", 4)
    jobs[1]["conclusion"] = "success"
    assert patrol.report(1, jobs, {"zuerich": {"a"}, "hochrhein": {"a"}}, ["zuerich", "hochrhein"])[0] == "Patrouille: 2 neue Funde"
    assert patrol.report(1, jobs, {"zuerich": {"a", "b"}, "hochrhein": {"a", "b"}}, ["zuerich", "hochrhein"])[2] == 2
