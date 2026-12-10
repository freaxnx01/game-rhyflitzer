"""#564: the About dialog in tabs -- roles, keyboard, touch, footer always visible, Kicsi's ideas, the agent list.
Slow (Playwright): run in the foreground, only this file and test_about.py."""
from playwright.sync_api import sync_playwright

ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
READY = "() => window.__mm && window.__mm.sim && document.querySelector('#worldstatus')?.textContent"
IDS = ["people", "game", "credits", "sources", "built", "loading"]


def boot(p, server, locale="en-US", viewport=(1280, 720), touch=False):
    b = p.chromium.launch(args=ARGS)
    ctx = b.new_context(viewport={"width": viewport[0], "height": viewport[1]}, locale=locale, has_touch=touch)
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.route("**/data/terrain_*.mmh", lambda r: r.fulfill(status=404, body=""))
    page.route("**/data/world_hochrhein.json", lambda r: r.fulfill(status=404, body=""))
    page.goto(f"{server}/index.html")
    page.wait_for_function(READY, timeout=240000)
    return b, page, errors


def shown(page):
    return page.evaluate("() => [...document.querySelectorAll('#about [role=tabpanel]')].filter(p => !p.hidden).map(p => p.id)")


def test_tab_roles_and_first_tab_active_on_open(server):
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
        page.click("#aboutbtn")
        info = page.evaluate("""() => ({
          list: document.querySelector('#about [role=tablist]') !== null,
          tabs: [...document.querySelectorAll('#about [role=tab]')].map(t => [t.id, t.getAttribute('aria-selected'), t.tabIndex, t.getAttribute('aria-controls'), t.textContent.trim()]),
          labelled: [...document.querySelectorAll('#about [role=tabpanel]')].map(p => [p.id, p.getAttribute('aria-labelledby')]),
          dedicationAboveTabs: !!(document.querySelector('#aboutdedication').compareDocumentPosition(document.querySelector('#about [role=tablist]')) & Node.DOCUMENT_POSITION_FOLLOWING),
          tab: window.__mm.aboutTab() })""")
        open_panels = shown(page)
        b.close()
    assert info["list"] and info["dedicationAboveTabs"]
    assert info["tabs"] == [
        ["abouttab-people", "true", 0, "aboutpanel-people", "People"],
        ["abouttab-game", "false", -1, "aboutpanel-game", "The game"],
        ["abouttab-credits", "false", -1, "aboutpanel-credits", "Credits"],
        ["abouttab-sources", "false", -1, "aboutpanel-sources", "Data sources"],
        ["abouttab-built", "false", -1, "aboutpanel-built", "How it is built"],
        ["abouttab-loading", "false", -1, "aboutpanel-loading", "While loading"]], info["tabs"]
    assert info["labelled"] == [[f"aboutpanel-{i}", f"abouttab-{i}"] for i in IDS], info["labelled"]
    assert info["tab"] == "people" and open_panels == ["aboutpanel-people"], (info, open_panels)
    assert errors == []


def test_arrow_keys_home_end_and_the_game_never_sees_them(server):
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
        page.click("#aboutbtn")
        page.focus("#abouttab-people")
        seen = []
        for key in ["ArrowRight", "ArrowRight", "End", "ArrowRight", "ArrowLeft", "Home"]:
            page.keyboard.press(key)
            seen.append((page.evaluate("() => window.__mm.aboutTab()"), page.evaluate("() => document.activeElement.id")))
        page.keyboard.press("ArrowRight")
        page.keyboard.press("KeyW")
        held = page.evaluate("() => window.__mm.keysDown()")
        b.close()
    assert seen == [("game", "abouttab-game"), ("credits", "abouttab-credits"), ("loading", "abouttab-loading"),
                    ("people", "abouttab-people"), ("loading", "abouttab-loading"), ("people", "abouttab-people")], seen
    assert held == [], held
    assert errors == []


def test_click_and_tap_select_a_tab_and_show_only_its_panel(server):
    with sync_playwright() as p:
        b, page, errors = boot(p, server, touch=True)
        page.tap("#aboutbtn")
        page.tap("#abouttab-credits")
        after_tap = (page.evaluate("() => window.__mm.aboutTab()"), shown(page))
        page.click("#abouttab-built")
        after_click = (page.evaluate("() => window.__mm.aboutTab()"), shown(page))
        b.close()
    assert after_tap == ("credits", ["aboutpanel-credits"]), after_tap
    assert after_click == ("built", ["aboutpanel-built"]), after_click


def test_escape_still_goes_back_and_reopening_starts_on_the_first_tab(server):
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
        page.click("#aboutbtn")
        page.click("#abouttab-built")
        page.keyboard.press("Escape")
        closed = page.evaluate("() => ({ about: window.__mm.about(), overlay: !document.getElementById('overlay').hidden, focus: document.activeElement.id })")
        page.click("#aboutbtn")
        again = (page.evaluate("() => window.__mm.aboutTab()"), shown(page))
        b.close()
    assert closed == {"about": {"open": False, "from": "start"}, "overlay": True, "focus": "aboutbtn"}, closed
    assert again == ("people", ["aboutpanel-people"]), again


def test_footer_and_tabs_stay_in_view_on_every_tab_desktop_and_phone(server):
    with sync_playwright() as p:
        for viewport in [(1280, 720), (375, 740)]:
            b, page, errors = boot(p, server, viewport=viewport)
            page.click("#aboutbtn")
            for i in IDS:
                page.click(f"#abouttab-{i}")
                r = page.evaluate("""() => { const q = s => document.querySelector(s).getBoundingClientRect();
                  return { foot: [q('.ab-foot').top, q('.ab-foot').bottom], tabs: [q('[role=tablist]').top, q('[role=tablist]').bottom], vh: innerHeight,
                           side: [document.getElementById('about').scrollWidth, document.getElementById('about').clientWidth, document.documentElement.scrollWidth, innerWidth] }; }""")
                assert 0 <= r["tabs"][0] and r["tabs"][1] <= r["foot"][0] and r["foot"][1] <= r["vh"] + 1, (viewport, i, r)
                assert r["side"][0] <= r["side"][1] and r["side"][2] <= r["side"][3], (viewport, i, r)
            b.close()


