"""#539: the altitude in metres above sea level -- a plate beside the gear stack on desktop, a line under km/h on touch,
switching language without a reload. Slow (Playwright): run in the foreground."""
import pytest
from playwright.sync_api import sync_playwright

ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required"]
READY = "() => window.__mm && window.__mm.sim && document.querySelector('#worldstatus')?.textContent"
T = 120000
SHOWN_JS = """(id) => { const e = document.getElementById(id); if (!e) return false;
  const cs = getComputedStyle(e); const b = e.getBoundingClientRect();
  return !e.hidden && cs.display !== 'none' && cs.visibility !== 'hidden' && b.width > 0 && b.height > 0; }"""


def open_page(p, server, width, height, **ctx_kwargs):
    """The measured terrain must load (the mmh carries base 284), so nothing is blocked, unlike tests that block it."""
    b = p.chromium.launch(args=ARGS)
    ctx = b.new_context(viewport={"width": width, "height": height}, locale="en-US", **ctx_kwargs)
    page = ctx.new_page()
    page.goto(f"{server}/index.html")
    page.wait_for_function(READY, timeout=240000)
    return b, page


def start(page, button):
    page.click(button)
    page.wait_for_function("() => ['armed', 'racing'].includes(window.__mm.pause().state)", timeout=T)
    page.wait_for_function("() => window.__mm.pause().frame >= 5", timeout=T)


def test_desktop_altitude_plate_and_language_switch(server):
    """(a) the plate beside the gear stack shows whole metres a.s.l. of the body's own height; (d) a language switch
    re-renders it without a reload."""
    with sync_playwright() as p:
        b, page = open_page(p, server, 1280, 800)
        start(page, "#cruisebtn")
        plate = page.evaluate(SHOWN_JS, "altplate")
        text = page.text_content("#alt")
        alt = page.evaluate("""() => { const a = window.__mm.altitude(), y = window.__mm.car().y;
          return { a, expect: Math.round(y + 284), plate: document.getElementById('alt').textContent }; }""")
        page.evaluate("() => window.ggSetLang('de')")
        page.wait_for_function("() => document.getElementById('alt').textContent.endsWith('m ü. M.')", timeout=T)
        de = page.text_content("#alt")
        b.close()
    assert plate
    assert alt["a"] is not None and alt["a"] == alt["expect"], alt
    assert text == alt["plate"] and text.endswith(" m a.s.l."), (text, alt)
    import re
    assert re.match(r"^\d[\d’,]* m a\.s\.l\.$", text), text
    assert de.endswith(" m ü. M."), de


def test_narrow_desktop_keeps_the_altitude_plate(server):
    """(b) #gear hides at 900 px, the altitude plate beside it must not go with it."""
    with sync_playwright() as p:
        b, page = open_page(p, server, 800, 600)
        start(page, "#cruisebtn")
        plate = page.evaluate(SHOWN_JS, "altplate")
        gear = page.evaluate(SHOWN_JS, "gear")
        b.close()
    assert gear is False, "#gear should be hidden at 800 px"
    assert plate


def test_touch_shows_the_altitude_line_in_the_speed_plate(server):
    """(c) on a touch screen the plate gives way to a line under km/h in #speedplate."""
    with sync_playwright() as p:
        b, page = open_page(p, server, 390, 844, has_touch=True)
        start(page, "#cruisebtn")
        plate = page.evaluate(SHOWN_JS, "altplate")
        line = page.evaluate(SHOWN_JS, "altline")
        text = page.text_content("#altline")
        b.close()
    assert plate is False
    assert line
    assert text.endswith(" m a.s.l."), text


SISSELN_OUTSIDE = (1677.6 + 1500, -329.8)   # 1.5 km east of the Sisseln place node, as in test_village_names.py


def test_village_sign_carries_its_altitude_and_switches_language(server):
    """The village name sprite carries the village's altitude (terrain at the anchor + base) as a second line, and a
    language switch rebuilds the texture without a reload."""
    with sync_playwright() as p:
        b, page = open_page(p, server, 1280, 800)
        page.evaluate(f"() => window.__mm.place({SISSELN_OUTSIDE[0]}, {SISSELN_OUTSIDE[1]})")
        page.wait_for_function("() => window.__mm.villages().some(v => v.t === 'SISSELN')", timeout=T)
        s = page.evaluate("""() => { const s = window.__mm.villageSprites().find(v => v.t === 'SISSELN');
          return s && { ...s, expect: Math.round(s.ground + 284) }; }""")
        page.evaluate("() => window.ggSetLang('de')")
        page.wait_for_function("() => (window.__mm.villageSprites().find(v => v.t === 'SISSELN') || {}).lang === 'de'", timeout=T)
        de = page.evaluate("() => window.__mm.villageSprites().find(v => v.t === 'SISSELN')")
        b.close()
    assert s, "no SISSELN sprite showing"
    assert s["alt"] == s["expect"], s
    assert 250 <= s["alt"] <= 450, s
    assert s["lang"] == "en"
    assert de["alt"] == s["alt"] and de["lang"] == "de", (s, de)
