"""The anomaly-service skill's helper (.claude/skills/anomaly-service/scripts/anomaly.py): its pure parts."""
import importlib.util
from contextlib import contextmanager
from pathlib import Path
from unittest.mock import MagicMock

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


def key_of(fingerprint):
    import hashlib
    return hashlib.sha256(fingerprint.encode()).hexdigest()[:16]


def test_matches_referenceIsTheStartOfTheFingerprintHash():
    fp = "hochrhein:floating:7"
    everything = [fp, "zuerich:roof:2", "hochrhein:fall:3"]
    key = key_of(fp)
    for reference in (key[:8], key[:8].upper(), "#" + key[:8], "f-" + key[:8], "#f-" + key, key[:4]):
        assert anomaly.matches(reference, everything) == [fp]


def test_matches_sameKeyAsThePatrolPage():
    import sys
    sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools/nightly-patrol"))
    import patrol_page
    fp = "zuerich:floating:1"
    night = patrol_page.GameNight("zuerich", "Zürich", [], {}, [[{"fingerprint": fp}]], {fp}, set(), 0, 0, [], 0.0, [])
    found = patrol_page.finding(night.groups[0], night, {}, lambda _fp: b"")
    assert found.key == key_of(fp)
    assert anomaly.matches(found.key, [fp]) == [fp]


def test_matches_noHit_and_severalHits():
    fps = [f"zuerich:a:{i}" for i in range(300)]
    assert anomaly.matches("ffffffffffffffff", fps) == []
    prefix = key_of(fps[0])[:3]
    assert anomaly.matches(prefix + "0", fps) == [f for f in fps if key_of(f).startswith(prefix + "0")]
    first = {}
    for i in range(2000):
        pair = (first.setdefault(key_of(f"x:y:{i}")[:4], f"x:y:{i}"), f"x:y:{i}")
        if pair[0] != pair[1]:
            break
    assert pair[0] != pair[1]
    assert anomaly.matches(key_of(pair[0])[:4], pair) == list(pair)


def test_matches_malformedReferenceRaises():
    import pytest
    for bad in ("abc", "xyz123", "", "a" * 17, "12 34"):
        with pytest.raises(ValueError):
            anomaly.matches(bad, ["zuerich:a:1"])


def test_resolveFingerprint_fingerprintPassesThrough_referenceIsLookedUp():
    import pytest
    fps = ["zuerich:a:1", "zuerich:a:2"]
    assert anomaly.resolve_fingerprint("zuerich:a:1", lambda: pytest.fail("no list request")) == "zuerich:a:1"
    assert anomaly.resolve_fingerprint(key_of(fps[1])[:8], lambda: fps) == fps[1]


def test_resolveFingerprint_noHitSeveralHitsMalformed_exitWithOne(capsys):
    import pytest
    fps = [f"zuerich:a:{i}" for i in range(300)]
    for bad in ("nothing", "ffffffffffffffff", "0"):
        with pytest.raises(SystemExit) as exit_info:
            anomaly.resolve_fingerprint(bad, lambda: fps[:2])
        assert exit_info.value.code == 1
    # several hits: two fingerprints sharing the first 4 digits
    import itertools
    seen = {}
    for i in itertools.count():
        f = f"x:y:{i}"
        k = key_of(f)[:4]
        if k in seen:
            pair = [seen[k], f]
            break
        seen[k] = f
    with pytest.raises(SystemExit) as exit_info:
        anomaly.resolve_fingerprint(k, lambda: pair)
    assert exit_info.value.code == 1
    printed = capsys.readouterr().err
    assert all(f in printed for f in pair)



def test_take_picture_usesTheLeasedBrowser_andHoldsTheLeaseUntilThePictureIsTaken(monkeypatch):
    """#2458: a second client on a shared GPU browser gets its Chrome OOM-killed, so the lease must cover the whole shot."""
    events = []

    @contextmanager
    def leased(env):
        events.append("lease")
        yield "http://free:9223"
        events.append("release")

    chromium = MagicMock()
    page = chromium.connect_over_cdp.return_value.new_context.return_value.new_page.return_value
    page.screenshot.side_effect = lambda path: events.append("shot")
    monkeypatch.setattr(anomaly.gpu_browser_helper(), "leased_endpoint", leased)
    anomaly.take_picture(chromium, "https://example.test/", Path("after.png"), 1)
    chromium.connect_over_cdp.assert_called_once_with("http://free:9223")
    assert events == ["lease", "shot", "release"]


def test_script_namesNoGpuBrowserAddress():
    """The endpoints come from direnv, never from the repo."""
    assert "192.168." not in Path(anomaly.__file__).read_text(encoding="utf-8")