def test_kicsis_ideas_and_the_agent_list(server):
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
        page.click("#aboutbtn")
        people = page.inner_text("#aboutpanel-people")
        page.click("#abouttab-built")
        built = page.inner_text("#aboutpanel-built")
        b.close()
    for word in ["Main tester and source of ideas", "Holzbrücke", "Robidogs", "poo piles", "many other ideas …"]:
        assert word in people, (word, people)
    for word in ["OpenCode", "GLM 5.3", "Claude Sonnet", "Claude Fable", "Claude Opus", "Claude Haiku", "Claude Design"]:
        assert word in built, (word, built)


def test_german_tabs_and_ideas(server):
    with sync_playwright() as p:
        b, page, errors = boot(p, server, locale="de-CH")
        page.click("#aboutbtn")
        labels = page.evaluate("() => [...document.querySelectorAll('#about [role=tab]')].map(t => t.textContent.trim())")
        people = page.inner_text("#aboutpanel-people")
        b.close()
    assert labels == ["Leute", "Das Spiel", "Credits", "Datenquellen", "So ist es gebaut", "Beim Laden"], labels
    assert "Robidogs" in people and "fliegende Häufchen" in people and "viele andere Ideen mehr …" in people, people


def test_loading_tab_lists_every_loading_line_and_follows_the_language(server):
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
        page.click("#aboutbtn")
        page.click("#abouttab-loading")
        en = page.evaluate("() => [...document.querySelectorAll('#aboutloadlist li')].map(li => li.textContent)")
        visible = page.is_visible("#aboutloadlist")
        page.evaluate("() => window.ggSetLang('de')")
        de = page.evaluate("() => [...document.querySelectorAll('#aboutloadlist li')].map(li => li.textContent)")
        tab = page.text_content("#abouttab-loading")
        b.close()
    assert visible
    assert len(en) == 13 and en[0] == "Fetching the map from OpenStreetMap …" and en[-1] == "Hanging up the sun, warming up the engine …", en
    assert len(de) == 13 and de[0] == "Karte bei OpenStreetMap abholen …" and de[2] == "Rhein einfüllen, Wiesen mähen …", de
    assert tab == "Beim Laden", tab
    assert not any("undefined" in l or l.startswith("load_") for l in en + de), (en, de)
    assert errors == []


def test_game_tab_groups_the_links_and_keeps_the_lead_readable(server):
    """The game tab is sectioned: a lead capped at a readable width, the three outward links in one .ab-links group,
    privacy and contact under their own headings; nothing overflows sideways on a phone or a wide window."""
    with sync_playwright() as p:
        for viewport, touch in [((2000, 800), False), ((390, 844), True)]:
            b, page, errors = boot(p, server, viewport=viewport, touch=touch)
            page.click("#aboutbtn")
            page.click("#abouttab-game")
            r = page.evaluate("""() => { const panel = document.getElementById('aboutpanel-game'), group = panel.querySelector('.ab-links');
              const link = k => panel.querySelector(`a[data-link="${k}"]`), panels = document.getElementById('aboutpanels');
              return { grouped: !!group && ['midtown', 'nfz', 'youtube'].every(k => group.contains(link(k))), privacyOutside: !!group && !group.contains(link('privacy')),
                       headings: [...panel.querySelectorAll('h2')].map(h => h.textContent.trim()), lead: panel.querySelector('.ab-lead').getBoundingClientRect().width,
                       contact: panel.querySelector('#aboutcontact').textContent, overflow: panels.scrollWidth - panels.clientWidth }; }""")
            b.close()
            assert r["grouped"] and r["privacyOutside"], (viewport, r)
            assert len(r["headings"]) >= 3 and all(r["headings"]), (viewport, r)
            assert r["overflow"] <= 0 and "@" in r["contact"], (viewport, r)
            if viewport[0] == 2000:
                assert r["lead"] < 900, (viewport, r)
            assert errors == []


def test_sources_tab_groups_by_country(server):
    """#1723: the Data sources tab lists the sources by country, links resolve, nothing overflows at phone width."""
    with sync_playwright() as p:
        b, page, errors = boot(p, server, viewport=(360, 740))
        page.click("#aboutbtn")
        page.click("#abouttab-sources")
        r = page.evaluate("""() => { const panel = document.getElementById('aboutpanel-sources');
          return { groups: [...panel.querySelectorAll('.ab-src-group h3')].map(h => h.textContent.replace(/\\s+/g, '')),
                   hrefs: [...panel.querySelectorAll('a[data-link]')].map(a => a.href),
                   overflow: panel.scrollWidth > panel.clientWidth }; }""")
        page.evaluate("() => window.ggSetLang('de')")
        de = page.evaluate("""() => ({ tab: document.getElementById('abouttab-sources').textContent.trim(),
          first: document.querySelector('#aboutpanel-sources .ab-src-group h3').textContent.replace(/\\s+/g, '') })""")
        b.close()
    assert r["groups"] == ["CHSwitzerland", "DEGermany", "INTCross-border"], r["groups"]
    assert len(r["hrefs"]) == 16 and all(h.startswith("https://") for h in r["hrefs"]), r["hrefs"]
    assert not r["overflow"], r
    assert de == {"tab": "Datenquellen", "first": "CHSchweiz"}, de
    assert errors == []
