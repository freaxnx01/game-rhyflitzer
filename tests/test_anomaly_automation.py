"""Anomaly automation, stage A (tools/nightly-patrol/anomaly_automation.py): link repeats, notice fixes, confirm fixes."""
import importlib.util
import json
from datetime import date, datetime, timezone
from pathlib import Path

import pytest

SPEC = importlib.util.spec_from_file_location(
    "anomaly_automation", Path(__file__).resolve().parents[1] / "tools/nightly-patrol/anomaly_automation.py")
auto = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(auto)

PR = "https://github.com/freaxnx01/game-rhyflitzer/pull/7"
ISSUE = "https://github.com/freaxnx01/game-rhyflitzer/issues/5"
AREAS = {"radius_m": 400, "areas": [{"cx": 0, "cz": 0}, {"cx": 600, "cz": 0}]}


def rec(fp, status="open", x=0.0, z=0.0, link="", cause="", fix="", source="patrol", at="2026-12-20T05:00:00+00:00",
        last="2026-12-19T04:00:00+00:00"):
    game, kind, _ = fp.split(":", 2)
    resolution = {"status": status, "cause": cause, "fix": fix, "link": link, "at": at} if (link or cause or fix) else None
    return {"fingerprint": fp, "game": game, "kind": kind, "status": status, "source": source, "pose": {"x": x, "z": z},
            "last_seen": last, "resolution": resolution}


def by_fp(actions):
    return {a["fingerprint"]: a for a in actions}


# --- link repeats -----------------------------------------------------------------------------------------------------

def test_link_repeats_nextToAnInProgressFinding_takesItsLink():
    records = [rec("zuerich:floating:1", "in-progress", link=ISSUE), rec("zuerich:floating:2", x=30)]
    assert auto.link_repeats(records) == [{
        "fingerprint": "zuerich:floating:2", "game": "zuerich", "status": "in-progress", "cause": "same place and kind as zuerich:floating:1",
        "fix": "", "link": ISSUE, "tag": "linked"}]


def test_link_repeats_nextToAFixedFinding_staysOpen_withTheRegressionCause():
    records = [rec("zuerich:floating:1", "fixed", link=ISSUE, fix=PR), rec("zuerich:floating:2", x=39)]
    (action,) = auto.link_repeats(records)
    assert (action["status"], action["tag"]) == ("open", "again")
    assert action["cause"] == f"again near zuerich:floating:1, fixed by {ISSUE}"


@pytest.mark.parametrize("neighbour", [
    rec("zuerich:floating:1", "in-progress", link=ISSUE, x=41),               # too far
    rec("zuerich:roof:1", "in-progress", link=ISSUE),                         # other kind
    rec("hochrhein:floating:1", "in-progress", link=ISSUE),                   # other game
    rec("zuerich:floating:1", "in-progress"),                                 # no link
    rec("zuerich:floating:1", "wontfix", link=ISSUE),                         # not a live state
])
def test_link_repeats_noMatch_noAction(neighbour):
    assert auto.link_repeats([neighbour, rec("zuerich:floating:2")]) == []


def test_link_repeats_manualReportsAreNeverLinked_andAreNeverFollowedEither():
    records = [rec("zuerich:floating:1", "in-progress", link=ISSUE), rec("zuerich:floating:2", source="manual")]
    assert auto.link_repeats(records) == []


def test_link_repeats_onlyOpenRecords_notRegressedOrInProgress():
    records = [rec("zuerich:floating:1", "in-progress", link=ISSUE), rec("zuerich:floating:2", "regressed"),
               rec("zuerich:floating:3", "in-progress", link=ISSUE)]
    assert auto.link_repeats(records) == []


def test_link_repeats_nearestLinkedNeighbourWins():
    records = [rec("zuerich:floating:1", "in-progress", link=ISSUE, x=30), rec("zuerich:floating:9", "in-progress", link=PR, x=10),
               rec("zuerich:floating:2")]
    assert auto.link_repeats(records)[0]["link"] == PR


