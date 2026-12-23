"""#547: a touch-only phone or tablet is told on the start screen that the game is best played with a keyboard,
with a Share link button. × hides it for good, a real key press for the session, a desktop never sees it.
The two pointer media queries are pinned by an init script, so the result does not depend on Chromium's
emulation of any-pointer (a touchscreen laptop or a tablet with a trackpad must not see the hint).
Slow (Playwright): run in the foreground."""
from playwright.sync_api import sync_playwright

from test_start_screen import ARGS, READY, T

PIN = """(() => { const real = window.matchMedia.bind(window);
  const fake = (matches) => ({ matches, media: 'pinned', addEventListener() {}, removeEventListener() {},
    addListener() {}, removeListener() {}, onchange: null, dispatchEvent() { return false; } });
  const coarse = %s, anyFine = %s;
  window.matchMedia = (q) => { const s = String(q).replace(/\\s+/g, '');
    if (s === '(pointer:coarse)') return fake(coarse);
    if (s === '(any-pointer:fine)') return fake(anyFine);
    return real(q); }; })()"""

NO_SHARE = """(() => { Object.defineProperty(Navigator.prototype, 'share', { configurable: true, get: () => undefined });
  Object.defineProperty(Navigator.prototype, 'clipboard', { configurable: true,
    get: () => ({ writeText: (t) => { window.__copied = t; return Promise.resolve(); } }) }); })()"""


def pin_pointer(ctx, coarse, any_fine):
    """Freezes '(pointer: coarse)' and '(any-pointer: fine)' for every page of the context, other queries pass through."""
    ctx.add_init_script(PIN % (str(coarse).lower(), str(any_fine).lower()))


def open_page(p, server, coarse, any_fine, viewport=(390, 844), query="", stub_share=False):
    """has_touch without is_mobile (see test_touch_controls.py): index.html has no <meta name=viewport>."""
    b = p.chromium.launch(args=ARGS)
    ctx = b.new_context(viewport={"width": viewport[0], "height": viewport[1]}, has_touch=coarse, locale="en-US")
    pin_pointer(ctx, coarse, any_fine)
    if stub_share:
        ctx.add_init_script(NO_SHARE)
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.route("**/data/terrain_*.mmh", lambda r: r.fulfill(status=404, body=""))
    page.goto(f"{server}/index.html{query}")
    page.wait_for_function(READY, timeout=T)
    return b, page, errors


def content_box(page, sel):
    """A button's place in the page, not on the screen: the boot scroll pins to the end (#1071), and the foot grows
    or shrinks below the bar, so a viewport rect would move with it while the bar itself stays put in the flow."""
    return page.evaluate(f"""() => {{ const r = document.querySelector('{sel}').getBoundingClientRect();
        return [r.x, r.top + document.getElementById('overlay').scrollTop, r.width, r.height]; }}""")


def test_keyboard_hint_shows_on_phone_and_stays_dismissed(server):
    with sync_playwright() as p:
        b, page, errors = open_page(p, server, coarse=True, any_fine=False)
        hint = page.locator("#kbhint")
        assert hint.is_visible()
        assert "keyboard" in hint.inner_text()
        buttons = page.evaluate("""() => [...document.querySelectorAll('#overlay .tiles button')]
            .filter(el => !el.hidden).map(el => { const r = el.getBoundingClientRect();
            return [el.id, r.width > 0, r.top >= 0, r.bottom <= innerHeight]; })""")
        links_box, hint_box = content_box(page, "#settingsbtn"), hint.bounding_box()
        assert hint_box["y"] >= links_box[1] + links_box[3] - 1, (links_box, hint_box)   # #2492: the menu fits the phone, so the hint sits below the link row and covers no button
        page.locator("#kbhintx").click()
        assert not hint.is_visible()
        page.reload(timeout=T)
        page.wait_for_function(READY, timeout=T)
        assert not page.locator("#kbhint").is_visible()          # × keeps it away across reloads
        page.evaluate("() => localStorage.removeItem('mm.kbHintDismissed')")
        page.reload(timeout=T)
        page.wait_for_function(READY, timeout=T)
        assert page.locator("#kbhint").is_visible()              # ...until the dismissal is forgotten
        assert errors == []
        b.close()
    assert all(w and inside_top and inside_bottom for _, w, inside_top, inside_bottom in buttons), buttons


def test_synthetic_key_keeps_it_real_key_hides_it(server):
    with sync_playwright() as p:
        b, page, errors = open_page(p, server, coarse=True, any_fine=False)
        page.evaluate("() => dispatchEvent(new KeyboardEvent('keydown', {code: 'KeyM'}))")   # the ☰ menu's pressKey
        assert page.evaluate("() => window.__mm.kbHint().shown")
        page.keyboard.press("Shift")                                # a trusted key press: a keyboard is attached
        assert not page.evaluate("() => window.__mm.kbHint().shown")
        page.reload(timeout=T)
        page.wait_for_function(READY, timeout=T)
        assert page.locator("#kbhint").is_visible()                 # the session is over, the hint comes back
        assert errors == []
        b.close()


def test_share_copies_link_without_share_api(server):
    with sync_playwright() as p:
        b, page, errors = open_page(p, server, coarse=True, any_fine=False, query="?region=hochrhein", stub_share=True)
        page.locator("#kbhintshare").click()
        # the "Link copied" feedback lasts 2 s, and every page round trip is slower than that in the headless game:
        # sample the button text inside the page, before and after the revert.
        got = page.evaluate("""() => new Promise((resolve) => {
          const btn = document.getElementById('kbhintshare');
          const seen = [];
          const timer = setInterval(() => seen.push(btn.textContent), 250);
          setTimeout(() => { clearInterval(timer);
            resolve({ url: window.__copied, live: location.origin + location.pathname, seen }); }, 2600); })""")
        assert errors == []
        b.close()
    assert got["url"] == got["live"], got                            # the start page without a ?region= query
    assert got["url"].endswith("/index.html"), got
    assert "Link copied" in got["seen"], got
    assert got["seen"][-1] == "Share link", got                      # the feedback passes, the button reads as before


def test_keyboard_hint_hidden_on_desktop(server):
    with sync_playwright() as p:
        b, page, errors = open_page(p, server, coarse=False, any_fine=True, viewport=(1280, 720))
        assert not page.locator("#kbhint").is_visible()
        assert errors == []
        b.close()
