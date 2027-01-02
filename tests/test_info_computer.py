"""#2129: SisselnOS on the grey box at the Sisseln info boards -- the test hook opens the desktop, the "Infotafel"
app takes 3 x 16 characters, Senden masks a blocklisted word as *** and puts the text first in both boards' rotation,
Tafel zuruecksetzen restores the municipal pages, Esc closes. Needs the Hochrhein world and the GPU browser
(PW_CDP_ENDPOINT; this runner cannot reach it -- tests/gpu_browser.py then fails fast instead of using SwiftShader).
Slow (Playwright): run in the foreground."""
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

WORLD = Path(__file__).parents[1] / "data" / "world_hochrhein.json"
MMH_ROUTE = "**/data/terrain_hochrhein.mmh"
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
READY = "() => window.__mm && window.__mm.sim && window.__mm.infoBoards && window.__mm.infoComputer && document.querySelector('#worldstatus')?.textContent"
needs_world = pytest.mark.skipif(not WORLD.exists(), reason="run pipeline/osm.py build first")


def open_game(p, server):
    b = p.chromium.launch(args=ARGS)
    page = b.new_context(viewport={"width": 1280, "height": 720}, locale="en-US").new_page()
    page.errors = []
    page.on("pageerror", lambda e: page.errors.append(str(e)))
    page.route(MMH_ROUTE, lambda r: r.fulfill(status=404, body=""))
    page.goto(f"{server}/index.html")
    page.wait_for_function(READY, timeout=240000)
    page.click("#startbtn", timeout=180000)
    return b, page


@needs_world
def test_info_computer_send_and_reset(server):
    with sync_playwright() as p:
        b, page = open_game(p, server)
        page.wait_for_function("() => (window.__mm.infoBoards(0)?.boards?.length ?? 0) === 2", timeout=60000)
        before = page.evaluate("() => window.__mm.infoBoards(0).pages")
        page.evaluate("() => window.__mm.infoComputerOpen()")
        page.wait_for_function("() => !document.querySelector('#sisselnos').hidden", timeout=60000)
        assert page.evaluate("() => window.__mm.infoComputer().open") is True
        page.click("#icicon")   # the one desktop icon
        page.wait_for_function("() => !document.querySelector('#icpane').hidden", timeout=60000)
        page.fill("#icline0", "Klasse 4 war hier")
        page.fill("#icline1", "Arschloch")   # blocklisted: *** , while line 1 stays readable
        page.click("#ic-send")
        pc = page.evaluate("() => window.__mm.infoComputer()")
        after = page.evaluate("() => window.__mm.infoBoards(0).pages")
        assert pc["text"][0] == "Klasse 4 war hier", pc
        assert pc["text"][1] == "***", pc
        assert after == before + 1, (before, after)   # the custom page rides first in the rotation
        page.click("#ic-reset")
        reset = page.evaluate("() => window.__mm.infoComputer()")
        assert reset["text"] is None and page.evaluate("() => window.__mm.infoBoards(0).pages") == before, reset
        page.keyboard.press("Escape")
        page.wait_for_function("() => document.querySelector('#sisselnos').hidden", timeout=60000)
        assert page.evaluate("() => window.__mm.infoComputer().open") is False
        assert page.errors == []
        b.close()


