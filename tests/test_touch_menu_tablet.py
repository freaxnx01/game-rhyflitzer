"""#2389: the ☰ touch menu (#tMenuList) on a tablet -- it must scroll, fit the viewport and wrap long labels.

The rows are <button>, so `#touch button{touch-action:none}` (meant for gas / joystick / the round buttons) inherited
into them blocked the swipe-to-scroll; `100vh` for max-height is taller than the visible area on a tablet whose
browser hides the address bar; and bold 16 px text in a 300 px list touched the frame. The fix: `touch-action:pan-y`
on the rows, `overscroll-behavior:contain` on the list, `100dvh` for the height, and wrapping rows.

One parametrised test over the two tablet viewports (landscape and portrait). Slow (Playwright): run in the foreground.
"""
import pytest
from playwright.sync_api import sync_playwright

MMH_ROUTE = "**/data/terrain_hochrhein.mmh"
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
T = 120000
VIEWPORTS = [{"width": 1024, "height": 768}, {"width": 768, "height": 1024}]


def open_tablet(p, server, vp, locale="de-CH"):
    # has_touch + is_mobile, as the issue requests: the tablet's browser hides the address bar, so 100vh != the
    # visible area; the list's max-height must use 100dvh instead.  (python comment, not JS)
    b = p.chromium.launch(args=ARGS)
    ctx = b.new_context(viewport=vp, has_touch=True, is_mobile=True, locale=locale)
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.route(MMH_ROUTE, lambda r: r.fulfill(status=404, body=""))
    page.route("**/data/world_hochrhein.json", lambda r: r.fulfill(status=404, body=""))
    page.goto(f"{server}/index.html")
    page.wait_for_function(
        "() => window.__mm && window.__mm.sim && document.querySelector('#worldstatus')?.textContent", timeout=240000)
    page.click("#startbtn")
    return b, page, errors


def open_menu(page):
    page.tap("#tMenu")
    page.wait_for_selector("#tMenuList", state="visible", timeout=T)


@pytest.mark.parametrize("vp", VIEWPORTS, ids=["1024x768", "768x1024"])
def test_tablet_menu_scrolls_fits_and_wraps(server, vp):
    with sync_playwright() as p:
        b, page, errors = open_tablet(p, server, vp)
        open_menu(page)
        # 'car' has the most menu entries (21), so it is the worst case for height.
        ctx_name = page.evaluate("() => window.__mm.touch().ctx")
        n_rows = page.evaluate("() => document.querySelectorAll('#tMenuList button').length")
        styles = page.evaluate("""() => {
          const list = document.querySelector('#tMenuList'),
                row = list.querySelector('button'),
                ls = getComputedStyle(list), rs = getComputedStyle(row);
          return { listTouchAction: ls.touchAction, listOverscroll: ls.overscrollBehavior,
                   rowTouchAction: rs.touchAction, rowOverflowWrap: rs.overflowWrap,
                   rowWhiteSpace: rs.whiteSpace, rowLineHeight: rs.lineHeight };
        }""")
        # scroll the last row into view and check its bottom edge is inside the viewport
        lastInView = page.evaluate("""() => {
          const list = document.querySelector('#tMenuList'),
                rows = [...list.querySelectorAll('button')], last = rows[rows.length - 1];
          list.scrollTop = list.scrollHeight - list.clientHeight;   // pull the last row to the bottom of the clip
          const r = last.getBoundingClientRect();
          return { scrolled: list.scrollTop > 0, bottom: Math.round(r.bottom), vh: window.innerHeight,
                   overflowAtBottom: list.scrollHeight - list.scrollTop - list.clientHeight };
        }""")
        # no row's text overflows its button, in de
        deOverflow = page.evaluate("""() => [...document.querySelectorAll('#tMenuList button')]
          .map(b => ({ cmd: b.dataset.cmd, sw: b.scrollWidth, cw: b.clientWidth }))""")
        # switch to en and re-open: the labels change, so check wrapping again there.
        # the open list covers #tMenu, so close it via JS first (closeTouchMenu is not on __mm), then tap to reopen.
        page.evaluate("() => { const l = document.querySelector('#tMenuList'); l.hidden = true; document.querySelector('#tMenu').setAttribute('aria-expanded','false'); }")
        page.evaluate("() => window.ggSetLang('en')")
        open_menu(page)
        enOverflow = page.evaluate("""() => [...document.querySelectorAll('#tMenuList button')]
          .map(b => ({ cmd: b.dataset.cmd, sw: b.scrollWidth, cw: b.clientWidth }))""")
        # a tap on a row still triggers its action and closes the list (#2389 AC3)
        page.tap("#tMenuList button[data-cmd=KeyV]")
        hidden = page.evaluate("() => document.querySelector('#tMenuList').hidden")
        carHidden = page.evaluate("() => window.__mm.hud().carVisible === false")
        b.close()
    assert errors == []
    assert ctx_name == "car", ctx_name
    assert n_rows > 0, n_rows
    # the fix: rows allow a vertical swipe, the list contains its own overscroll, labels wrap inside the frame
    assert styles["rowTouchAction"] == "pan-y", styles
    assert styles["listOverscroll"] == "contain", styles
    assert styles["rowOverflowWrap"] == "anywhere", styles
    assert styles["rowWhiteSpace"] == "normal", styles
    # the last entry can be scrolled into view and its bottom edge is inside the viewport
    assert lastInView["scrolled"], lastInView            # the list really overflows, so scrolling is needed
    assert lastInView["bottom"] <= lastInView["vh"], lastInView
    assert lastInView["overflowAtBottom"] <= 0, lastInView  # scrolled all the way: nothing left below the clip
    # no row's text overflows its button, in either language
    for r in deOverflow:
        assert r["sw"] <= r["cw"], ("de", r)
    for r in enOverflow:
        assert r["sw"] <= r["cw"], ("en", r)
    # the tap still runs the row's command and closes the list
    assert hidden is True
    assert carHidden is True