def test_link_repeats_alreadyAppliedAgainCause_isNotRepeatedEveryNight():
    cause = f"again near zuerich:floating:1, fixed by {ISSUE}"
    records = [rec("zuerich:floating:1", "fixed", link=ISSUE, fix=PR), rec("zuerich:floating:2", cause=cause)]
    assert auto.link_repeats(records) == []


def test_link_repeats_deterministicOrder():
    records = [rec("zuerich:floating:1", "in-progress", link=ISSUE), rec("zuerich:floating:4", x=5), rec("zuerich:floating:3", x=5)]
    assert [a["fingerprint"] for a in auto.link_repeats(records)] == ["zuerich:floating:3", "zuerich:floating:4"]


# --- notice fixes -----------------------------------------------------------------------------------------------------

@pytest.mark.parametrize("state, status", [("merged", "verifying"), ("closed-completed", "verifying"), ("closed-not-planned", "wontfix")])
def test_notice_fixes_mapsTheLinkState(state, status):
    records = [rec("zuerich:floating:1", "in-progress", link=PR, cause="a cause")]
    (action,) = auto.notice_fixes(records, {PR: state})
    assert (action["status"], action["fix"], action["link"], action["cause"]) == (status, PR if status == "verifying" else "", PR, "a cause")
    assert action["tag"] == status


def test_notice_fixes_openLink_unknownLink_andOtherStatuses_doNothing():
    records = [rec("zuerich:a:1", "in-progress", link=PR), rec("zuerich:a:2", "in-progress", link=ISSUE),
               rec("zuerich:a:3", "fixed", link=PR), rec("zuerich:a:4", "in-progress")]
    assert auto.notice_fixes(records, {PR: "open"}) == []
    assert auto.notice_fixes(records, {}) == []


def test_links_of_collectsTheDistinctLinksOfInProgressRecords():
    records = [rec("zuerich:a:1", "in-progress", link=PR), rec("zuerich:a:2", "in-progress", link=PR),
               rec("zuerich:a:3", "fixed", link=ISSUE), rec("zuerich:a:4", "in-progress")]
    assert auto.links_of(records) == [PR]


# --- confirm fixes ----------------------------------------------------------------------------------------------------

def verifying(fp="zuerich:floating:1", at="2026-12-20T05:00:00+00:00", last="2026-12-19T04:00:00+00:00", **kw):
    return rec(fp, "verifying", link=ISSUE, fix=PR, at=at, last=last, **kw)


STATE = {"zuerich": {"0,0": ["2026-12-19", "2026-12-21", "2026-12-22"]}}
LISTS = {"zuerich": AREAS}


def test_confirm_fixes_twoCleanNightsAfterTheVerifyingDate_isFixed():
    (action,) = auto.confirm_fixes([verifying()], LISTS, STATE, date(2026, 12, 23))
    assert (action["status"], action["fix"], action["link"], action["tag"]) == ("fixed", PR, ISSUE, "confirmed")
    assert action["cause"] == "not seen in 2 clean nights after 2026-12-20"


def test_confirm_fixes_theVerifyingDayItselfDoesNotCount():
    assert auto.confirm_fixes([verifying(at="2026-12-21T05:00:00+00:00")], LISTS, STATE, date(2026, 12, 23)) == []


def test_confirm_fixes_oneCleanNight_isNotEnough():
    state = {"zuerich": {"0,0": ["2026-12-21"]}}
    assert auto.confirm_fixes([verifying()], LISTS, state, date(2026, 12, 23)) == []


def test_confirm_fixes_seenAfterTheVerifyingDate_isNotConfirmed():
    assert auto.confirm_fixes([verifying(last="2026-12-21T04:00:00+00:00")], LISTS, STATE, date(2026, 12, 23)) == []


def test_confirm_fixes_areaIsTheNearestCentreWithinTheRadius():
    state = {"zuerich": {"600,0": ["2026-12-21", "2026-12-22"], "0,0": ["2026-12-21"]}}
    assert len(auto.confirm_fixes([verifying(x=590)], LISTS, state, date(2026, 12, 23))) == 1
    assert auto.confirm_fixes([verifying(x=300, z=2000)], LISTS, state, date(2026, 12, 23)) == []   # outside every area


