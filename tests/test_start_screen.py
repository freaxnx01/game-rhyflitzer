"""#346: the Sunset Steel start screen and the Worlds dialog. One file, fast: no race is driven except via finishNow.
Slow (Playwright): run in the foreground."""
import pytest
from playwright.sync_api import sync_playwright
from playwright.sync_api import TimeoutError as PlaywrightTimeout

from conftest import start_ready

ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
READY = start_ready()
T = 240000
TILES = ["cruisebtn", "challengesbtn", "timebtn", "mpbtn"]   # #2492: Drive, Challenges, Time travel, With friends
LINKS = ["tutorialbtn", "aboutbtn", "settingsbtn"]   # the text-link row under the tiles
CHALLENGES = ["startbtn", "blitzbtn", "huntbtn", "viewbtn", "deliverybtn"]
TIME = ["erabtn", "futurebtn"]
ALL_BUTTONS = TILES + CHALLENGES + TIME   # every button that lights the hover text slot (#2070)


def boot(p, server, viewport=(1280, 720), touch=False, query="", locale="en-US", flat=False):
    """flat=False shows the real menu (sub-rows closed until a tile opens one); flat=True keeps the conftest hook's
    open sub-rows (window.__MENU_FLAT, tests/menu_flat.py) for the tests that click a mode button directly."""
    b = p.chromium.launch(args=ARGS)
    ctx = b.new_context(viewport={"width": viewport[0], "height": viewport[1]}, has_touch=touch, locale=locale)
    page = ctx.new_page()
    if not flat:
        page.add_init_script("window.__MENU_FLAT = false;")   # a page script runs after the context's, so it wins
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.route("**/data/terrain_*.mmh", lambda r: r.fulfill(status=404, body=""))
    page.goto(f"{server}/index.html{query}")
    page.wait_for_function(READY, timeout=T)
    return b, page, errors


def ids(page, sel):
    return page.evaluate(f"() => [...document.querySelectorAll('{sel}')].map(e => e.id)")


def test_tiles_order_focus_order_and_enter_starts(server):
    """#2492: four tiles in wireframe order, then the text-link row; Tab walks them, Enter on a sub-row mode starts it."""
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
        tiles = ids(page, "#overlay .tiles > button")
        links = ids(page, "#overlay .links > button")
        first = page.evaluate("() => document.activeElement.id")
        order = []
        for _ in range(6):
            page.keyboard.press("Tab")
            order.append(page.evaluate("() => document.activeElement.id"))
        page.click("#challengesbtn")
        page.focus("#startbtn")
        page.keyboard.press("Enter")
        page.wait_for_function("() => document.querySelector('#overlay').hidden", timeout=T)
        b.close()
    assert tiles == TILES, tiles
    assert links == LINKS, links
    assert first == "cruisebtn"
    assert order == ["challengesbtn", "timebtn", "mpbtn", "tutorialbtn", "aboutbtn", "settingsbtn"], order
    assert errors == []


def sub_state(page):
    return page.evaluate("""() => ({ challenges: !document.getElementById('sub-challenges').hidden, time: !document.getElementById('sub-time').hidden,
        cExp: document.getElementById('challengesbtn').getAttribute('aria-expanded'), tExp: document.getElementById('timebtn').getAttribute('aria-expanded') })""")


def test_tiles_open_and_close_their_sub_rows(server):
    """One sub-row open at a time, aria-expanded follows, a second click on the open tile closes it."""
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
        closed = sub_state(page)
        page.click("#challengesbtn")
        challenges = sub_state(page)
        page.click("#timebtn")
        time = sub_state(page)
        page.click("#timebtn")
        again = sub_state(page)
        b.close()
    assert closed == {"challenges": False, "time": False, "cExp": "false", "tExp": "false"}, closed
    assert challenges == {"challenges": True, "time": False, "cExp": "true", "tExp": "false"}, challenges
    assert time == {"challenges": False, "time": True, "cExp": "false", "tExp": "true"}, time
    assert again == closed, again
    assert errors == []


def test_escape_closes_the_open_sub_row_and_refocuses_the_tile(server):
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
        page.click("#challengesbtn")
        page.focus("#blitzbtn")
        page.keyboard.press("Escape")
        got = page.evaluate("() => ({ focus: document.activeElement.id, open: !document.getElementById('sub-challenges').hidden })")
        b.close()
    assert got == {"focus": "challengesbtn", "open": False}, got
    assert errors == []


