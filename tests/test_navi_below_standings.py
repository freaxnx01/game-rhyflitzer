"""#1351: an open Navi panel sits below the race standings panel instead of under it.

One page is enough: the board is faked through window.__mm.netBoardPreview, #navi is shown by hand.
The frame loop hides #navi again whenever no route is running (index.html:9445), so the panel is unhidden and
measured inside one synchronous evaluate -- no frame can run in between.
Slow (Playwright): run in the foreground."""
from playwright.sync_api import sync_playwright

from test_multiplayer_lobby import open_page

EDGES = """() => {
  const navi = document.getElementById('navi');
  navi.hidden = false;
  const edges = { naviTop: navi.getBoundingClientRect().top, trBottom: document.getElementById('tr').getBoundingClientRect().bottom };
  navi.hidden = true;
  return edges;
}"""


def test_navi_clears_the_four_player_standings_panel(server):
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page, errors = open_page(browser, server)
        page.wait_for_function("() => !document.getElementById('startbtn').disabled", timeout=240000)
        page.click("#startbtn")   # a time trial: the start overlay hides #tr, and cruise has no clock plate at all
        page.wait_for_function("() => document.getElementById('overlay').hidden", timeout=240000)
        assert page.evaluate(EDGES)["naviTop"] == 260          # no race: unchanged

        page.evaluate("() => window.__mm.netBoardPreview(4)")
        four = page.evaluate(EDGES)
        assert four["trBottom"] > 260, "four rows should reach past the Navi's usual top edge"
        assert four["naviTop"] >= four["trBottom"], "navi overlaps the standings panel"

        page.evaluate("() => window.__mm.netBoardPreview(2)")
        assert page.evaluate(EDGES)["naviTop"] == 260          # two rows end at ~226 px: the Navi stays where it was

        page.evaluate("() => window.__mm.netBoardPreview(0)")
        assert page.evaluate("() => document.body.style.getPropertyValue('--trbottom')") == ""
        assert page.evaluate(EDGES)["naviTop"] == 260
        assert errors == []
        browser.close()