def test_confirm_fixes_noAreaList_oldStateShape_andOtherStatuses_doNothing():
    assert auto.confirm_fixes([verifying()], {}, STATE, date(2026, 12, 23)) == []
    assert auto.confirm_fixes([verifying()], LISTS, {"zuerich": {"0,0": "2026-12-22"}}, date(2026, 12, 23)) == []
    assert auto.confirm_fixes([rec("zuerich:a:1", "in-progress", link=ISSUE)], LISTS, STATE, date(2026, 12, 23)) == []


def test_area_of_nearestCentreWithinTheRadius():
    assert auto.area_of({"x": 10, "z": 5}, AREAS) == "0,0"
    assert auto.area_of({"x": 550, "z": 0}, AREAS) == "600,0"
    assert auto.area_of({"x": 300, "z": 2000}, AREAS) is None


# --- summary ----------------------------------------------------------------------------------------------------------

def test_summary_line_countsPerTag_omitsZeroParts():
    actions = [{"tag": "linked"}] * 5 + [{"tag": "confirmed"}] * 3 + [{"tag": "again"}] * 2
    assert auto.summary_line("Zürich", actions, new=4) == "Zürich: 5 zugeordnet · 3 behoben bestätigt · 2 wieder da · 4 neu"
    assert auto.summary_line("Zürich", [{"tag": "linked"}], new=0) == "Zürich: 1 zugeordnet"


def test_summary_line_countsVerifyingAndWontfix_andSaysSomethingWhenNothingHappened():
    assert auto.summary_line("Hochrhein", [{"tag": "verifying"}, {"tag": "wontfix"}], new=0) == "Hochrhein: 1 in Prüfung · 1 nicht geplant"
    assert auto.summary_line("Zürich", [], new=0) == "Zürich: nichts zugeordnet"


NOW = datetime(2026, 12, 30, 5, 0, tzinfo=timezone.utc)


def seen(fp, first, **kw):
    return {**rec(fp, **kw), "first_seen": first}


def test_unlinked_countsOnlyOpenUnlinkedPatrolFindingsFirstSeenInTheLast24Hours():
    tonight = "2026-12-30T03:10:00+00:00"
    records = [
        seen("zuerich:a:1", tonight),                                              # tonight's patrol -> counts
        seen("zuerich:a:2", tonight),                                              # about to be linked -> not
        seen("zuerich:a:3", "2026-12-29T04:59:00+00:00"),                          # more than 24 h ago -> not
        seen("zuerich:a:4", tonight, source="manual"),                             # manual -> not
        seen("zuerich:a:5", tonight, status="in-progress", link=ISSUE),            # linked -> not
        {**rec("zuerich:a:7"), "first_seen": None},                                # unreadable -> not
        rec("zuerich:a:8"),                                                        # no first_seen -> not
    ]
    assert auto.unlinked(records, [{"fingerprint": "zuerich:a:2", "tag": "linked"}], NOW) == 1


# --- plan, the pure whole ---------------------------------------------------------------------------------------------

def test_plan_runsTheThreeStepsOnOneSnapshot():
    records = [rec("zuerich:a:1", "in-progress", link=PR), rec("zuerich:a:2", x=5), verifying("zuerich:a:9", x=2)]
    records.append(seen("zuerich:a:3", "2026-12-30T03:10:00+00:00", x=900))   # far from everything: a new finding
    actions, new = auto.plan(records, {PR: "merged"}, LISTS, STATE, date(2026, 12, 23), NOW)
    assert {a["fingerprint"]: a["tag"] for a in actions} == {"zuerich:a:1": "verifying", "zuerich:a:2": "linked", "zuerich:a:9": "confirmed"}
    assert new == 1


# --- I/O --------------------------------------------------------------------------------------------------------------