def test_start_mode_in_subrow_opens_it_and_focuses_it(server):
    """?mode=blitz: Blitz lives in Challenges, so that sub-row opens and the button takes the focus, as before the tiles."""
    with sync_playwright() as p:
        b, page, errors = boot(p, server, query="?mode=blitz")
        got = page.evaluate("() => ({ focus: document.activeElement.id, open: !document.getElementById('sub-challenges').hidden, other: !document.getElementById('sub-time').hidden })")
        b.close()
    assert got == {"focus": "blitzbtn", "open": True, "other": False}, got
    assert errors == []


def test_locked_tile_is_disabled_with_tooltip(server):
    """A tile whose visible children are all disabled is disabled itself, shows the first child's tooltip and never opens;
    one enabled child makes it usable again. The logic is in menugroups.test.mjs, this is the wiring."""
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
        page.evaluate("() => document.activeElement.blur()")
        page.click("#timebtn")   # the preselected mode's sub-row is open at boot; swap to Time travel so Challenges is closed
        page.evaluate("""() => { for (const id of ['startbtn', 'blitzbtn', 'huntbtn', 'viewbtn', 'deliverybtn']) { const el = document.getElementById(id); el.disabled = true; el.title = 'Wait for the world'; }
            window.__mm.renderTiles(); }""")
        locked = page.evaluate("() => ({ disabled: document.getElementById('challengesbtn').disabled, title: document.getElementById('challengesbtn').title, cruise: document.getElementById('cruisebtn').disabled })")
        page.click("#challengesbtn", force=True)
        opened = sub_state(page)["challenges"]
        page.evaluate("() => { document.getElementById('blitzbtn').disabled = false; window.__mm.renderTiles(); }")
        freed = page.evaluate("() => document.getElementById('challengesbtn').disabled")
        b.close()
    assert locked == {"disabled": True, "title": "Wait for the world", "cruise": False}, locked
    assert opened is False, "a disabled tile must not open its sub-row"
    assert freed is False
    assert errors == []


def test_first_visit_glows_first_steps(server):
    with sync_playwright() as p:
        b, page, errors = boot(p, server, query="?firstvisit=1")
        got = page.evaluate("() => ({ focus: document.activeElement.id, glow: document.getElementById('tutorialbtn').classList.contains('first'), text: document.getElementById('tutorialbtn').textContent })")
        b.close()
    assert got == {"focus": "tutorialbtn", "glow": True, "text": "First steps"}, got
    assert errors == []


def test_attribution_link_opens_about_on_sources(server):
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
        visible = page.is_visible("#credit")
        page.click("#credit")
        got = page.evaluate("() => ({ about: !document.getElementById('about').hidden, sources: document.getElementById('abouttab-sources').getAttribute('aria-selected') })")
        b.close()
    assert visible and got == {"about": True, "sources": "true"}, got
    assert errors == []


def test_edition_plate_opens_worlds(server):
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
        label = page.get_attribute("#editionbtn", "aria-label")
        page.click("#editionbtn")
        page.wait_for_function("() => !document.querySelector('#worlds').hidden", timeout=T)
        b.close()
    assert label == "Choose world", label
    assert errors == []


def test_removed_controls_are_gone(server):
    gone = ["carbtn", "worldbtn", "ytbtn", "stylebtn2", "musicbtn", "reloadbtn", "sources", "timegroup", "cartag", "subversion"]
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
        found = page.evaluate("(gone) => gone.filter(i => document.getElementById(i))", gone)
        blurb = page.evaluate("() => getComputedStyle(document.getElementById('blurb')).position")
        b.close()
    assert found == [], found
    assert blurb == "absolute", blurb   # sr-only: in the DOM for the tests and screen readers, not on screen
    assert errors == []


