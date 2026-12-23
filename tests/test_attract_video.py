"""#2460: the pure parts of scripts/attract_video.py (no browser, no ffmpeg)."""
import argparse
import datetime
import json
import re
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parents[1] / "scripts"))
import attract_video as av  # noqa: E402


def test_parse_args_defaults():
    args = av.parse_args([])
    assert args.fps == 60
    assert args.crf == 18
    assert args.film_size == (1920, 1080)
    assert args.reel_size == (1080, 1920)
    assert args.format == "both"


def test_parse_args_format_rejects_other_values():
    with pytest.raises(SystemExit):
        av.parse_args(["--format", "gif"])


def test_parse_args_only_is_repeatable():
    args = av.parse_args(["--only", "train", "--only", "duck-1952"])
    assert args.only == ["train", "duck-1952"]


def test_inside_repo_out_dir_is_refused():
    assert av.inside_repo(av.ROOT / "out")
    assert not av.inside_repo(Path("/tmp/somewhere-else"))


def test_out_names_film_and_reel():
    day = datetime.date(2026, 12, 22)
    film, reel = av.out_names("train", day, "de")
    assert film == "rhyflitzer-intro-film-de-20261222.mp4"
    assert reel == "rhyflitzer-intro-train-reel-de-20261222.mp4"
    assert av.out_names("train", day, "en")[0] == "rhyflitzer-intro-film-en-20261222.mp4"


def test_parse_args_lang_defaults_to_german():
    assert av.parse_args([]).lang == "de"
    assert av.parse_args(["--lang", "en"]).lang == "en"
    with pytest.raises(SystemExit):
        av.parse_args(["--lang", "fr"])


def test_locale_for_lang():
    assert av.LOCALES == {"de": "de-CH", "en": "en-US"}


def test_lang_init_script_seeds_the_game_language_key():
    script = av.lang_init_script("de")
    assert "gg-lang" in script and '"de"' in script
    assert "localStorage" in script


def test_scene_is_mono_follows_the_1952_layer():
    assert av.scene_is_mono({"id": "duck-1952", "layer": "1952"})
    assert not av.scene_is_mono({"id": "train", "layer": "modern"})
    assert not av.scene_is_mono({"id": "cablecar-future", "layer": "future"})


def test_mono_filter_reproduces_the_css_grey_and_vignette():
    f = av.mono_filter()
    assert "hue=s=0" in f                       # filter: grayscale(1)
    assert "contrast=1.05" in f                 # contrast(1.05)
    assert "multiply" in f and "[1:v]" in f     # #oldphoto vignette mask as second input
    assert "noise=" in f                        # #oldphoto grain
    assert f.endswith("[outv]")


def test_vignette_mask_cmd_is_one_frame_at_the_capture_size():
    cmd = av.vignette_mask_cmd((640, 360), Path("/x/m.png"))
    joined = " ".join(cmd)
    assert "s=640x360" in joined
    assert "-frames:v" in cmd and cmd[-1] == "/x/m.png"
    assert "0.35" in joined and "0.55" in joined   # the CSS gradient's alpha and start


def test_scene_ffmpeg_cmd_plain_vs_mono():
    plain = av.scene_ffmpeg_cmd("o.mp4", 10, 18, "slow", None)
    assert "-filter_complex" not in plain
    mono = av.scene_ffmpeg_cmd("o.mp4", 10, 18, "slow", Path("/x/m.png"))
    assert "-filter_complex" in mono and "/x/m.png" in mono
    assert mono[-1] == "o.mp4"


def test_film_filter_has_fade_in_and_out_per_part():
    f = av.film_filter(2, [5.0, 7.0], 0.6, 0.5)
    assert f.count("fade=t=in") == 2
    assert "fade=t=out:st=4.4" in f   # 5.0 - 0.6
    assert "fade=t=out:st=6.4" in f   # 7.0 - 0.6


def test_film_filter_has_one_black_gap_per_boundary():
    assert av.film_filter(3, [5.0, 6.0, 7.0], 0.6, 0.5).count("color=") == 2
    assert av.film_filter(1, [5.0], 0.6, 0.5).count("color=") == 0


def test_film_filter_gap_runs_at_the_capture_fps():
    # a colour source defaults to 25 fps; concat then drags the whole film to 25 fps (seen on the 10 fps preview)
    f = av.film_filter(2, [5.0, 7.0], 0.6, 0.5, fps=60)
    assert "r=60" in f
    assert f.endswith("[outv]")


def test_film_filter_single_part_has_no_gap():
    f = av.film_filter(1, [5.0], 0.6, 0.5)
    assert "color=" not in f
    assert f.count("fade=t=in") == 1


def test_load_reel_manifest_defaults_and_lists_missing(tmp_path):
    manifest = tmp_path / "attract-reels.json"
    manifest.write_text(json.dumps({"default": {"fov": 80, "shiftX": 0}, "scenes": {"train": {"fov": 70}}}))
    framing, missing = av.load_reel_manifest(manifest, ["train", "duck-1952"])
    assert framing["train"] == {"fov": 70, "shiftX": 0}
    assert framing["duck-1952"] == {"fov": 80, "shiftX": 0}
    assert missing == ["duck-1952"]


def test_select_scenes_keeps_tour_order_and_rejects_unknown():
    scenes = [{"id": "a", "layer": "modern"}, {"id": "b", "layer": "modern"}, {"id": "c", "layer": "1952"}]
    assert av.select_scenes(scenes, None) == scenes
    assert [s["id"] for s in av.select_scenes(scenes, ["c", "a"])] == ["a", "c"]
    with pytest.raises(ValueError, match="zzz"):
        av.select_scenes(scenes, ["a", "zzz"])


def test_fade_and_dip_mirror_attract_js():
    """FADE/DIP are not hand-copied numbers: they are parsed out of ATTRACT_TIMING, so a change there fails this test."""
    text = (av.ROOT / "attract.js").read_text(encoding="utf-8")
    assert av.FADE == float(re.search(r"fadeOut:\s*([\d.]+)", text)[1])
    assert av.DIP == float(re.search(r"minDip:\s*([\d.]+)", text)[1])
