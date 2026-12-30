"""The anomaly-service skill's helper (.claude/skills/anomaly-service/scripts/anomaly.py): its pure parts."""
import importlib.util
from pathlib import Path

SPEC = importlib.util.spec_from_file_location(
    "anomaly", Path(__file__).resolve().parents[1] / ".claude/skills/anomaly-service/scripts/anomaly.py")
anomaly = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(anomaly)

AREAS = {"radius_m": 400, "areas": [{"cx": 0, "cz": 0}, {"cx": 600, "cz": 0}]}


def record(fp="zuerich:floating:1", status="open", x=10.0, z=5.0, last="2026-12-27T04:00:00+00:00", source="patrol"):
    game = fp.split(":")[0]
    return {"fingerprint": fp, "game": game, "status": status, "source": source, "pose": {"x": x, "z": z},
            "last_seen": last, "repro": "http://127.0.0.1:63182/index.html?at=10,5,0.5&debug=1"}


def test_area_of_nearestCentreWithinTheRadius():
    assert anomaly.area_of({"x": 10, "z": 5}, AREAS) == "0,0"
    assert anomaly.area_of({"x": 550, "z": 0}, AREAS) == "600,0"
    assert anomaly.area_of({"x": 300, "z": 2000}, AREAS) is None


def test_stats_countsStatusPerGame():
    records = [record(), record("zuerich:roof:2", "fixed"), record("hochrhein:fall:3")]
    assert anomaly.stats(records) == {"hochrhein": {"open": 1}, "zuerich": {"fixed": 1, "open": 1}}


def test_stale_onlyOpenPatrolFindings_whoseAreaWasPatrolledAfterTheLastSighting():
    state = {"zuerich": {"0,0": "2026-12-29", "600,0": "2026-12-26"}}
    records = [
        record("zuerich:a:1"),                                   # area 0,0 patrolled after -> candidate
        record("zuerich:a:2", x=590),                            # area 600,0 patrolled before -> not
        record("zuerich:a:3", status="fixed"),                   # already closed -> not
        record("zuerich:a:4", source="manual"),                  # an X-key report is never "not seen again"
        record("zuerich:a:5", last="2026-12-29T04:30:00+00:00"),  # seen in the same night -> not
        record("zuerich:a:6", status="regressed"),               # regressed counts as open -> candidate
    ]
    found = anomaly.stale(records, {"zuerich": AREAS}, state)
    assert [(item["fingerprint"], item["area"], item["patrolled"]) for item in found] == [
        ("zuerich:a:1", "0,0", "2026-12-29"), ("zuerich:a:6", "0,0", "2026-12-29")]


def test_public_repro_movesThePatrolsLocalLinkToTheLiveSite():
    assert anomaly.public_repro(record()) == "https://freax.games/game-rhyflitzer/index.html?at=10,5,0.5&debug=1"
    zuerich = {**record("zuerich:x:1"), "repro": "http://127.0.0.1:5000/poc/webgpu-zuerich/?at=1,2,3&time=golden"}
    assert anomaly.public_repro(zuerich) == "https://freax.games/game-rhyflitzer/poc/webgpu-zuerich/?at=1,2,3&time=golden"
    assert anomaly.public_repro({**record(), "repro": None}) is None


def test_stale_acceptsTheHistoryShape_newestDateCounts():
    state = {"zuerich": {"0,0": ["2026-12-20", "2026-12-29"], "600,0": ["2026-12-20", "2026-12-26"]}}
    found = anomaly.stale([record("zuerich:a:1"), record("zuerich:a:2", x=590)], {"zuerich": AREAS}, state)
    assert [(item["fingerprint"], item["patrolled"]) for item in found] == [("zuerich:a:1", "2026-12-29")]


def test_list_line_findingWithoutText_isAnEmptyLastColumn():
    item = {**record(last="2026-12-30T04:51:30+00:00"), "seen": 2}
    assert anomaly.list_line({**item, "text": None}) == "zuerich:floating:1\topen\tseen 2\tlast 2026-12-30T04:51\t"
    assert anomaly.list_line({**item, "text": "x" * 90}).endswith("\t" + "x" * 80)