def test_mode_text_follows_focus_and_remembers_the_last_mode(server):
    """One slot, three modes: hover and focus swap the text, blur reverts to the focused or last played mode."""
    with sync_playwright() as p:
        b, page, errors = boot(p, server, query="?mode=trial", flat=True)   # #551: a trial stays the default here
        trial = page.text_content("#ovtext")
        page.hover("#blitzbtn")
        blitz = page.text_content("#ovtext")
        page.mouse.move(5, 5)
        back = page.text_content("#ovtext")
        page.focus("#huntbtn")
        hunt = page.text_content("#ovtext")
        page.focus("#mpbtn")
        after_friends = page.text_content("#ovtext")
        live = page.get_attribute("#ovtext", "aria-live")
        page.click("#blitzbtn", no_wait_after=True)
        page.wait_for_function("() => document.querySelector('#overlay').hidden", timeout=T)
        stored = page.evaluate("() => localStorage.getItem('mm.lastMode')")
        page.reload(timeout=T)
        page.wait_for_function(READY, timeout=T)
        page.evaluate("() => document.activeElement.blur()")
        default = page.evaluate("() => window.__mm.startScreen()")
        b.close()
    assert "Sisseln" in trial, trial
    assert "90 seconds" in blitz, blitz
    assert back == trial
    assert "presents" in hunt, hunt
    assert "room code" in after_friends, after_friends   # #2492: the With friends tile carries its own one-line text
    assert live == "polite"
    assert stored == "blitz"
    assert default["mode"] == "blitz" and "90 seconds" in default["text"], default
    assert errors == []


def test_result_view_sits_in_the_slot_and_start_reads_again(server):
    """After a race the result renders inside the slot, the played mode's button reads Again, the HUD stays hidden."""
    with sync_playwright() as p:
        b, page, errors = boot(p, server, flat=True)
        page.click("#startbtn")
        page.wait_for_function("() => document.querySelector('#overlay').hidden", timeout=T)
        page.evaluate("() => window.__mm.finishNow()")
        page.wait_for_function("() => !document.querySelector('#overlay').hidden", timeout=T)
        got = page.evaluate("""() => ({
            inSlot: !!document.querySelector('#overlay .slot #result') && !document.querySelector('#result').hidden,
            start: document.querySelector('#startbtn').textContent, blitz: document.querySelector('#blitzbtn').textContent,
            hud: getComputedStyle(document.getElementById('tl')).display })""")
        b.close()
    assert got["inSlot"], got
    assert got["start"] == "Again" and got["blitz"] == "Blitz", got
    assert got["hud"] == "none"
    assert errors == []


def test_worlds_dialog_selects_then_drives_and_esc_returns_focus(server):
    """Rows select (no reload), arrows move the selection, Esc goes back to the Edition plate, DRIVE HERE reloads."""
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
        page.click("#editionbtn")
        page.wait_for_function("() => !document.querySelector('#worlds').hidden", timeout=T)
        opened = page.evaluate("""() => ({ dialog: !document.querySelector('#worlds').hidden, overlay: document.querySelector('#overlay').hidden,
            role: document.querySelector('#worlds').getAttribute('role'), modal: document.querySelector('#worlds').getAttribute('aria-modal'),
            pressed: document.querySelector('#region-hochrhein').getAttribute('aria-pressed'), name: document.querySelector('#wpname').textContent,
            tabs: ['region-hochrhein', 'region-ehrendingen'].map(i => document.getElementById(i).tabIndex) })""")
        page.focus("#region-hochrhein")
        page.keyboard.press("ArrowDown")
        moved = page.evaluate("""() => ({ focus: document.activeElement.id, sel: window.__mm.startScreen().sel,
            pressed: ['region-hochrhein', 'region-ehrendingen'].map(i => document.getElementById(i).getAttribute('aria-pressed')),
            name: document.querySelector('#wpname').textContent, url: location.search })""")
        page.keyboard.press("Escape")
        closed = page.evaluate("() => ({ dialog: document.querySelector('#worlds').hidden, overlay: document.querySelector('#overlay').hidden, focus: document.activeElement.id })")
        page.click("#editionbtn")
        page.wait_for_function("() => !document.querySelector('#worlds').hidden", timeout=T)
        page.click("#region-ehrendingen")
        page.click("#drivebtn", no_wait_after=True)
        page.wait_for_url(lambda url: "region=ehrendingen" in url, wait_until="commit", timeout=T)
        b.close()
    assert opened == {"dialog": True, "overlay": True, "role": "dialog", "modal": "true", "pressed": "true", "name": "Hochrhein", "tabs": [0, -1]}, opened
    assert moved["focus"] == "region-ehrendingen", moved
    assert moved["sel"] == {"kind": "region", "id": "ehrendingen"}, moved
    assert moved["pressed"] == ["false", "true"], moved
    assert moved["name"] == "Ehrendingen" and moved["url"] == "", moved   # selecting never reloads
    assert closed == {"dialog": True, "overlay": False, "focus": "editionbtn"}, closed
    assert errors == []


