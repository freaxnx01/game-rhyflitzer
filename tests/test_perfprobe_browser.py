"""#2381: perfprobe's WebGL-off init script in a real browser (over CDP there is no --disable-webgl)."""
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).parents[1] / "scripts"))
import perfprobe  # noqa: E402

CONTEXTS = """() => Object.fromEntries(['webgl', 'webgl2', 'experimental-webgl', '2d'].map(type =>
  [type, !!document.createElement('canvas').getContext(type)]))"""


def test_webgl_off_script_blocks_webgl_and_keeps_2d():
    with sync_playwright() as p:
        browser = p.chromium.launch()   # tests/conftest.py's hook connects this to the GPU browser
        try:
            context = browser.new_context()
            context.add_init_script(perfprobe.WEBGL_OFF)
            page = context.new_page()
            page.goto("data:text/html,<p>probe</p>")
            assert page.evaluate(CONTEXTS) == {"webgl": False, "webgl2": False, "experimental-webgl": False, "2d": True}
            assert page.evaluate("() => new OffscreenCanvas(1, 1).getContext('webgl2')") is None
        finally:
            browser.close()