# #2753: the heart picked from the emoji row, two painted editor cells and the Laufschrift switch all reach the
# boards: the line carries the emoji, the art page rides behind the text page, the text scrolls one pass.
@needs_world
def test_info_computer_emoji_art_scroll(server):
    with sync_playwright() as p:
        b, page = open_game(p, server)
        page.wait_for_function("() => (window.__mm.infoBoards(0)?.boards?.length ?? 0) === 2", timeout=60000)
        before = page.evaluate("() => window.__mm.infoBoards(0).pages")
        page.evaluate("() => window.__mm.infoComputerOpen()")
        page.wait_for_function("() => !document.querySelector('#sisselnos').hidden", timeout=60000)
        page.click("#icicon")
        page.wait_for_function("() => !document.querySelector('#icpane').hidden", timeout=60000)
        page.fill("#icline0", "Klasse 4 war hier")
        page.click("#icemojis button:first-child")   # the heart, inserted at the line's cursor
        assert page.input_value("#icline0") == "Klasse 4 war hier\u2764\ufe0f", page.input_value("#icline0")
        box = page.locator("#icart").bounding_box()
        assert box is not None and box["width"] > 0
        cell = (box["width"] / 24 + box["height"] / 16) / 2   # the 24x16 grid's square cells
        page.mouse.click(box["x"] + cell / 2, box["y"] + cell / 2)               # two painted cells...
        page.mouse.click(box["x"] + cell * 1.5, box["y"] + cell / 2)             # ...next to each other
        page.check("#icscroll")
        page.click("#ic-send")
        pc = page.evaluate("() => window.__mm.infoComputer()")
        boards = page.evaluate("() => window.__mm.infoBoards(0)")
        assert pc["text"][0] == "Klasse 4 war hier\u2764\ufe0f", pc   # the emoji survived the send whole
        assert pc["art"] is not None and "".join(pc["art"]).count("#") == 2, pc["art"]
        assert pc["scroll"] is True, pc
        assert boards["art"] is not None and boards["scroll"] is True, boards
        assert boards["pages"] == before + 2, (before, boards["pages"])   # text page plus art page
        assert page.errors == []
        page.click("#ic-reset")
        reset = page.evaluate("() => window.__mm.infoComputer()")
        assert reset["text"] is None and reset["art"] is None and reset["scroll"] is False, reset
        assert page.evaluate("() => window.__mm.infoBoards(0).pages") == before
        assert page.errors == []
        b.close()


# #2753 review: only the custom page runs Laufschrift -- stepping the rotation past the scrolling page onto the
# next one, the measured scrollW (which sizes the scrolling pass via pageDurations) must survive that page's draw.
@needs_world
def test_info_computer_scroll_width_survives_the_rotation(server):
    with sync_playwright() as p:
        b, page = open_game(p, server)
        page.wait_for_function("() => (window.__mm.infoBoards(0)?.boards?.length ?? 0) === 2", timeout=60000)
        page.evaluate("() => window.__mm.infoComputerOpen()")
        page.wait_for_function("() => !document.querySelector('#sisselnos').hidden", timeout=60000)
        page.click("#icicon")
        page.wait_for_function("() => !document.querySelector('#icpane').hidden", timeout=60000)
        page.fill("#icline0", "Klasse 4 war hier")
        page.check("#icscroll")
        page.click("#ic-send")
        sent = page.evaluate("() => window.__mm.infoBoards(0)")
        assert sent["scroll"] is True and sent["scrollW"] > 0, sent   # the scrolling page's first draw measured the pass
        page.wait_for_function("() => window.__mm.infoBoards(0.25).page > 0", timeout=120000)   # step past the pass
        rotated = page.evaluate("() => window.__mm.infoBoards(0)")
        assert rotated["page"] == 1, rotated   # the welcome page follows the scrolling page
        assert rotated["scrollW"] == sent["scrollW"], rotated   # and did not measure its own text over the pass
        assert page.errors == []
        b.close()


# #2753 review: Senden publishes a copy of the editor's art -- painting more cells in the still-open editor does
# not reach the boards until Senden is clicked again, the way the lines always needed their own Senden.
@needs_world
def test_info_computer_art_edits_wait_for_send(server):
    with sync_playwright() as p:
        b, page = open_game(p, server)
        page.wait_for_function("() => (window.__mm.infoBoards(0)?.boards?.length ?? 0) === 2", timeout=60000)
        before = page.evaluate("() => window.__mm.infoBoards(0).pages")
        page.evaluate("() => window.__mm.infoComputerOpen()")
        page.wait_for_function("() => !document.querySelector('#sisselnos').hidden", timeout=60000)
        page.click("#icicon")
        page.wait_for_function("() => !document.querySelector('#icpane').hidden", timeout=60000)
        art = page.locator("#icart")
        box = art.bounding_box()
        assert box is not None and box["width"] > 0
        cell = (box["width"] / 24 + box["height"] / 16) / 2   # the 24x16 grid's square cells

        def lit():
            return "".join(page.evaluate("() => window.__mm.infoBoards(0).art") or []).count("#")

        # clicks relative to the editor: clicking Senden scrolls the pane, so a page-coordinate box goes stale
        art.click(position={"x": cell / 2, "y": cell / 2})   # one lit cell, Senden puts it on the boards
        page.click("#ic-send")
        assert page.evaluate("() => window.__mm.infoBoards(0).pages") == before + 1   # the art page rides first
        assert lit() == 1
        art.click(position={"x": cell * 1.5, "y": cell / 2})   # a second cell, the editor still open
        assert lit() == 1, "the published board repainted without Senden"   # the art stays as sent
        page.click("#ic-send")
        assert lit() == 2   # only Senden puts the editor's art on the boards
        assert page.errors == []
        b.close()


