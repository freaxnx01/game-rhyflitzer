"""#1061: the on/off settings are sliding switches whose only state is aria-checked.
Slow (Playwright): run in the foreground."""
from playwright.sync_api import sync_playwright

from conftest import start_ready

ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
READY = start_ready()
T = 240000
STATE_WORDS = {"on", "off", "ein", "aus"}
SETTINGS_SWITCHES = ["setsound", "setmusic", "setshuffle", "setkeybar", "sethints"]


def boot(p, server, viewport=(1280, 720), touch=False):
    b = p.chromium.launch(args=ARGS)
    ctx = b.new_context(viewport={"width": viewport[0], "height": viewport[1]}, has_touch=touch, locale="en-US")
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.route("**/data/terrain_*.mmh", lambda r: r.fulfill(status=404, body=""))
    page.goto(f"{server}/index.html")
    page.wait_for_function(READY, timeout=T)
    return b, page, errors


AUDIT = """() => [...document.querySelectorAll('[role=switch]')].filter(e => e.offsetParent !== null).map(e => {
  const ref = e.getAttribute('aria-labelledby'), named = ref ? document.getElementById(ref)?.textContent : e.textContent;
  return { id: e.id, text: e.textContent.trim(), name: (named || '').trim(), checked: e.getAttribute('aria-checked') };
})"""


def check_names(switches):
    for s in switches:
        assert s["text"].lower() not in STATE_WORDS, s
        assert s["name"] and s["name"].lower() not in STATE_WORDS, s


def test_start_screen_has_no_switch_any_more(server):
    """#2492: the Music switch left the start screen for Settings; the menu itself carries no on/off switch."""
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
        start = page.evaluate(AUDIT)
        b.close()
    assert start == [], start
    assert errors == []


def test_setmusic_space_toggles_and_keeps_focus(server):
    """#2492: the Music switch lives in Settings now; Space on it toggles it and keeps the focus."""
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
        page.click("#settingsbtn")
        before = page.get_attribute("#setmusic", "aria-checked")
        page.focus("#setmusic")
        page.keyboard.press("Space")
        page.wait_for_function("(v) => document.getElementById('setmusic').getAttribute('aria-checked') !== v", arg=before, timeout=T)
        kept = page.evaluate("() => document.activeElement.id")
        b.close()
    assert kept == "setmusic", kept
    assert errors == []


def test_setmusic_label_follows_the_language(server):
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
        page.click("#settingsbtn")
        before = page.get_attribute("#setmusic", "aria-checked")
        en = page.text_content("#setmusiclabel")
        page.evaluate("() => ggSetLang('de')")
        de = page.text_content("#setmusiclabel")
        after = page.get_attribute("#setmusic", "aria-checked")
        b.close()
    assert (en.strip(), de.strip()) == ("Music", "Musik"), (en, de)
    assert before == after
    assert errors == []


def test_track_colour_on_hover_and_reduced_motion(server):
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
        page.click("#settingsbtn")
        if page.get_attribute("#setmusic", "aria-checked") != "true":
            page.click("#setmusic")
            page.wait_for_function("() => document.getElementById('setmusic').getAttribute('aria-checked') === 'true'", timeout=T)
        page.hover("#setmusic")
        colour = page.evaluate("() => getComputedStyle(document.querySelector('#setmusic .sw-track')).backgroundColor")
        page.emulate_media(reduced_motion="reduce")
        motion = page.evaluate("() => getComputedStyle(document.querySelector('#setmusic .sw-knob')).transitionDuration")
        b.close()
    assert colour == "rgb(127, 224, 160)", colour
    assert motion == "0s", motion
    assert errors == []


def test_settings_switches_are_sliding_switches_with_names(server):
    """The five Settings switches use the .sw component, show no state text and reach 56 x 44 px at phone width."""
    with sync_playwright() as p:
        b, page, errors = boot(p, server, viewport=(390, 844), touch=True)
        page.click("#settingsbtn")
        dialog = page.evaluate(AUDIT)
        shapes = page.evaluate("(ids) => ids.map(id => { const e = document.getElementById(id), r = e.getBoundingClientRect(); return { id, sw: e.classList.contains('sw'), w: r.width, h: r.height }; })", SETTINGS_SWITCHES)
        b.close()
    assert {s["id"] for s in dialog} >= {"setsound", "setmusic", "setshuffle", "sethints"}, dialog
    check_names(dialog)
    for s in shapes:
        if s["id"] == "setkeybar":
            continue   # desktop only, hidden on touch
        assert s["sw"] and s["h"] >= 44 and s["w"] >= 55.5, s
    assert errors == []