def test_link_state_prAndIssue_mapToTheStates(monkeypatch):
    answers = {"pr": {"state": "MERGED"}, "issue": {"state": "CLOSED", "stateReason": "COMPLETED"}}
    monkeypatch.setattr(auto, "gh", lambda args, command=None: json.dumps(answers[args[0]]))
    assert auto.link_state(PR) == "merged"
    assert auto.link_state(ISSUE) == "closed-completed"
    answers["issue"] = {"state": "CLOSED", "stateReason": "NOT_PLANNED"}
    assert auto.link_state(ISSUE) == "closed-not-planned"
    answers["issue"] = {"state": "OPEN", "stateReason": None}
    assert auto.link_state(ISSUE) == "open"
    answers["pr"] = {"state": "CLOSED"}
    assert auto.link_state(PR) == "open"                      # a PR closed unmerged says nothing about the finding
    assert auto.link_state("https://example.org/x") == "open"  # not a GitHub issue or PR


def test_link_states_oneUnreadableLinkIsSkipped_butABadTokenStops(monkeypatch):
    def fake(args, command=None):
        if args[2].endswith("/7"):
            raise RuntimeError("could not resolve")
        return json.dumps({"state": "CLOSED", "stateReason": "COMPLETED"})
    monkeypatch.setattr(auto, "gh", fake)
    assert auto.link_states([PR, ISSUE]) == {ISSUE: "closed-completed"}
    monkeypatch.setattr(auto, "gh", lambda args, command=None: (_ for _ in ()).throw(RuntimeError("HTTP 401: Bad credentials")))
    with pytest.raises(RuntimeError, match="401"):
        auto.link_states([PR])


def test_gh_command_comesFromPatrolGh_defaultGh(monkeypatch):
    monkeypatch.delenv("PATROL_GH", raising=False)
    assert auto.gh_command() == ["gh"]
    monkeypatch.setenv("PATROL_GH", "direnv exec /x gh")
    assert auto.gh_command() == ["direnv", "exec", "/x", "gh"]


def test_token_envWins_andFileIsRead_neverPrinted(monkeypatch, tmp_path, capsys):
    monkeypatch.setenv("ANOMALY_TOKEN", "from-env")
    assert auto.token() == "from-env"
    monkeypatch.delenv("ANOMALY_TOKEN")
    env = tmp_path / ".env"
    env.write_text("# c\nANOMALY_TOKEN=from-file \n")
    monkeypatch.setattr(auto, "ENV_FILE", env)
    assert auto.token() == "from-file"
    assert capsys.readouterr().out == ""


def test_apply_postsTheResolution_toThePercentEncodedFingerprint(monkeypatch):
    sent = []
    monkeypatch.setattr(auto, "call", lambda path, body=None: sent.append((path, body)) or {})
    auto.apply([{"fingerprint": "zuerich:floating:2", "game": "zuerich", "status": "in-progress", "cause": "c", "fix": "", "link": ISSUE, "tag": "linked"}])
    assert sent == [("/reports/zuerich%3Afloating%3A2/resolution", {"status": "in-progress", "cause": "c", "fix": "", "link": ISSUE})]


def test_run_dryRun_neverPosts_andReturnsTheSummaryLines(monkeypatch):
    posts = []
    monkeypatch.setattr(auto, "fetch_records", lambda game: [rec(f"{game}:floating:1", "in-progress", link=ISSUE), rec(f"{game}:floating:2", x=4)])
    monkeypatch.setattr(auto, "link_states", lambda *a: {})
    monkeypatch.setattr(auto, "load_area_list", lambda *a: AREAS)
    monkeypatch.setattr(auto, "apply", lambda actions: posts.append(actions))
    lines = auto.run(["zuerich"], {}, date(2026, 12, 23), dry_run=True)
    assert lines == ["Zürich: 1 zugeordnet"] and posts == []
    auto.run(["zuerich"], {}, date(2026, 12, 23), dry_run=False)
    assert len(posts) == 1 and posts[0][0]["fingerprint"] == "zuerich:floating:2"
