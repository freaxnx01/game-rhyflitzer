"""#238: the boot warms the GPU up behind the loading screen, so the first frame of the real loop has nothing left to compile --
the start menu takes clicks right away instead of freezing. Slow (Playwright): run in the foreground."""
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

from conftest import start_ready

ROOT = Path(__file__).parents[1]
WORLD = ROOT / "data" / "world_hochrhein.json"
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
needs_world = pytest.mark.skipif(not WORLD.exists(), reason="run pipeline/osm.py build first")


@needs_world
def test_boot_FirstLoopFrame_CompilesNoNewProgram(server):
    with sync_playwright() as p:
        br = p.chromium.launch(args=ARGS)
        page = br.new_page(viewport={"width": 480, "height": 270})
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(f"{server}/index.html")
        page.wait_for_function(start_ready(), timeout=240000)
        page.wait_for_function("() => window.__mm.boot().programsFirst !== null", timeout=180000)
        boot = page.evaluate("() => window.__mm.boot()")
        br.close()
    assert errors == []
    assert boot["programsWarm"] is not None and boot["programsWarm"] > 0, boot
    assert boot["programsFirst"] == boot["programsWarm"], f"the first frame compiled new programs: {boot}"
    assert boot["precompileMs"] is not None and boot["warmMs"] is not None and boot["firstFrameMs"] is not None, boot
    assert "gpu" in boot["stages"] and "paint" in boot["stages"], boot
