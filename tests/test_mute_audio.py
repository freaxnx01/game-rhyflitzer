from pathlib import Path

import mute_audio


def test_with_mute_keepsCallerArgsAndAppendsFlag():
    original = ["--use-angle=swiftshader"]
    assert mute_audio.with_mute(original) == ["--use-angle=swiftshader", "--mute-audio"]
    assert original == ["--use-angle=swiftshader"]


def test_with_mute_noArgsOrAlreadyMuted_hasFlagOnce():
    assert mute_audio.with_mute(None) == ["--mute-audio"]
    assert mute_audio.with_mute(["--mute-audio"]) == ["--mute-audio"]


def test_muted_launch_passesMutedArgsToOriginal():
    seen = {}

    def original(self, *args, **kwargs):
        seen.update(kwargs)
        return "browser"

    assert mute_audio.muted_launch(original)(object(), args=["--a"], headless=True) == "browser"
    assert seen == {"args": ["--a", "--mute-audio"], "headless": True}


def test_windows_gpu_chrome_startsMuted():
    """The Windows runners attach over CDP to the Chromium this script starts, so muted_launch never sees it."""
    script = (Path(__file__).parent.parent / "tools" / "windows-runner" / "gpu-chrome.ps1").read_text(encoding="utf-8")
    arguments = script.split("$arguments = @(", 1)[1].split(")", 1)[0]
    assert f"'{mute_audio.FLAG}'" in arguments
