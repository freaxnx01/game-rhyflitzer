"""#2645: the nightly patrol's job summary (scripts/patrol_ci_summary.py), pure parts."""
import importlib.util
from pathlib import Path

spec = importlib.util.spec_from_file_location("patrol_ci_summary", Path(__file__).parents[1] / "scripts" / "patrol_ci_summary.py")
patrol_ci_summary = importlib.util.module_from_spec(spec)
spec.loader.exec_module(patrol_ci_summary)

SUMMARY = {"derived": {"counts": {"floating": 2, "road": 1}, "reached_m": 900, "route_m": 1000, "completed": False, "seconds": 500},
           "photo": {"counts": {"floating": 1}, "reached_m": 1000, "route_m": 1000, "completed": True, "seconds": 400}}


def test_kind_counts_sumsEveryModeAndLoop():
    assert patrol_ci_summary.kind_counts(SUMMARY) == {"floating": 3, "road": 1}


def test_render_newFingerprints_areMeasuredAgainstTheStateBefore():
    text = patrol_ci_summary.render("zuerich", SUMMARY, ["a"], ["a", "b"])
    assert "floating 3, road 1" in text and "**1**" in text and "`b`" in text


def test_render_unreachableService_saysUnknownNotZero():
    text = patrol_ci_summary.render("zuerich", SUMMARY, None, ["a"])
    assert "unknown" in text and "New fingerprints" not in text


def test_listed_fingerprints_deadService_answersNone():
    assert patrol_ci_summary.listed_fingerprints("http://127.0.0.1:1", "zuerich", None, timeout=2) is None


def test_render_sharedGame_doesNotClaimTheNewCountAsItsOwn():
    text = patrol_ci_summary.render("zuerich", SUMMARY, ["a"], ["a", "b"], shared=True)
    assert "parallel" in text and "nightly push" in text and "**1**" not in text


def test_render_sharedGame_unreadableServiceStillWarns():
    assert "could not be read" in patrol_ci_summary.render("zuerich", SUMMARY, None, ["a"], shared=True)


def test_render_titleNamesTheShard():
    assert patrol_ci_summary.render("zuerich", SUMMARY, [], [], shard="2").startswith("### Patrol zuerich #2")


def test_collect_summaries_oneSummaryAsBefore(tmp_path):
    (tmp_path / "summary.json").write_text('{"derived": {"counts": {}}}')
    assert list(patrol_ci_summary.collect_summaries(tmp_path)) == ["derived"]


def test_collect_summaries_oneSummaryPerAreaIsFlattened(tmp_path):
    for number in (2, 1):
        (tmp_path / f"area-{number}").mkdir()
        (tmp_path / f"area-{number}" / "summary.json").write_text('{"photo": {"counts": {}}}')
    (tmp_path / "area-3").mkdir()   # an area that died before its summary
    assert list(patrol_ci_summary.collect_summaries(tmp_path)) == ["area-1/photo", "area-2/photo"]


def test_collect_summaries_nothing_isNone(tmp_path):
    assert patrol_ci_summary.collect_summaries(tmp_path) is None


def test_render_blackPictures_areFlaggedPerMode():
    summary = {"photo": {**SUMMARY["photo"], "shots": 10, "black_shots": 9}, "derived": {**SUMMARY["derived"], "shots": 10, "black_shots": 0}}
    text = patrol_ci_summary.render("zuerich", summary, [], [])
    assert "9 of 10 pictures BLACK" in text and text.count("BLACK") == 1
