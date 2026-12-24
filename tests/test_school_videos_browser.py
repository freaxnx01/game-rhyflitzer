"""#2554: the class visit fallback videos in a real browser -- the page grab shows the game *and* the HTML,
every selector of the shot list exists, the map overlay covers the page and fades. Slow (Playwright): runs on
the GPU runners of the PR's Tests workflow; a pipeline agent never launches a browser (AGENT-NOTES.md)."""
import argparse
import base64
import sys
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

from test_world_fingerprint import needs_world

sys.path.insert(0, str(Path(__file__).parents[1] / "scripts"))
import school_videos as sv  # noqa: E402
import hermetic_api  # noqa: E402

VP = {"width": 640, "height": 360}
FPS = 10
ARGS = argparse.Namespace(fps=FPS, crf=18)
# the mean brightness of a PNG's top left 100x100 px, decoded in the page itself (no image library needed)
MEAN = """async (dataUrl) => {
  const img = new Image(); img.src = dataUrl; await img.decode();
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
  const g = c.getContext('2d'); g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, 100, 100).data;
  let sum = 0; for (let i = 0; i < d.length; i += 4) sum += (d[i] + d[i + 1] + d[i + 2]) / 3;
  return sum / (d.length / 4); }"""


def video_by_id(vid):
    return next(v for v in sv.load_videos(sv.SHOT_LIST) if v["id"] == vid)


def open_page(p, server):
    b = p.chromium.launch()
    context = b.new_context(viewport=VP, locale="de-CH")
    hermetic_api.route_gallery(context)
    page = context.new_page()
    errors: list[str] = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    return b, page, errors


def brightness(page, png: bytes) -> float:
    return page.evaluate(MEAN, "data:image/png;base64," + base64.b64encode(png).decode("ascii"))


@needs_world
def test_page_grab_shows_the_game_and_the_html(server):
    """The infotafel video grabs the whole page: the 3D village must be behind the info computer's HTML,
    not a black canvas (the review focus of #2554's plan)."""
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        frames = sv.path_frames(page, server, video_by_id("4-infotafel"), ARGS)
        next(frames)                                        # the path loads and plays; frame 0, no dialog yet
        page.evaluate("() => window.__mm.infoComputerOpen()")
        with_dialog = next(frames)                          # the info computer over the game
        page.evaluate("() => { document.querySelector('#gl').style.visibility = 'hidden'; }")
        without_canvas = next(frames)                       # the same HTML over the empty page background
        page.evaluate("() => { document.querySelector('#gl').style.visibility = ''; }")
        dialog_up = page.is_visible("#sisselnos")
        lit = brightness(page, with_dialog)
        unlit = brightness(page, without_canvas)
        b.close()
    assert errors == []
    assert dialog_up
    assert lit > 10, f"the top left corner is only {lit:.1f} bright: the game did not draw"
    assert abs(lit - unlit) > 2, f"the grab is the same with the canvas hidden ({lit:.1f} vs {unlit:.1f}): only the HTML shows"


@needs_world
def test_every_selector_of_the_shot_list_exists(server):
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        sv.open_game(page, server)
        page.evaluate("() => window.__mm.infoComputerOpen()")
        sels = sorted({e["sel"] for v in sv.load_videos(sv.SHOT_LIST) for e in v.get("events") or [] if "sel" in e})
        counts = page.evaluate("(sels) => sels.map((s) => document.querySelectorAll(s).length)", sels)
        b.close()
    assert errors == []
    assert sels, "the shot list names no selectors at all"
    for sel, count in zip(sels, counts):
        assert count == 1, f"{sel} matches {count} elements of the page, not exactly one"


@needs_world
def test_map_overlay_covers_the_page_and_fades(server):
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        sv.open_game(page, server)
        sv.start_cruise(page)
        page.evaluate("() => window.__mm.stepped(true)")
        sv.show_map_overlay(page, video_by_id("3-karte-welt")["path"].read_text(encoding="utf-8"))
        box = page.evaluate("""() => { const r = document.querySelector('#schoolmap').getBoundingClientRect();
            return [r.left, r.top, r.right, r.bottom]; }""")
        before = page.evaluate("() => getComputedStyle(document.querySelector('#schoolmap')).opacity")
        recorder = sv.Recorder(page, FPS, "canvas", sv.expand_events(video_by_id("3-karte-welt")["events"]))
        for _ in range(round(14 * FPS)):                    # 14 s at FPS: past the 9 s + 4 s fade
            recorder.frame()
        after = page.evaluate("() => getComputedStyle(document.querySelector('#schoolmap')).opacity")
        b.close()
    assert errors == []
    assert box == [0, 0, VP["width"], VP["height"]], "the map does not cover the page"
    assert float(before) == 1.0, before
    assert float(after) == 0.0, after
