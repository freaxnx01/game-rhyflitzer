"""#346: the Sunset Steel start screen and the Worlds dialog. One file, fast: no race is driven except via finishNow.
Slow (Playwright): run in the foreground."""
import pytest
from playwright.sync_api import sync_playwright
from playwright.sync_api import TimeoutError as PlaywrightTimeout

from conftest import start_ready

ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
READY = start_ready()
T = 240000
BAR = ["cruisebtn", "startbtn", "blitzbtn", "huntbtn", "viewbtn", "tutorialbtn", "erabtn", "futurebtn", "deliverybtn", "carbtn", "mpbtn"]   # #107 Delivery before Choose car; #1969 the two time trips share the #timegroup after the tutorial
SECONDARY = ["worldbtn", "stylebtn2", "aboutbtn", "settingsbtn", "musicbtn", "reloadbtn"]   # #735 Music, #842 Settings between About and Music, #1076 Reload (hidden on the website)


def boot(p, server, viewport=(1280, 720), touch=False, query="", locale="en-US"):
    b = p.chromium.launch(args=ARGS)
    ctx = b.new_context(viewport={"width": viewport[0], "height": viewport[1]}, has_touch=touch, locale=locale)
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.route("**/data/terrain_*.mmh", lambda r: r.fulfill(status=404, body=""))
    page.goto(f"{server}/index.html{query}")
    page.wait_for_function(READY, timeout=T)
    return b, page, errors


def ids(page, sel):
    return page.evaluate(f"() => [...document.querySelectorAll('{sel}')].map(e => e.id)")


def test_bar_order_focus_order_and_enter_starts(server):
    """The steel bar is 7 + the time travel pair + 2 buttons in wireframe order (#107 added Delivery; #1969 the pair sits in #timegroup), Tab walks it, Enter on the focused button starts."""
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
        bar = ids(page, "#overlay .bar .row:not(.secondary) > button")
        secondary = ids(page, "#overlay .bar .row.secondary > button")
        first = page.evaluate("() => document.activeElement.id")
        order = []
        for _ in range(10):
            page.keyboard.press("Tab")
            order.append(page.evaluate("() => document.activeElement.id"))
        page.focus("#startbtn")
        page.keyboard.press("Enter")
        page.wait_for_function("() => document.querySelector('#overlay').hidden", timeout=T)
        b.close()
    assert bar == BAR, bar
    assert secondary == SECONDARY, secondary
    assert first == "cruisebtn"
    assert order == ["startbtn", "blitzbtn", "huntbtn", "viewbtn", "tutorialbtn", "erabtn", "futurebtn", "deliverybtn", "carbtn", "mpbtn"], order
    assert errors == []


def test_mode_text_follows_focus_and_remembers_the_last_mode(server):
    """One slot, three modes: hover and focus swap the text, blur reverts to the focused or last played mode."""
    with sync_playwright() as p:
        b, page, errors = boot(p, server, query="?mode=trial")   # #551: a trial stays the default here
        trial = page.text_content("#ovtext")
        page.hover("#blitzbtn")
        blitz = page.text_content("#ovtext")
        page.mouse.move(5, 5)
        back = page.text_content("#ovtext")
        page.focus("#huntbtn")
        hunt = page.text_content("#ovtext")
        page.focus("#carbtn")
        after_car = page.text_content("#ovtext")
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
    assert "No clock" in after_car                  # 4 CAR has no mode text of its own, so the slot falls back to the last played mode -- nothing stored, so cruise (#551)
    assert live == "polite"
    assert stored == "blitz"
    assert default["mode"] == "blitz" and "90 seconds" in default["text"], default
    assert errors == []


def test_result_view_sits_in_the_slot_and_start_reads_again(server):
    """After a race the result renders inside the slot, the played mode's button reads Again, the HUD stays hidden."""
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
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
    """Rows select (no reload), arrows move the selection, Esc goes back to #worldbtn, DRIVE HERE reloads."""
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
        page.click("#worldbtn")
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
        page.click("#worldbtn")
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
    assert closed == {"dialog": True, "overlay": False, "focus": "worldbtn"}, closed
    assert errors == []


