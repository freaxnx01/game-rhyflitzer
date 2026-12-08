"""WebGPU Zürich PoC on the GPU browser (#1551): the fps baseline the tiled version is held to.

GPU browser only (PW_CDP_ENDPOINT); skipped otherwise. Run in the foreground.
"""
import os
import statistics

import pytest
from playwright.sync_api import sync_playwright

READY = "() => window.__poc?.ready === true"
READY_TIMEOUT = 180000
SETTLE_MS = 5000
# Median fps at spot 1 (Limmatquai), chase camera, 1920x1080, ?webgl=1, measured before tiling (#1551).
# ?webgl=1 because the GPU browser has no navigator.gpu on the LAN origin; the WebGL2 path is what it can measure.
# Measured 2026-12-08 at f49fca98 (main incl. #1574) on the GPU browser 192.168.1.120:9223: runs of 18, 14 and 8 fps,
# median 14. The browser is noisy (three more runs: 20.5, 13, 18.5).
FPS_BASELINE_LIMMATQUAI = 14.0

pytestmark = pytest.mark.skipif(not os.environ.get("PW_CDP_ENDPOINT"), reason="needs the GPU browser (set PW_CDP_ENDPOINT)")

COUNT_FRAMES = """(seconds) => new Promise(resolve => {
  const counts = []; let frames = 0, start = performance.now(), last = start;
  const tick = (now) => {
    frames++;
    if (now - last >= 1000) { counts.push(frames); frames = 0; last = now; }
    if (counts.length >= seconds) resolve(counts); else requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
})"""


def measure_fps(page, seconds=10):
    """Median of the per-second frame counts, counted by requestAnimationFrame inside the page."""
    counts = page.evaluate(COUNT_FRAMES, seconds)
    return statistics.median(counts)


def open_gpu_page(browser, query=""):
    """A 1920x1080 page on the PoC, ready and settled for 5 s."""
    page = browser.new_context(viewport={"width": 1920, "height": 1080}).new_page()
    page.goto(f"{open_gpu_page.base}/poc/webgpu-zuerich/?webgl=1{('&' + query) if query else ''}")
    page.wait_for_function(READY, timeout=READY_TIMEOUT)
    page.wait_for_timeout(SETTLE_MS)
    return page


@pytest.fixture
def gpu_browser(server):
    open_gpu_page.base = server
    with sync_playwright() as p:
        browser = p.chromium.launch()
        yield browser
        browser.close()


def test_fps_limmatquai_holds(gpu_browser):
    page = open_gpu_page(gpu_browser)
    page.keyboard.press("Digit1")
    page.wait_for_timeout(2000)
    fps = measure_fps(page, 10)
    print(f"\nFPS_MEDIAN {fps}")
    assert fps >= 0.9 * FPS_BASELINE_LIMMATQUAI, f"{fps} fps < 90% of baseline {FPS_BASELINE_LIMMATQUAI}"
