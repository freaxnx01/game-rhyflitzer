"""#2448: the encyclopedia -- opened from the pause menu and the command search, readable in both languages and on a
phone. Hand-traced layout like tests/test_settings.py. Slow (Playwright): run in the foreground."""
from playwright.sync_api import sync_playwright

from test_settings import boot

T = 120000
GREEN = """() => { const c = document.querySelector('#pediaentry canvas'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 0 && d[i + 1] > d[i] + 40) n++; return n; }"""


def state(page):
    return page.evaluate("() => window.__mm.pedia()")


def pause_run(page):
    page.click("#startbtn")
    page.wait_for_function("() => document.querySelector('#overlay').hidden", timeout=T)
    page.keyboard.press("Escape")
    page.wait_for_function("() => window.__mm.pause().on", timeout=T)


def test_pause_menu_opens_it_and_esc_returns_to_the_paused_run(server):
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
        pause_run(page)
        page.click("#pausepedia")
        opened, title = state(page), page.inner_text("#pediatitle")
        page.keyboard.press("KeyW")
        held = page.evaluate("() => window.__mm.keysDown()")
        page.keyboard.press("Escape")
        after = page.evaluate("() => ({ open: window.__mm.pedia().open, paused: window.__mm.pause().on, focus: document.activeElement.id })")
        page.keyboard.press("Escape")
        page.wait_for_function("() => !window.__mm.pause().on", timeout=T)
        b.close()
    assert opened["open"] and opened["from"] == "pause" and opened["id"] == "venomhud", opened
    assert title == "Encyclopedia"
    assert held == []
    assert after == {"open": False, "paused": True, "focus": "pausepedia"}, after
    assert errors == []


def test_command_search_opens_it_on_the_start_screen_and_in_a_run(server):
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
        page.keyboard.press("F1")
        page.fill("#helpq", "encyclopedia")
        page.keyboard.press("ArrowDown")
        page.keyboard.press("Enter")
        start = state(page)
        page.click("#pediaback")
        back = page.is_visible("#overlay")
        page.click("#startbtn")
        page.wait_for_function("() => document.querySelector('#overlay').hidden", timeout=T)
        page.keyboard.press("Control+KeyP")
        page.wait_for_function("() => !document.getElementById('help').hidden", timeout=T)
        page.fill("#helpq", "encyclopedia")
        page.keyboard.press("ArrowDown")
        page.keyboard.press("Enter")
        run = page.evaluate("() => ({ from: window.__mm.pedia().from, paused: window.__mm.pause().on })")
        b.close()
    assert start["open"] and start["from"] == "start", start
    assert back
    assert run == {"from": "pause", "paused": True}, run
    assert errors == []


def test_hud_entry_draws_the_real_hud_with_eight_marks(server):
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
        pause_run(page)
        page.click("#pausepedia")
        green = page.evaluate(GREEN)
        marks = page.eval_on_selector_all("#pediaentry .pd-mark", "els => els.map(e => e.textContent)")
        terms = page.locator("#pediaentry dt").count()
        b.close()
    assert green > 500, green
    assert marks == [str(n) for n in range(1, 9)], marks
    assert terms == 8
    assert errors == []


def test_every_entry_opens_and_a_language_switch_keeps_it(server):
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
        pause_run(page)
        page.click("#pausepedia")
        ids = state(page)["ids"]
        texts = {}
        for i in ids:
            page.click(f'#pedialist [data-id="{i}"]')
            texts[i] = page.inner_text("#pediaentry")
        page.click('#pedialist [data-id="stall"]')
        page.evaluate("() => window.ggSetLang('de')")
        german = {"id": state(page)["id"], "h": page.text_content("#pediaentry h2"), "title": page.text_content("#pediatitle")}
        current = page.get_attribute('#pedialist [data-id="stall"]', "aria-current")
        b.close()
    assert ids[:6] == ["venomhud", "takeoff", "stunts", "stall", "gauges", "boost"] and "cruise" in ids, ids
    assert all(len(t) > 40 and "undefined" not in t for t in texts.values()), texts
    assert german == {"id": "stall", "h": "Strömungsabriss", "title": "Lexikon"}, german
    assert current == "true"
    assert errors == []


def test_phone_scrolls_only_downwards_and_shows_the_chosen_entry(server):
    with sync_playwright() as p:
        b, page, errors = boot(p, server, viewport=(360, 640))
        pause_run(page)
        page.click("#pausepedia")
        page.click('#pedialist [data-id="boost"]')
        page.wait_for_function("() => { const r = document.querySelector('#pediaentry h2').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }", timeout=T)
        width = page.evaluate("() => { const e = document.getElementById('pediabody'); return { page: document.documentElement.scrollWidth, over: e.scrollWidth - e.clientWidth }; }")
        b.close()
    assert width["page"] <= 360 and width["over"] <= 0, width
    assert errors == []