def test_phone_layout_and_screenshots(server, tmp_path):
    """390x844 coarse pointer: 2x2 primary grid, WORLD + YouTube fill one row, sticky bar, no sticker, nothing focused.
    Hochrhein shows no sticker on the desktop either: its line is the Holzbrücke toast in the game now."""
    with sync_playwright() as p:
        b, page, errors = boot(p, server, viewport=(390, 844), touch=True)
        got = page.evaluate("""() => { const r = (i) => document.getElementById(i).getBoundingClientRect();
            const s = r('startbtn'), bl = r('blitzbtn'), h = r('huntbtn'), w = r('worldbtn'), yt = r('ytbtn'), bar = document.querySelector('#overlay .bar').getBoundingClientRect();
            return { sameRow: Math.abs(s.top - bl.top) < 2, below: h.top > s.bottom - 1, worldFull: Math.abs(w.top - yt.top) < 2 && w.width + yt.width > innerWidth * 0.8,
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
    assert got["sameRow"] and got["below"] and got["worldFull"], got
    assert got["barInside"] and got["noHScroll"] and got["sticky"] == "sticky", got
    assert got["sticker"] == "none", got
    assert got["focus"] == "body", got            # touch: nothing focused, the slot shows the last mode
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
    assert got["scrollable"], got                  # the screen is short enough to need the fix
    assert got["gap"] <= 1, got                    # scrolled to the end
    assert got["textBottom"] <= got["barTop"] + 1, got   # the mode text is not hidden behind the bar
    assert errors == []


def test_youtube_link_sits_in_the_bar_without_making_the_phone_bar_taller(server):
    """The freax.games YouTube channel is one tap from the start menu (the NFZ article names only rhyflitzer.ch). On a phone it
    shares the World row, so the sticky bar keeps its height and #1071's scrolled-to-the-end menu still shows the slot."""
    probe = """() => { const a = document.getElementById('ytbtn'), r = a.getBoundingClientRect(), w = document.getElementById('worldbtn').getBoundingClientRect(),
        s = document.querySelector('#overlay .bar .row.secondary').getBoundingClientRect(), t = document.getElementById('ovtext').getBoundingClientRect(),
        bar = document.querySelector('#overlay .bar').getBoundingClientRect();
        return { inBar: !!a.closest('#overlay .bar .row.secondary'), href: a.href, target: a.target, rel: a.rel, title: a.title, w: r.width, h: r.height,
            sameRowAsWorld: Math.abs(r.top - w.top) < 1, secH: s.height, textBottom: t.bottom, barTop: bar.top, right: r.right, vw: innerWidth }; }"""
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
        desk = page.evaluate(probe)
        b.close()
        b, page, errors2 = boot(p, server, viewport=(390, 664), touch=True)
        phone = page.evaluate(probe)
        b.close()
    assert desk["inBar"] and desk["href"] == "https://www.youtube.com/@freax-games", desk
    assert desk["target"] == "_blank" and "noopener" in desk["rel"] and desk["title"], desk
    assert desk["w"] > 0 and desk["h"] > 0, desk
    assert phone["sameRowAsWorld"] and phone["right"] <= phone["vw"], phone
    assert phone["secH"] <= 88, phone                     # two rows, as before the link
    assert phone["textBottom"] <= phone["barTop"] + 1, phone
    assert errors == [] and errors2 == []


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
                era: inBar(...centre('#erabtn')),
                future: inBar(...centre('#futurebtn')),
                music: inBar(...centre('#musicbtn .sw-track')),
            };
        }""")
        b.close()
    assert got == {"era": False, "future": False, "music": False}, got
    assert errors == []


@pytest.mark.parametrize("locale", ["en-US", "de-CH"])
def test_timegroup_pair_shares_the_first_rows_baseline(server, locale):
    """#2261: the ZEITREISE/Time travel label above #timegroup used to grow the pair taller than the other first-row
    buttons, so the row's shared cross size grew with it and 1952/Future hung ~20px below HERUMFAHREN and friends.
    #2288 then dropped the visible label outright, so there is nothing left to float above the pair and push it down;
    1952 and Future's bottom edge still matches the row's other buttons, and the group keeps an accessible name."""
    with sync_playwright() as p:
        b, page, errors = boot(p, server, viewport=(1920, 1080), locale=locale)
        got = page.evaluate("""() => {
            const cruise = document.getElementById('cruisebtn').getBoundingClientRect().bottom;
            const pair = [...document.querySelectorAll('#timegroup .btn')].map(el => el.getBoundingClientRect().bottom);
            return { cruise, pair, timelblGone: document.getElementById('timelbl') === null, ariaLabel: document.getElementById('timegroup').getAttribute('aria-label') };
        }""")
        b.close()
    assert all(abs(bottom - got["cruise"]) < 1 for bottom in got["pair"]), got
    assert got["timelblGone"], got                  # #2288: the visible label is gone
    expected = "Zeitreise" if locale == "de-CH" else "Time travel"
    assert got["ariaLabel"] == expected, got        # ...but screen readers still get an accessible name
    assert errors == []


@pytest.mark.parametrize("locale", ["en-US", "de-CH"])
@pytest.mark.parametrize("viewport", [(1280, 720), (390, 844)])
def test_hover_text_slot_keeps_its_height(server, locale, viewport):
    """#2070: the hover/focus text above the bar used to switch height per button, so the bar jumped up and down as you
    moved across it. The slot now reserves the height of its tallest text (current language, current slot width), so
    hovering or focusing any bar button leaves #ovtext's height and the bar's top edge unchanged."""
    with sync_playwright() as p:
        b, page, errors = boot(p, server, viewport=viewport, locale=locale)
        heights, bar_tops = [], []
        for btn_id in BAR:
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
