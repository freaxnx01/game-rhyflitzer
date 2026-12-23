"""#2562: the phone menus -- the main-menu tiles fit a 390 px screen, the in-game ☰ menu has a black-and-white row and
closes on a tap outside. Slow (Playwright): run in the foreground, on the GPU browser."""
import pytest
from playwright.sync_api import sync_playwright

READY = "() => window.__mm && window.__mm.sim && document.querySelector('#worldstatus')?.textContent"
PHONE = dict(viewport={"width": 390, "height": 844}, device_scale_factor=3, is_mobile=True, has_touch=True)
T = 240000


def open_phone(p, server, lang):
    b = p.chromium.launch()
    ctx = b.new_context(locale=f"{lang}-CH", **PHONE)
    ctx.add_init_script(f"try {{ localStorage.setItem('gg-lang', '{lang}'); }} catch (e) {{}}")
    page = ctx.new_page()
    page.set_default_timeout(T)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.route("**/data/terrain_hochrhein.mmh", lambda r: r.fulfill(status=404, body=""))
    page.goto(f"{server}/index.html")
    page.wait_for_function(READY, timeout=T)
    return b, page, errors


@pytest.mark.parametrize("lang", ["de", "en"])
def test_tiles_fit_the_phone_screen(server, lang):
    with sync_playwright() as p:
        b, page, errors = open_phone(p, server, lang)
        tiles = page.evaluate("""() => [...document.querySelectorAll('.tiles .btn')].map(t => {
          const r = t.getBoundingClientRect();
          return { id: t.id, h: Math.round(r.height), lines: Math.round(r.height / parseFloat(getComputedStyle(t).lineHeight || 20)), sw: t.scrollWidth, cw: t.clientWidth, left: r.left, right: r.right, vw: innerWidth, docW: document.documentElement.scrollWidth };
        })""")
        b.close()
    assert errors == []
    assert [t["id"] for t in tiles] == ["cruisebtn", "challengesbtn", "timebtn", "mpbtn"]
    assert len({t["h"] for t in tiles}) == 1, ("tiles differ in height", lang, tiles)   # one line each: the same height as the others
    for t in tiles:
        assert t["sw"] <= t["cw"], ("label wider than its tile", lang, t)
        assert t["left"] >= 0 and t["right"] <= t["vw"], ("tile outside the screen", lang, t)
        assert t["docW"] <= t["vw"], ("page scrolls sideways", lang, t)


def start_and_open_menu(page):
    page.click("#startbtn")
    page.wait_for_function("() => document.getElementById('overlay').hidden", timeout=T)
    page.tap("#tMenu")
    page.wait_for_selector("#tMenuList", state="visible")


def test_mono_row_toggles_the_look_and_shows_its_state(server):
    with sync_playwright() as p:
        b, page, errors = open_phone(p, server, "de")
        start_and_open_menu(page)
        row = "#tMenuList button[data-cmd='ctrl+KeyB']"
        label = page.inner_text(row + " .t-menu-label")
        before = page.evaluate(f"() => ({{ mono: document.body.classList.contains('mono'), pressed: document.querySelector(\"{row}\").getAttribute('aria-pressed'), state: document.querySelector(\"{row} .t-menu-state\").textContent }})")
        page.tap(row)
        assert page.evaluate("() => document.getElementById('tMenuList').hidden")
        on = page.evaluate("() => document.body.classList.contains('mono')")
        page.tap("#tMenu")
        page.wait_for_selector("#tMenuList", state="visible")
        after = page.evaluate(f"() => ({{ pressed: document.querySelector(\"{row}\").getAttribute('aria-pressed'), state: document.querySelector(\"{row} .t-menu-state\").textContent }})")
        page.evaluate("() => window.ggSetLang('en')")
        page.touchscreen.tap(370, 120)   # the open list covers the button: a tap outside closes it, then reopen -- the rows are rebuilt in the new language
        page.tap("#tMenu")
        page.wait_for_selector("#tMenuList", state="visible")
        label_en = page.inner_text(row + " .t-menu-label")
        b.close()
    assert errors == []
    assert label == "Schwarzweiss" and label_en == "Black and white", (label, label_en)
    assert before == {"mono": False, "pressed": "false", "state": "aus"}, before
    assert on is True
    assert after == {"pressed": "true", "state": "an"}, after


