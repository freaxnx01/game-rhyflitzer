"""#1763: the pure parts of tests/poc_shared_page.py (the browser side is in tests/test_poc_webgpu_zuerich.py)."""
import poc_shared_page as shared

BASE = {
    "backend": "webgl", "pose": {"x": 1.0, "z": 2.0, "th": 0.5}, "tiles": ["1_1", "2_1"], "audio": "off",
    "maxBuildMs": 12.3, "maxStepMs": 4.5, "jumpOpen": False,
}


def test_fingerprint_diff_same_fingerprints_is_empty():
    assert shared.fingerprint_diff(BASE, {**BASE, "tiles": ["1_1", "2_1"]}) == []


def test_fingerprint_diff_names_the_changed_fields_with_both_values():
    moved = {**BASE, "pose": {"x": 9.0, "z": 2.0, "th": 0.5}, "audio": "running"}
    assert shared.fingerprint_diff(BASE, moved) == ["audio: 'off' -> 'running'", "pose.x: 1.0 -> 9.0"]


def test_fingerprint_diff_a_missing_or_extra_tile_is_a_difference():
    assert shared.fingerprint_diff(BASE, {**BASE, "tiles": ["1_1"]}) == ["tiles: ['1_1', '2_1'] -> ['1_1']"]


def test_expected_after_reset_holds_the_max_counters_at_zero_and_nothing_else():
    expected = shared.expected_after_reset(BASE)
    assert expected["maxBuildMs"] == 0 and expected["maxStepMs"] == 0
    assert {k: v for k, v in expected.items() if k not in shared.ZEROED_BY_RESET} == {k: v for k, v in BASE.items() if k not in shared.ZEROED_BY_RESET}


def test_a_page_reset_to_zero_counters_matches_its_fresh_load():
    after_reset = {**BASE, "maxBuildMs": 0, "maxStepMs": 0}
    assert shared.fingerprint_diff(shared.expected_after_reset(BASE), after_reset) == []


def test_a_counter_a_reset_did_not_zero_is_a_difference():
    assert shared.fingerprint_diff(shared.expected_after_reset(BASE), BASE) == ["maxBuildMs: 0 -> 12.3", "maxStepMs: 0 -> 4.5"]
