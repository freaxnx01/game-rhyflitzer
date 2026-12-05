"""#1351/#1392: the pause button and an open Navi panel sit below the race standings panel instead of under it.

One page is enough: the board is faked through window.__mm.netBoardPreview, #navi is shown by hand.
The frame loop hides #navi again whenever no route is running (index.html:9445), so the panel is unhidden and
measured inside one synchronous evaluate -- no frame can run in between.
Slow (Playwright): run in the foreground."""
from playwright.sync_api import sync_playwright

from test_multiplayer_lobby import open_page

EDGES = """() => {
  const navi = document.getElementById('navi');
  navi.hidden = false;
  const r = (id) => document.getElementById(id).getBoundingClientRect();
  const edges = { naviTop: r('navi').top, trBottom: r('tr').bottom, pauseTop: r('pausebtn').top, pauseBottom: r('pausebtn').bottom,
    trVar: parseFloat(document.body.style.getPropertyValue('--trbottom')) || 0 };
  navi.hidden = true;
  return edges;
}"""

PHONE = dict(viewport={"width": 390, "height": 844}, has_touch=True)
# a phone held sideways: #pausebtn moves left of the clock plate (index.html, (pointer:coarse) and (max-height:500px)),
# and 50vh is low enough that the standings plate, not that floor, is what sets the Navi's top edge
SIDEWAYS = {"width": 740, "height": 420}


def test_navi_clears_the_four_player_standings_panel(server):
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page, errors = open_page(browser, server)
        page.wait_for_function("() => !document.getElementById('startbtn').disabled", timeout=240000)
        page.click("#startbtn")   # a time trial: the start overlay hides #tr, and cruise has no clock plate at all
        page.wait_for_function("() => document.getElementById('overlay').hidden", timeout=240000)
        none = page.evaluate(EDGES)
        assert none["naviTop"] == 260 and none["pauseTop"] == 208   # no race: unchanged

        page.evaluate("() => window.__mm.netBoardPreview(4)")
        four = page.evaluate(EDGES)
        assert four["trBottom"] > 260, "four rows should reach past the Navi's usual top edge"
        assert four["pauseTop"] >= four["trBottom"], "pause button under the standings panel"
        assert four["naviTop"] >= four["trBottom"], "navi overlaps the standings panel"
        assert four["naviTop"] >= four["pauseBottom"], "navi under the pause button"

        page.evaluate("() => window.__mm.netBoardPreview(2)")
        two = page.evaluate(EDGES)   # #1392: two rows already end past the button's own 208 px, so both move
        assert two["pauseTop"] >= two["trBottom"], "pause button under the panel with two rows"
        assert two["naviTop"] >= two["pauseBottom"]

        page.evaluate("() => window.__mm.netBoardPreview(0)")
        assert page.evaluate("() => document.body.style.getPropertyValue('--trbottom')") == ""
        back = page.evaluate(EDGES)
        assert back["naviTop"] == 260 and back["pauseTop"] == 208
        assert errors == []
        browser.close()


def test_touch_navi_follows_the_plate_without_room_for_the_button(server):
    """#1392: the 56 px the Navi leaves for the pause button is desktop-only (--pausegap). On a coarse pointer the
    button hangs in the thumb column under the small map (#1181), so it needs no room there and the Navi follows the
    plate directly. has_touch without is_mobile, like tests/test_pause.py: index.html has no <meta name="viewport">,
    so mobile emulation would lay the page out at 980 CSS px and no phone media query would fire at all."""
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page, errors = open_page(browser, server, **PHONE)
        page.wait_for_function("() => !document.getElementById('startbtn').disabled", timeout=240000)
        page.click("#startbtn")
        page.wait_for_function("() => document.getElementById('overlay').hidden", timeout=240000)
        assert page.evaluate("() => matchMedia('(pointer:coarse)').matches"), "the context must lay out as a touch device"

        page.evaluate("() => window.__mm.netBoardPreview(4)")
        upright = page.evaluate(EDGES)
        assert upright["pauseTop"] >= upright["trBottom"], "the button follows the taller plate down (--trdrop)"
        assert upright["naviTop"] == 430, "a tall phone keeps the Navi at its own 50vh + 8 floor, below plate and button"

        page.set_viewport_size(SIDEWAYS)
        page.evaluate("() => window.__mm.netBoardPreview(4)")   # --trbottom/--trdrop are written while the board renders
        sideways = page.evaluate(EDGES)
        assert sideways["trVar"] > 218, "four rows should reach past the Navi's 50vh + 8 floor in this viewport"
        assert sideways["naviTop"] == sideways["trVar"], "the Navi sits right under the plate, no gap for the button"
        assert sideways["pauseTop"] == 16, "the button stays left of the clock, out of the plate's way"
        assert errors == []
        browser.close()
