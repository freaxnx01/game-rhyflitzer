"""#536: the pure parts of scripts/scene_videos.py (no browser, no ffmpeg)."""
import argparse
import datetime
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parents[1] / "scripts"))
import scene_videos as sv  # noqa: E402


def test_load_manifest_lists_four_scenes_with_absolute_paths():
    scenes = sv.load_manifest(sv.ROOT / "marketing/youtube/scenes.json")
    assert {s["id"] for s in scenes} == {"holzbruecke", "dampflok", "hideout", "plattform"}
    assert all(s["path"].is_absolute() and s["path"].exists() for s in scenes)


def test_select_scenes_keeps_manifest_order_and_rejects_unknown():
    scenes = [{"id": "a"}, {"id": "b"}, {"id": "c"}]
    assert [s["id"] for s in sv.select_scenes(scenes, None)] == ["a", "b", "c"]
    assert [s["id"] for s in sv.select_scenes(scenes, ["c", "a"])] == ["a", "c"]
    with pytest.raises(ValueError, match="zzz"):
        sv.select_scenes(scenes, ["a", "zzz"])


def test_inside_repo_resolves_relative_and_dotdot(tmp_path):
    assert sv.inside_repo(sv.ROOT / "out")
    assert sv.inside_repo(sv.ROOT / "scripts" / ".." / "out")
    assert not sv.inside_repo(tmp_path)


def test_out_name_is_stamped_by_day():
    assert sv.out_name("hideout", datetime.date(2026, 12, 7)) == "rhyflitzer-hideout-20261207.mp4"


def test_render_args_pass_through_options(tmp_path):
    args = argparse.Namespace(fps=30, crf=20, size=(1280, 720), no_terrain=True)
    argv = sv.render_args({"id": "x", "path": tmp_path / "x.json"}, tmp_path / "x.mp4", args)
    assert argv[argv.index("--path") + 1] == str(tmp_path / "x.json")
    assert argv[argv.index("--out") + 1] == str(tmp_path / "x.mp4")
    assert argv[argv.index("--fps") + 1] == "30" and argv[argv.index("--crf") + 1] == "20"
    assert argv[argv.index("--size") + 1] == "1280x720" and "--no-terrain" in argv


def test_render_args_leaves_no_terrain_out_when_unset(tmp_path):
    args = argparse.Namespace(fps=60, crf=18, size=(1920, 1080), no_terrain=False)
    assert "--no-terrain" not in sv.render_args({"id": "x", "path": tmp_path / "x.json"}, tmp_path / "x.mp4", args)


def test_render_all_stops_at_first_failure(tmp_path):
    calls = []

    def fake(argv):
        calls.append(argv)
        return 1 if len(calls) == 2 else 0

    args = argparse.Namespace(fps=60, crf=18, size=(1920, 1080), no_terrain=False)
    scenes = [{"id": i, "path": tmp_path / f"{i}.json"} for i in "abc"]
    assert sv.render_all(scenes, tmp_path, args, render=fake) == 1
    assert len(calls) == 2


def test_render_all_renders_every_scene_when_all_succeed(tmp_path):
    calls = []
    args = argparse.Namespace(fps=60, crf=18, size=(1920, 1080), no_terrain=False)
    scenes = [{"id": i, "path": tmp_path / f"{i}.json"} for i in "abc"]
    assert sv.render_all(scenes, tmp_path, args, render=lambda argv: calls.append(argv) or 0) == 0
    assert len(calls) == 3


def test_main_refuses_out_dir_inside_repo(capsys):
    assert sv.main(["--out-dir", str(sv.ROOT / "videos")]) == 2
    assert "outside the repo" in capsys.readouterr().err


def test_main_rejects_unknown_only(tmp_path, capsys):
    assert sv.main(["--out-dir", str(tmp_path), "--only", "nope"]) == 2
    assert "nope" in capsys.readouterr().err