def test_phone_layout_and_screenshots(server, tmp_path):
    """390x844 coarse pointer: the four tiles form a 2x2 grid, the sub-row wraps above it, no horizontal scroll, sticky bar, no sticker,
    nothing focused. Hochrhein shows no sticker on the desktop either: its line is the Holzbrücke toast in the game now."""
    with sync_playwright() as p:
        b, page, errors = boot(p, server, viewport=(390, 844), touch=True)
        page.tap("#challengesbtn")
        got = page.evaluate("""() => { const r = (i) => document.getElementById(i).getBoundingClientRect();
            const c = r('cruisebtn'), ch = r('challengesbtn'), t = r('timebtn'), m = r('mpbtn'), sub = r('sub-challenges'), bar = document.querySelector('#overlay .bar').getBoundingClientRect();
            return { rowOne: Math.abs(c.top - ch.top) < 6,   /* the open tile sits pressed, a few px lower */
                      rowTwo: Math.abs(t.top - m.top) < 6, twoRows: t.top > c.bottom - 1, subAbove: sub.bottom <= c.top + 1,
                     barInside: bar.bottom <= innerHeight + 1, noHScroll: document.documentElement.scrollWidth <= innerWidth,
                     sticker: getComputedStyle(document.getElementById('sticker')).display, focus: document.activeElement.id || document.activeElement.tagName.toLowerCase(),
                     sticky: getComputedStyle(document.querySelector('#overlay .bar')).position }; }""")
        page.screenshot(path=str(tmp_path / "start-390x844.png"), timeout=T)
        b.close()
        b2, page2, errors2 = boot(p, server)
        page2.screenshot(path=str(tmp_path / "start-1280x720.png"), timeout=T)
        desk = page2.evaluate("""() => { const bar = document.querySelector('#overlay .bar').getBoundingClientRect(), logo = document.querySelector('#overlay h1').getBoundingClientRect();
            return { barInside: bar.bottom <= innerHeight + 1, logoInside: logo.left >= 0 && logo.right <= innerWidth, noHScroll: document.documentElement.scrollWidth <= innerWidth,
                     sticker: getComputedStyle(document.getElementById('sticker')).display,
                     edition: document.getElementById('edition').textContent, car: !!document.getElementById('cartag'), sub: !!document.querySelector('#overlay .start .sub') }; }""")
        b2.close()
    print("screenshots:", tmp_path)
    assert got["rowOne"] and got["rowTwo"] and got["twoRows"] and got["subAbove"], got
    assert got["barInside"] and got["noHScroll"] and got["sticky"] == "sticky", got
    assert got["sticker"] == "none", got
    assert got["focus"] == "challengesbtn", got   # touch focuses nothing by itself; the tap on the tile did
    assert desk["barInside"] and desk["logoInside"] and desk["noHScroll"], desk
    assert desk["sticker"] == "none", desk         # the Hochrhein joke moved from the menu sticker to the Holzbrücke toast
    assert desk["edition"] == "Hochrhein Edition", desk
    assert desk["car"] is False and desk["sub"] is False, desk   # #2492: the subtitle tag and the car tag are gone
    assert errors == [] and errors2 == []


def test_loading_screen_runs_through_every_stage_then_steps_aside(server):
    """While the world is built, a centred box names each stage in turn (loading.js, in order); once the start screen is ready
    it is gone and the usual text slot shows again."""
    import json, re, subprocess
    stages = json.loads(subprocess.check_output(["node", "-e", "import('./loading.js').then(m => console.log(JSON.stringify(m.LOAD_STAGES)))"], text=True))
    with sync_playwright() as p:
        b = p.chromium.launch(args=ARGS)
        page = b.new_context(viewport={"width": 1280, "height": 720}, locale="en-US").new_page()
        seen, errors = [], []
        page.on("console", lambda m: seen.extend(re.findall(r"^Building the world: starting the (\w+) stage", m.text)))
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.route("**/data/terrain_*.mmh", lambda r: r.fulfill(status=404, body=""))
        page.goto(f"{server}/index.html")
        page.wait_for_function(READY, timeout=T)
        page.wait_for_function("() => !document.getElementById('overlay').classList.contains('loading')", timeout=T)
        box, slot = page.is_visible("#loadbox"), page.is_visible("#ovtext")
        b.close()
    assert seen == stages, seen
    assert not box and slot
    assert not errors, errors