# SisselnOS sits in the top right corner with no dimming backdrop, so the board behind it stays in view while the
# text, the art and the Laufschrift are sent (the centred window used to cover the board).
@needs_world
def test_info_computer_window_sits_top_right_and_leaves_the_board_in_view(server):
    with sync_playwright() as p:
        b, page = open_game(p, server)
        page.wait_for_function("() => (window.__mm.infoBoards(0)?.boards?.length ?? 0) === 2", timeout=60000)
        page.evaluate("() => window.__mm.infoComputerOpen()")
        page.wait_for_function("() => !document.querySelector('#sisselnos').hidden", timeout=60000)
        view = page.viewport_size
        box = page.locator("#sisselnos .pc").bounding_box()
        assert box is not None, box
        assert view["width"] - (box["x"] + box["width"]) <= 40, (box, view)   # flush with the right edge
        assert box["y"] <= 40, (box, view)                                    # at the top
        assert box["x"] >= view["width"] / 2 - 40, (box, view)                # the left half stays free
        backdrop = page.evaluate("() => getComputedStyle(document.querySelector('#sisselnos')).backgroundColor")
        assert backdrop in ("rgba(0, 0, 0, 0)", "transparent"), backdrop      # the game is not dimmed
        assert page.errors == []
        b.close()


# Maintainer playtest 2026-12-28: "Laufschrift … Senden. Passiert nichts." -- an open dialog freezes the game loop, and
# the board's page clock froze with it: the scroll stayed on its first step, the text still off the right edge, so the
# board looked blank behind the window. The boards keep running while SisselnOS is open; only real frames step them
# here (infoBoards(0) adds no time).
@needs_world
def test_info_computer_board_keeps_scrolling_while_the_window_is_open(server):
    with sync_playwright() as p:
        b, page = open_game(p, server)
        page.wait_for_function("() => (window.__mm.infoBoards(0)?.boards?.length ?? 0) === 2", timeout=60000)
        page.evaluate("() => window.__mm.infoComputerOpen()")
        page.wait_for_function("() => !document.querySelector('#sisselnos').hidden", timeout=60000)
        page.click("#icicon")
        page.fill("#icline0", "hallo klasse 4")
        page.check("#icscroll")
        page.click("#ic-send")
        sent = page.evaluate("() => window.__mm.infoBoards(0).redraws")
        page.wait_for_function(
            "() => { const s = window.__mm.infoBoards(0); return s.page === 0 && s.redraws > %d + 2 && !s.key.endsWith(':0'); }" % sent,
            timeout=60000)
        assert not page.locator("#sisselnos").is_hidden()   # still open: the board moved under the window
        assert page.errors == []
        b.close()


# Maintainer wish 2026-12-29: the heart stands in the ASCII field as real text (it was only a placeholder, so
# Übernehmen took an empty picture), the button points left at the pixel editor, and a fifth LED choice paints every
# letter its own colour; Tafel zurücksetzen puts the heart back.
HEART = " ##   ##\n#### ####\n#########\n #######\n  #####\n   ###\n    #"


@needs_world
def test_info_computer_ascii_heart_and_random_colours(server):
    with sync_playwright() as p:
        b, page = open_game(p, server)
        page.wait_for_function("() => (window.__mm.infoBoards(0)?.boards?.length ?? 0) === 2", timeout=60000)
        page.evaluate("() => window.__mm.infoComputerOpen()")
        page.wait_for_function("() => !document.querySelector('#sisselnos').hidden", timeout=60000)
        page.click("#icicon")
        assert page.input_value("#icascii") == HEART
        assert page.text_content("#icascii-apply").startswith("←"), page.text_content("#icascii-apply")
        page.click("#icascii-apply")
        page.fill("#icline0", "hallo")
        page.locator("#iccolors input[value='random']").check()
        page.click("#ic-send")
        pc = page.evaluate("() => window.__mm.infoComputer()")
        assert "".join(pc["art"]).count("#") == sum(ch != " " and ch != "\n" for ch in HEART), pc["art"]
        assert pc["color"] == "random", pc
        assert page.errors == []
        page.fill("#icascii", "#")
        page.click("#ic-reset")
        assert page.input_value("#icascii") == HEART
        assert page.errors == []
        b.close()
