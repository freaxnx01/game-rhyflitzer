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
