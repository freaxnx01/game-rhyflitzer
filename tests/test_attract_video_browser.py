"""#2460: the two game.js hooks attract_video.py needs -- __mm.attractOrder() (the tour's own playback order) and
__mm.attractCapture() (a menu-free camera for the video capture). Slow (Playwright): run in the foreground, only
this file, on the GPU browser (never SwiftShader -- these fov/viewOffset numbers would be the same either way, but
the house rule is blanket: see CLAUDE.md)."""
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

from test_attract import boot, loaded

ROOT = Path(__file__).parents[1]

# attract.js's ATTRACT_SCENES (A6): every scene is 'modern' except these two -- attractOrder groups modern, then
# future, then 1952, list order kept inside each group, so the future and 1952 scene end up last, in this order.
NON_MODERN_TAIL = ["cablecar-future", "duck-1952"]


def test_attract_order_is_modern_then_future_then_1952(server):
    with sync_playwright() as p:
        b, page, errors, _ = boot(p, server, viewport=(640, 360))
        try:
            loaded(page)
            order = page.evaluate("() => window.__mm.attractOrder()")
            ids = [s["id"] for s in order]
            assert ids[-2:] == NON_MODERN_TAIL, ids
            assert len(ids) == len(set(ids)), "every scene exactly once"
            assert order[-2]["layer"] == "future" and order[-1]["layer"] == "1952"
            assert all(s["layer"] == "modern" for s in order[:-2])
            assert not errors
        finally:
            b.close()


def test_attract_capture_sets_fov_and_clears_the_band(server):
    with sync_playwright() as p:
        b, page, errors, _ = boot(p, server, viewport=(640, 360))
        try:
            loaded(page)
            page.wait_for_function("() => window.__mm.attract().on", timeout=120000)
            page.evaluate("() => window.__mm.stepped(true)")
            page.evaluate("() => window.__mm.attractCapture({ fov: 80 })")
            page.evaluate("() => window.__mm.tick(1 / 60)")
            cam = page.evaluate("() => window.__mm.cam()")
            assert cam["fov"] == 80
            assert cam["viewOffset"] is None
            assert not errors
        finally:
            page.evaluate("() => { window.__mm.attractCapture(null); window.__mm.stepped(false); }")
            b.close()


def test_attract_capture_null_restores_default_fov_and_the_band(server):
    with sync_playwright() as p:
        b, page, errors, _ = boot(p, server, viewport=(640, 360))
        try:
            loaded(page)
            page.wait_for_function("() => window.__mm.attract().on", timeout=120000)
            page.evaluate("() => window.__mm.stepped(true)")
            page.evaluate("() => window.__mm.attractCapture({ fov: 80, shiftX: 0.1 })")
            page.evaluate("() => window.__mm.tick(1 / 60)")
            page.evaluate("() => window.__mm.attractCapture(null)")
            page.evaluate("() => window.__mm.tick(1 / 60)")
            cam = page.evaluate("() => window.__mm.cam()")
            assert cam["fov"] == 62
            assert cam["viewOffset"] is not None, "the menu band view offset is back"
            assert not errors
        finally:
            page.evaluate("() => window.__mm.stepped(false)")
            b.close()


def test_real_time_play_is_untouched_when_capture_is_never_called(server):
    with sync_playwright() as p:
        b, page, errors, _ = boot(p, server, viewport=(640, 360))
        try:
            loaded(page)
            page.wait_for_function("() => window.__mm.attract().on", timeout=120000)
            page.wait_for_timeout(500)   # a few real frames, same as the other attract tests
            cam = page.evaluate("() => window.__mm.cam()")
            assert cam["fov"] == 62
            assert cam["viewOffset"] is not None, "the menu band is unaffected by a capture hook that was never called"
            assert not errors
        finally:
            b.close()
