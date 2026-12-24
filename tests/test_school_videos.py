"""#2554: the pure parts of scripts/school_videos.py (no browser, no GPU). ffmpeg is only needed by the encode test."""
import argparse
import shutil
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parents[1] / "scripts"))
import school_videos as sv  # noqa: E402


def test_expand_events_types_one_character_at_a_time():
    actions = sv.expand_events([{"t": 7, "do": "type", "sel": "#a", "text": "abcd", "secs": 4}])
    assert [round(t, 2) for t, _, _ in actions] == [7, 8, 9, 10]
    assert [arg for _, _, arg in actions] == [["#a", "a"], ["#a", "ab"], ["#a", "abc"], ["#a", "abcd"]]


def test_expand_events_rejects_an_unknown_action():
    with pytest.raises(ValueError, match="dance"):
        sv.expand_events([{"t": 1, "do": "dance"}])


def test_due_runs_every_action_exactly_once():
    actions = [(0.0, "a", None), (0.05, "b", None), (0.1, "c", None)]
    seen = [js for i in range(10) for _, js, _ in sv.due(actions, i / 30, (i + 1) / 30)]
    assert seen == ["a", "b", "c"]


GOOD = {"streams": [{"codec_type": "video", "codec_name": "h264", "pix_fmt": "yuv420p", "width": 1920, "height": 1080}],
        "format": {"duration": "31.5"}}


def test_probe_errors_accepts_a_good_file():
    assert sv.probe_errors(GOOD) == []


@pytest.mark.parametrize("duration", ["19.9", "60.1"])
def test_probe_errors_names_a_wrong_length(duration):
    assert "20-60 s" in sv.probe_errors({**GOOD, "format": {"duration": duration}})[0]


def test_probe_errors_names_a_wrong_codec():
    bad = {**GOOD, "streams": [{**GOOD["streams"][0], "codec_name": "hevc"}]}
    assert "H.264" in " ".join(sv.probe_errors(bad))


def test_probe_errors_names_a_wrong_size():
    bad = {**GOOD, "streams": [{**GOOD["streams"][0], "width": 1280, "height": 720}]}
    errors = " ".join(sv.probe_errors(bad))
    assert "1280x720" in errors and "1920x1080" in errors


@pytest.mark.skipif(shutil.which("ffmpeg") is None, reason="ffmpeg is not on the PATH here")
def test_encode_leaves_no_file_when_a_frame_fails(tmp_path):
    def frames():
        raise RuntimeError("page died")
        yield b""

    with pytest.raises(RuntimeError, match="page died"):
        sv.encode(frames(), tmp_path / "x.mp4", 30, 18)
    assert list(tmp_path.iterdir()) == []


def test_main_refuses_an_out_dir_inside_the_repo(capsys):
    assert sv.main(["--out-dir", str(sv.ROOT / "videos")]) == 2
    assert "outside the repo" in capsys.readouterr().err


def test_main_rejects_an_unknown_only(tmp_path, capsys):
    assert sv.main(["--out-dir", str(tmp_path), "--only", "nope"]) == 2
    assert "nope" in capsys.readouterr().err


def test_load_videos_resolves_paths_against_the_manifest():
    videos = sv.load_videos(sv.SHOT_LIST)
    assert [v["id"] for v in videos] == ["1-dorf", "2-dreiecke", "3-karte-welt", "4-infotafel", "5-fahren", "6-menue"]
    assert all(v["path"].is_absolute() and v["path"].exists() for v in videos if v.get("path"))


# ---------- render_one: a FAIL never carries the final name (#2554) ----------

class FakeRenderPage:
    """Just the page render_one touches: it records the pageerror handler, so a test fires one mid-capture."""

    def __init__(self):
        self.handlers = {}

    def on(self, event, handler):
        self.handlers[event] = handler


class FakeRenderContext:
    """Answers hermetic_api.route_gallery's context.route and render_one's new_page/close."""

    def route(self, pattern, handler):
        pass

    def new_page(self):
        return FakeRenderPage()

    def close(self):
        pass


class FakeRenderBrowser:
    """new_context takes whatever context_options hands it."""

    def new_context(self, **options):
        return FakeRenderContext()


def test_render_one_quarantines_a_page_error_capture(tmp_path, monkeypatch):
    """A page error recorded during an otherwise finished capture must not leave the video under its final
    name (#2623): like a failed check, it is kept as <id>.fehler.mp4, the marker a maintainer skims for."""
    video = {"id": "0-test", "source": "path"}

    def fake_frames_of(page, base_url, video, args):
        page.handlers["pageerror"]("Uncaught (in promise) TypeError: the audio context blew up")
        return iter([b"frame"])

    def fake_encode(frames, out, fps, crf):
        list(frames)
        Path(out).write_bytes(b"the finished video")   # a quiet encode leaves the file under its final name

    monkeypatch.setattr(sv, "frames_of", fake_frames_of)
    monkeypatch.setattr(sv, "encode", fake_encode)
    with pytest.raises(RuntimeError, match="page error"):
        sv.render_one(FakeRenderBrowser(), "http://gpu:9223", video, argparse.Namespace(fps=30, crf=18), tmp_path)
    assert (tmp_path / "0-test.fehler.mp4").exists()
    assert not (tmp_path / "0-test.mp4").exists()


# ---------- the tablet drive and the steer along the route (#2554) ----------

ROUTE = [[0, 0], [100, 0]]


def test_steer_is_straight_on_the_line_and_gives_gas_when_slow():
    assert sv.steer({"x": 10, "z": 0, "th": 0, "speed": 3}, ROUTE, 1) == (1, 0, True)


def test_steer_turns_right_for_a_target_on_the_right():   # z grows to the south, th grows clockwise
    assert sv.steer({"x": 50, "z": -30, "th": 0, "speed": 3}, ROUTE, 1)[1] > 0


def test_steer_takes_the_short_way_round():
    assert abs(sv.steer({"x": 200, "z": 1, "th": 3.1, "speed": 3}, ROUTE, 1)[1]) < 0.2


def test_steer_releases_the_gas_above_the_target_speed():
    assert sv.steer({"x": 10, "z": 0, "th": 0, "speed": 9}, ROUTE, 1)[2] is False


def test_steer_moves_on_within_reach_and_ends_after_the_last_point():
    assert sv.steer({"x": 93, "z": 0, "th": 0, "speed": 8}, ROUTE, 1)[0] == 2


class FakePage:
    """Answers the calls touch_frames makes: the pose never changes, so the car never arrives."""

    def click(self, sel, timeout=None):
        pass

    def wait_for_function(self, js, arg=None, timeout=None):
        pass

    def add_style_tag(self, content=None):
        pass

    def evaluate(self, js, arg=None):
        if "matchMedia" in js:
            return True
        if "foot()" in js:
            return {"x": 0, "z": 0, "th": 0}
        return None


class FakeRecorder:
    def __init__(self):
        self.frames = 0

    def frame(self):
        self.frames += 1
        return b"png"


def test_touch_frames_fail_when_the_car_never_arrives():
    recorder = FakeRecorder()
    with pytest.raises(RuntimeError, match="did not reach the school"):
        list(sv.touch_frames(recorder, FakePage(), ROUTE, 10))
    assert recorder.frames == 58 * 10   # MAX_DRIVE_S of video time, then the error -- not a moment more