def test_tap_outside_closes_the_menu_and_the_button_still_toggles(server):
    with sync_playwright() as p:
        b, page, errors = open_phone(p, server, "de")
        start_and_open_menu(page)
        hidden = lambda: page.evaluate("() => document.getElementById('tMenuList').hidden")
        assert hidden() is False
        # the ☰ button keeps its own toggle: its press is not an "outside" press, so it closes the list once and does not reopen it
        page.evaluate("() => { const b = document.getElementById('tMenu'); b.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); b.click(); }")
        assert hidden() is True
        page.tap("#tMenu")
        page.wait_for_selector("#tMenuList", state="visible")
        # a tap outside: top right, nothing of the list is there
        page.touchscreen.tap(370, 120)
        assert hidden() is True
        assert page.evaluate("() => document.getElementById('tMenu').getAttribute('aria-expanded')") == "false"
        # that press did not reach the pedals / stick: no input is held
        assert page.evaluate("() => { const t = window.__mm.touch(); return !t.g && !t.b && !t.h; }")
        b.close()
    assert errors == []


def test_region_picker_chevron_is_big_enough_to_see_and_tap(server):
    with sync_playwright() as p:
        b, page, errors = open_phone(p, server, "de")
        m = page.evaluate("""() => { const c = document.querySelector('#editionbtn b').getBoundingClientRect(),
          btn = document.getElementById('editionbtn').getBoundingClientRect();
          return { w: c.width, h: c.height, font: parseFloat(getComputedStyle(document.querySelector('#editionbtn b')).fontSize),
                   label: parseFloat(getComputedStyle(document.getElementById('edition')).fontSize), btnH: btn.height, right: btn.right, vw: innerWidth }; }""")
        b.close()
    assert errors == []
    assert m["w"] >= 44 and m["h"] >= 44, m          # a finger can hit it
    assert m["font"] >= m["label"], m                # the glyph is at least as large as the label
    assert m["right"] <= m["vw"], m


def test_menu_rows_do_not_overlap_and_the_hud_steps_aside(server):
    """#2562: in the height-limited list the rows shrank below their text, so the long Autopilot / Navi labels ran into the rows below."""
    with sync_playwright() as p:
        b, page, errors = open_phone(p, server, "de")
        start_and_open_menu(page)
        m = page.evaluate("""() => { const rows = [...document.querySelectorAll('#tMenuList button')], r = rows.map(x => x.getBoundingClientRect());
          return { overflowing: rows.filter(x => x.scrollHeight > x.clientHeight + 1).map(x => x.dataset.cmd),
                   overlapping: r.slice(1).map((b, i) => b.top < r[i].bottom - 0.5).filter(Boolean).length,
                   tall: rows.filter(x => x.getBoundingClientRect().height > 100).map(x => x.dataset.cmd),
                   hudHidden: getComputedStyle(document.getElementById('navi')).visibility === 'hidden', open: document.body.classList.contains('tmenu-open'),
                   bg: getComputedStyle(document.getElementById('tMenuList')).backgroundColor }; }""")
        page.touchscreen.tap(370, 120)
        closed = page.evaluate("() => !document.body.classList.contains('tmenu-open')")
        b.close()
    assert errors == []
    assert m["overflowing"] == [] and m["overlapping"] == 0, m
    assert m["tall"] == [], m   # short touch labels: no row is three or four lines tall
    assert m["open"] and m["hudHidden"], m
    assert m["bg"] == "rgb(20, 23, 29)", m   # opaque
    assert closed


def test_region_plate_is_hidden_while_empty_and_fades_in_once_filled(server):
    """#2568: while the world builds #edition is empty; the plate must not show as an unfilled placeholder."""
    plate = """() => { const b = document.getElementById('editionbtn');
      return { text: document.getElementById('edition').textContent, opacity: getComputedStyle(b).opacity, h: b.getBoundingClientRect().height }; }"""
    with sync_playwright() as p:
        b = p.chromium.launch()
        page = b.new_context(**PHONE).new_page()
        page.set_default_timeout(T)
        page.route("**/data/terrain_hochrhein.mmh", lambda r: r.fulfill(status=404, body=""))
        page.goto(f"{server}/index.html", wait_until="commit")
        page.wait_for_function("() => document.getElementById('edition')")
        early = page.evaluate(plate)
        page.wait_for_function(READY, timeout=T)
        page.wait_for_function("() => document.getElementById('edition').textContent !== ''")
        page.wait_for_function("() => getComputedStyle(document.getElementById('editionbtn')).opacity === '1'")
        late = page.evaluate(plate)
        b.close()
    assert early["text"] == "" and early["opacity"] == "0", early
    assert early["h"] > 0, early                        # the box keeps its room: no layout jump when it fades in
    assert late["text"] != "" and late["opacity"] == "1" and late["h"] == early["h"], (early, late)
