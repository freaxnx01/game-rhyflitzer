"""#1853: the pop-in rule of test_no_pop_in_after_a_teleport, without a browser. Rows are [rAF time ms, detail, buildings, gap ms]."""
import pytest

from zuerich_fades import FADE_MS, fade_outcome

DETAIL = 1


def fade_rows(gap_ms, first_at=0.0):
    """A correct wall-clock fade sampled every `gap_ms`: one frame at 0, then gap/FADE_MS per frame up to 1."""
    rows, t, v = [[first_at, 0.0, 0.0, gap_ms]], first_at, 0.0
    while v < 1:
        t += gap_ms
        v = min(1.0, v + gap_ms / FADE_MS)
        rows.append([t, v, 0.0, gap_ms])
    return rows


def test_fade_outcome_smooth_60fps_fade_is_measured():
    kind, seconds = fade_outcome(fade_rows(16.7), DETAIL)
    assert kind == "measured"
    assert seconds == pytest.approx(0.5, abs=0.05)


def test_fade_outcome_6fps_fade_is_measured_not_popped():
    kind, seconds = fade_outcome(fade_rows(167), DETAIL)
    assert kind == "measured"
    assert seconds >= 0.4


def test_fade_outcome_ci_futro_value_after_160ms_is_measured():
    rows = [[0, 0.0, 0, 160], [160, 0.3086, 0, 160], [320, 0.63, 0, 160], [480, 0.95, 0, 160], [640, 1.0, 0, 160]]
    assert fade_outcome(rows, DETAIL)[0] == "measured"


def test_fade_outcome_full_after_one_fast_frame_is_popped():
    rows = [[0, 0.0, 0, 16], [16, 1.0, 0, 16]]
    assert fade_outcome(rows, DETAIL)[0] == "popped"


def test_fade_outcome_clock_started_before_first_draw_is_popped():
    # #1551: the first visible frame was already 44 % faded in, at a normal frame rate
    rows = [[0, 0.0, 0, 16], [16, 0.44, 0, 16], [32, 0.47, 0, 16], [300, 1.0, 0, 16]]
    assert fade_outcome(rows, DETAIL) == ("popped", (0.44, 16))


def test_fade_outcome_whole_fade_inside_a_stall_is_skipped():
    rows = [[0, 0.0, 0, 16], [600, 1.0, 0, 600]]
    assert fade_outcome(rows, DETAIL) == ("skipped", "stall 600 ms")


def test_fade_outcome_never_full_is_skipped():
    rows = [[0, 0.0, 0, 16], [16, 0.03, 0, 16]]
    assert fade_outcome(rows, DETAIL) == ("skipped", "never full")


def test_fade_outcome_never_shown_is_skipped():
    assert fade_outcome([[0, 0.0, 0, 16]], DETAIL) == ("skipped", "never shown")