def test_phone_menu_opens_scrolled_to_the_end_so_the_slot_shows_above_the_bar(server):
    """#1071: on a short phone screen the menu is taller than the viewport and the sticky bar covers the text slot.
    At scrollTop 0 the first tap scrolled the menu under the finger and was lost; the menu opens scrolled to the end."""
    with sync_playwright() as p:
        b, page, errors = boot(p, server, viewport=(390, 664), touch=True)
        got = page.evaluate("""() => { const o = document.getElementById('overlay'), text = document.getElementById('ovtext').getBoundingClientRect(),
            bar = document.querySelector('#overlay .bar').getBoundingClientRect();
            return { scrollable: o.scrollHeight > o.clientHeight, gap: o.scrollHeight - o.clientHeight - o.scrollTop, textBottom: text.bottom, barTop: bar.top }; }""")
        b.close()
    # #2492: the four-tile menu fits a 664 px phone without scrolling (scrollable stays allowed on shorter screens)
    assert got["gap"] <= 1, got                    # scrolled to the end, or nothing to scroll
    assert got["textBottom"] <= got["barTop"] + 1, got   # the mode text is not hidden behind the bar
    assert errors == []


@pytest.mark.parametrize("locale", ["en-US", "de-CH"])
def test_menu_bar_stays_under_the_loading_intro(server, locale):
    """#2288: the Intro stills (#attractstills.on) are position:absolute and cover the whole bar, but #timegroup (#2261)
    and the music switch's .sw-track are position:relative, so they painted above the stills instead of under them --
    1952, Zukunft and the music toggle stayed visible, and clickable, while the world was still loading."""
    with sync_playwright() as p:
        b = p.chromium.launch(args=ARGS)
        page = b.new_context(viewport={"width": 1920, "height": 1080}, locale=locale).new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.route("**/data/terrain_*.mmh", lambda r: r.fulfill(status=404, body=""))
        page.goto(f"{server}/index.html")
        try:
            page.wait_for_selector("#attractstills.on", timeout=15000)
        except PlaywrightTimeout:
            b.close()
            pytest.skip("the game stills never turned on in this environment (needs the Hochrhein world and a non-light GFX profile)")
        got = page.evaluate("""() => {
            const inBar = (x, y) => !!document.elementFromPoint(x, y)?.closest('#overlay .bar');
            const centre = sel => { const r = document.querySelector(sel).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
            return {
                tiles: inBar(...centre('#cruisebtn')),
                era: inBar(...centre('#erabtn')),
                future: inBar(...centre('#futurebtn')),
            };
        }""")
        b.close()
    assert got == {"tiles": False, "era": False, "future": False}, got
    assert errors == []


@pytest.mark.parametrize("locale", ["en-US", "de-CH"])
@pytest.mark.parametrize("viewport", [(1280, 720), (390, 844)])
def test_hover_text_slot_keeps_its_height(server, locale, viewport):
    """#2070: the hover/focus text above the bar used to switch height per button, so the bar jumped up and down as you
    moved across it. The slot now reserves the height of its tallest text (current language, current slot width), so
    hovering or focusing any bar button leaves #ovtext's height and the bar's top edge unchanged."""
    with sync_playwright() as p:
        b, page, errors = boot(p, server, viewport=viewport, locale=locale, flat=True)
        heights, bar_tops = [], []
        for btn_id in ALL_BUTTONS:
            if page.is_hidden(f"#{btn_id}"):
                continue
            page.hover(f"#{btn_id}")
            got = page.evaluate("""() => ({
                h: document.getElementById('ovtext').getBoundingClientRect().height,
                barTop: document.querySelector('#overlay .bar').getBoundingClientRect().top
            })""")
            heights.append(got["h"])
            bar_tops.append(got["barTop"])
        b.close()
    assert max(heights) - min(heights) < 0.5, heights
    assert max(bar_tops) - min(bar_tops) < 1, bar_tops
    assert errors == []
