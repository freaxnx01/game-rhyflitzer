"""#2200: the spare tier -- a device whose memory runs out on light (an iPad at a school visit) gets light with less: no far
houses, fewer trees and props, the fog nearer. It starts after a crash while the tab ran light, during the load or while
playing (the playing flag pagehide clears), and sticks; ?spare=1 forces it. Slow (page loads): run in the foreground."""
from playwright.sync_api import sync_playwright

from conftest import start_ready
from test_world_fingerprint import ARGS, PIN, T, needs_world

GFX = "() => window.__mm.gfx()"


def load(page, server, query=""):
    page.goto(f"{server}/index.html?{PIN}{query}")
    page.wait_for_selector("#startbtn", timeout=T)
    page.wait_for_function(start_ready(), timeout=T)


@needs_world
def test_spare_query_is_light_without_far_houses(server):
    with sync_playwright() as p:
        b = p.chromium.launch(args=ARGS); page = b.new_context(viewport={"width": 960, "height": 540}).new_page()
        errors = []; page.on("pageerror", lambda e: errors.append(str(e)))
        load(page, server, "&spare=1&debug")
        g = page.evaluate(GFX); s2 = page.evaluate("() => window.__mm.stage2()")
        line = next(l for l in page.inner_text("#debugtext").split("\n") if l.startswith("gfx: "))
        b.close()
    assert errors == []
    assert g["profile"] == "light" and g["spare"] and g["view"] == 0.45 and g["treeKeep"] == 0.3 and g["propKeep"] == 0.3
    assert s2["deferred"] == 0 and not s2["pending"]       # no far house deferred, none built
    assert line.startswith("gfx: light spare (")


@needs_world
def test_a_crash_while_playing_light_turns_spare_and_sticks(server):
    with sync_playwright() as p:
        b = p.chromium.launch(args=ARGS); ctx = b.new_context(viewport={"width": 960, "height": 540}); page = ctx.new_page()
        load(page, server)
        page.wait_for_function("() => localStorage.getItem('mm.gfxPlaying') === sessionStorage.getItem('mm.gfxTab')", timeout=T)
        first = page.evaluate(GFX)
        # a kill while playing light: the tab ran light, and its playing flag survives (re-set after the game's pagehide clears it)
        page.evaluate("""() => { const t = sessionStorage.getItem('mm.gfxTab'); localStorage.setItem('mm.gfxRan', 'light');
          addEventListener('pagehide', () => localStorage.setItem('mm.gfxPlaying', t)); }""")
        load(page, server)
        crashed = page.evaluate(GFX); stored = page.evaluate("() => localStorage.getItem('mm.gfxSpare')")
        load(page, server)                                   # a clean reload: still spare (sticky)
        again = page.evaluate(GFX)
        b.close()
    assert not first["spare"]
    assert crashed["spare"] and crashed["profile"] == "light" and crashed["reason"] == "crash" and stored == "1"
    assert again["spare"] and again["profile"] == "light"
