"""#842: the settings dialog -- Sound (the effects bus) and Music (menu music on the start screen,
car radio in a run), each an on/off switch and a volume slider. Hand-traced layout like
tests/test_about.py: fast and deterministic. Slow (Playwright): run in the foreground."""
from playwright.sync_api import sync_playwright

ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
READY = "() => window.__mm && window.__mm.sim && document.querySelector('#worldstatus')?.textContent"


def boot(p, server, locale="en-US", viewport=(1280, 720), args=ARGS, query=""):
    b = p.chromium.launch(args=args)
    ctx = b.new_context(viewport={"width": viewport[0], "height": viewport[1]}, locale=locale)
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.route("**/data/terrain_*.mmh", lambda r: r.fulfill(status=404, body=""))
    page.route("**/data/world_hochrhein.json", lambda r: r.fulfill(status=404, body=""))
    page.goto(f"{server}/index.html{query}")
    page.wait_for_function(READY, timeout=240000)
    return b, page, errors


def set_range(page, sel, value):
    page.evaluate("([sel, v]) => { const r = document.querySelector(sel); r.value = String(v); r.dispatchEvent(new Event('input')); }", [sel, value])


def test_opens_from_start_and_esc_returns(server):
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
        assert page.inner_text("#settingsbtn") == "Settings"
        page.click("#settingsbtn")
        state = page.evaluate("() => window.__mm.settings()")
        visible = page.is_visible("#settings") and not page.is_visible("#overlay")
        title = page.inner_text("#settingstitle")
        page.keyboard.press("KeyW")
        held = page.evaluate("() => window.__mm.keysDown()")
        page.keyboard.press("Escape")
        after = page.evaluate("() => ({ settings: window.__mm.settings(), overlay: !document.getElementById('overlay').hidden, focus: document.activeElement.id })")
        b.close()
    assert state["open"] is True and state["from"] == "start", state
    assert state["sound"] == {"on": True, "vol": 10}, state          # a fresh browser starts unmuted at the old fixed level
    assert visible and title == "Settings"
    assert held == [], held                                          # game keys never reach the game behind the dialog
    assert after == {"settings": {"open": False, "from": "start", "sound": {"on": True, "vol": 10},
                                   "music": {"on": True, "menuOn": True, "vol": 6, "shuffle": True},
                                   "course": "turn", "gfx": "full"}, "overlay": True, "focus": "settingsbtn"}, after   # #1117: the race course, in turn on a fresh profile; #2146: full on a desktop browser
    assert errors == []


def test_m_and_the_dialog_share_the_sound_switch(server):
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
        page.keyboard.press("KeyM")                                  # dialog closed: M mutes the effects
        page.click("#settingsbtn")
        muted = page.evaluate("() => ({ checked: document.getElementById('setsound').getAttribute('aria-checked') })")
        page.click("#setsound")                                      # the switch turns the sound back on
        on = page.evaluate("() => window.__mm.settings().sound")
        set_range(page, "#setsoundvol", 4)
        slid = page.evaluate("() => ({ sound: window.__mm.settings().sound, pct: document.getElementById('setsoundpct').textContent, ls: { on: localStorage.getItem('mm.sound'), vol: localStorage.getItem('mm.soundVol') } })")
        page.reload()
        page.wait_for_function(READY, timeout=240000)
        kept = page.evaluate("() => window.__mm.settings().sound")   # D4: the sound level survives a reload
        b.close()
    assert muted == {"checked": "false"}, muted       # the dialog shows what M did
    assert on == {"on": True, "vol": 10}, on
    assert slid == {"sound": {"on": True, "vol": 4}, "pct": "Volume 40 %", "ls": {"on": "1", "vol": "4"}}, slid
    assert kept == {"on": True, "vol": 4}, kept
    assert errors == []


def test_m_mutes_only_the_effects_the_music_keeps_playing(server):
    """The headline of #842: M closes the effects bus only; the menu music keeps flowing to the hub. The taps are
    real, not state: one AnalyserNode on the hub (graph().master, where the radio routes its <audio> elements) and
    the effects bus gain (ac.master, what M zeroes). playing.menu stays true even if the radio were rewired into
    the effects bus -- only the taps would notice the music going silent with it."""
    tap = """async () => {
      const g = window.__mm.sfxGraph();
      if (!window.__tap) {
        const a = g.ac.createAnalyser(); a.fftSize = 2048; g.master.connect(a); window.__tap = a;
      }
      const peak = (an) => { const d = new Float32Array(an.fftSize); an.getFloatTimeDomainData(d);
        return d.reduce((p, v) => Math.max(p, Math.abs(v)), 0); };
      let hub = 0;
      for (let i = 0; i < 12; i++) { await new Promise(r => setTimeout(r, 120)); hub = Math.max(hub, peak(window.__tap)); }
      return { distinct: g.master !== g.ac.master, effGain: g.ac.master.gain.value, hub,
               muted: window.__mm.audio().muted, music: window.__mm.radio().playing.menu };
    }"""
    with sync_playwright() as p:
        b, page, errors = boot(p, server, args=ARGS + ["--autoplay-policy=no-user-gesture-required"])
        page.keyboard.press("Shift")                                 # any first input arms the menu music (#735)
        page.wait_for_function("() => window.__mm.radio().playing.menu", timeout=120000)
        before = page.evaluate(tap)
        page.keyboard.press("KeyM")
        after = page.evaluate(tap)
        b.close()
    assert before["distinct"] is True and before["effGain"] == 1, before   # the hub and the effects bus are two nodes, the bus open
    assert before["hub"] > 1e-3, before                            # the music really flows through the hub
    assert after["effGain"] == 0 and after["muted"] is True, after  # M closed the effects bus
    assert after["music"] is True, after                           # ...and the music element keeps playing
    assert after["hub"] > 1e-3, after                               # its samples still reach the hub past the closed bus
    assert errors == []


def test_music_row_is_the_menu_music_on_the_start_screen(server):
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
        page.click("#settingsbtn")
        caption = page.inner_text("#setmusiccap")
        page.click("#setmusic")                                      # the Music switch is the menu music here (D3, key 5's rule)
        off = page.evaluate("() => ({ music: window.__mm.radio().menuOn, sw: document.getElementById('setmusic').getAttribute('aria-checked') })")
        page.keyboard.press("Escape")
        page.keyboard.press("Digit5")                                # with the dialog closed, 5 flips the same switch
        page.click("#settingsbtn")
        back = page.evaluate("() => ({ checked: document.getElementById('setmusic').getAttribute('aria-checked') })")
        set_range(page, "#setmusicvol", 3)
        vol = page.evaluate("() => ({ vol: window.__mm.radio().vol, pct: document.getElementById('setmusicpct').textContent, ls: localStorage.getItem('mm.radioVol') })")
        b.close()
    assert caption == "Menu music", caption
    assert off == {"music": False, "sw": "false"}, off
    assert back == {"checked": "true"}, back
    assert vol == {"vol": 3, "pct": "Volume 30 %", "ls": "3"}, vol
    assert errors == []



def test_shuffle_is_on_by_default_and_the_switch_keeps_the_track(server):
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
        first = page.evaluate("() => window.__mm.radio()")
        page.click("#settingsbtn")
        sw_on = page.get_attribute("#setshuffle", "aria-checked")
        page.click("#setshuffle")
        off = page.evaluate("() => ({ r: window.__mm.radio(), sw: document.getElementById('setshuffle').getAttribute('aria-checked'), ls: localStorage.getItem('mm.radioShuffle') })")
        page.reload()
        page.wait_for_function(READY, timeout=240000)
        reloaded = page.evaluate("() => window.__mm.radio()")
        b.close()
    assert first["shuffle"] is True and first["order"][0] == first["track"], first
    assert sorted(first["order"]) == list(range(len(first["order"]))), first
    assert sw_on == "true"
    assert off["sw"] == "false" and off["ls"] == "0" and off["r"]["shuffle"] is False, off
    assert off["r"]["track"] == first["track"] and off["r"]["order"] == sorted(off["r"]["order"]), off   # the current track plays on, the list is back in order
    assert reloaded["shuffle"] is False and reloaded["track"] == 0 and reloaded["order"] == sorted(reloaded["order"]), reloaded
    assert errors == []


def test_station_list_picks_any_station_and_keeps_it(server):
    with sync_playwright() as p:
        b, page, errors = boot(p, server, locale="de-CH")
        page.click("#settingsbtn")
        opts = page.evaluate("() => [...document.querySelectorAll('#setstation option')].map(o => [o.value, o.textContent])")
        first = page.input_value("#setstation")
        page.select_option("#setstation", "rock")
        rock = page.evaluate("() => ({ r: window.__mm.radio(), ls: localStorage.getItem('mm.radioStation') })")
        rock_tracks = page.evaluate("() => import('./radio.js').then(m => [...m.FM.rock.tracks])")
        page.select_option("#setstation", "argovia")
        argovia = page.evaluate("() => window.__mm.radio()")
        page.reload()
        page.wait_for_function(READY, timeout=240000)
        page.click("#settingsbtn")
        reloaded = (page.input_value("#setstation"), page.evaluate("() => window.__mm.radio().station"))
        b.close()
    assert opts == [["mix", "Rhyflitzer FM Mix"], ["rock", "Rhyflitzer FM Rock"], ["cruise", "Rhyflitzer FM Cruise"],
                    ["srf3", "SRF 3 live"], ["argovia", "Radio Argovia"]], opts
    assert first == "mix"
    assert rock["ls"] == "rock" and rock["r"]["station"] == rock["r"]["fm"] == "rock", rock
    assert sorted(rock["r"]["order"]) == rock_tracks and len(rock_tracks) < 15, (rock, rock_tracks)   # the order is the rock station's tracks, not the mix
    assert argovia["station"] == "argovia" and argovia["fm"] == "rock", argovia   # a live station keeps the last FM one
    assert reloaded == ("argovia", "argovia"), reloaded
    assert errors == []


def test_hints_switch_and_reset(server):
    """#1090: Display carries the hints switch and "Reset seen hints" -- the switch writes mm.hintsOn,
    the button drops the whole seen store."""
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
        page.evaluate("() => localStorage.setItem('mm.hints', '{\"heli\":{\"shown\":1,\"seen\":true}}')")
        page.reload(); page.wait_for_function(READY, timeout=240000); page.click("#settingsbtn")
        first = page.evaluate("() => window.__mm.hints()")
        page.click("#sethints"); page.click("#sethintsreset")
        after = page.evaluate("() => [window.__mm.hints(), localStorage.getItem('mm.hintsOn'), localStorage.getItem('mm.hints')]")
        b.close()
    assert first["on"] is True and first["store"]["heli"]["seen"] is True, first
    assert after[0]["on"] is False and after[0]["store"] == {} and after[1:] == ["0", None], after
    assert errors == []


def test_hints_row_shows_on_touch(server):
    """#1090: unlike the key bar, the hints rows stay on a phone -- the card is tappable there."""
    with sync_playwright() as p:
        b = p.chromium.launch(args=ARGS)
        page = b.new_context(viewport={"width": 390, "height": 844}, has_touch=True).new_page()
        for r in ("**/data/terrain_*.mmh", "**/data/world_hochrhein.json"): page.route(r, lambda x: x.fulfill(status=404, body=""))
        page.goto(f"{server}/index.html"); page.wait_for_function(READY, timeout=240000); page.tap("#settingsbtn")
        vis = [page.is_visible(s) for s in ("#sethints", "#sethintsreset", "#setkeybar")]; b.close()
    assert vis == [True, True, False], vis


def start_race(page):
    page.click("#startbtn")
    page.wait_for_function("() => window.__mm.pause().state === 'armed' || window.__mm.pause().state === 'racing'", timeout=120000)


def test_debug_switch_in_settings_follows_the_key_and_the_query(server):
    """#2199: a switch in Display, after Hints, so a touch device (no keyboard, no address bar in the
    installed app) can open the debug panel too -- same mechanics as the key bar's switch (#setkeybar)."""
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
        page.click("#settingsbtn")
        before = page.get_attribute("#setdebug", "aria-checked")
        page.click("#setdebug")
        on = page.evaluate("() => ({ debug: window.__mm.debug().on, sw: document.getElementById('setdebug').getAttribute('aria-checked') })")
        page.keyboard.press("Escape")
        shown = page.is_visible("#debug")
        page.click("#settingsbtn")
        page.click("#setdebug")
        off = page.evaluate("() => ({ debug: window.__mm.debug().on, sw: document.getElementById('setdebug').getAttribute('aria-checked') })")
        b.close()
    assert before == "false", before
    assert on == {"debug": True, "sw": "true"}, on
    assert shown is True, shown
    assert off == {"debug": False, "sw": "false"}, off
    assert errors == []


def test_debug_switch_shows_on_when_the_panel_was_opened_by_the_query(server):
    with sync_playwright() as p:
        b = p.chromium.launch(args=ARGS)
        page = b.new_page(viewport={"width": 1280, "height": 720})
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.route("**/data/terrain_*.mmh", lambda r: r.fulfill(status=404, body=""))
        page.route("**/data/world_hochrhein.json", lambda r: r.fulfill(status=404, body=""))
        page.goto(f"{server}/index.html?debug=1")
        page.wait_for_function(READY, timeout=240000)
        page.click("#settingsbtn")
        checked = page.get_attribute("#setdebug", "aria-checked")
        b.close()
    assert checked == "true", checked
    assert errors == []


def test_opens_from_the_pause_menu_and_back_returns_there(server):
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
        start_race(page)
        page.keyboard.press("Escape")
        page.wait_for_function("() => window.__mm.pause().on", timeout=60000)
        page.click("#pausesettings")
        opened = page.evaluate("() => ({ settings: window.__mm.settings(), pause: !document.getElementById('pause').hidden, caption: document.getElementById('setmusiccap').textContent, sound: window.__mm.settings().sound })")
        page.keyboard.press("Escape")
        after = page.evaluate("() => ({ settings: window.__mm.settings().open, pauseShown: !document.getElementById('pause').hidden, paused: window.__mm.pause().on, focus: document.activeElement.id })")
        b.close()
    assert opened["settings"]["open"] is True and opened["settings"]["from"] == "pause", opened
    assert opened["pause"] is False, opened
    assert opened["caption"] == "Car radio", opened                  # in a run the Music row is the car radio
    assert opened["settings"]["music"]["on"] is True, opened
    assert after == {"settings": False, "pauseShown": True, "paused": True, "focus": "pausesettings"}, after   # Esc goes back, it does not resume
    assert errors == []


def test_season_choice_applies_after_the_reload(server):
    """#2581: the season row. ?season=winter pins the first world, so the test does not depend on today's date."""
    row = """() => ({ value: document.getElementById('setseason').value,
      labels: [...document.querySelectorAll('#setseason option')].map(o => o.textContent),
      reload: !document.getElementById('setseasonreload').hidden, stored: localStorage.getItem('mm.season') })"""
    with sync_playwright() as p:
        b, page, errors = boot(p, server, query="?season=winter&snow=1&advent=0")
        page.click("#settingsbtn")
        first = page.evaluate(row)
        page.select_option("#setseason", "winter")
        same = page.evaluate(row)
        page.select_option("#setseason", "green")
        changed = page.evaluate(row)
        page.evaluate("() => window.ggSetLang('de')")
        german = page.evaluate(row)
        page.click("#setseasonreload")
        page.wait_for_function("() => window.__mm && window.__mm.season === 'green'", timeout=240000)   # the old page says winter
        page.wait_for_function(READY, timeout=240000)
        after = page.evaluate("() => ({ snow: window.__mm.snow, search: location.search })")
        page.click("#settingsbtn")
        kept = page.evaluate(row)
        b.close()
    assert first["value"] == "auto" and first["stored"] is None, first
    assert first["labels"] == ["Automatic", "Summer", "Autumn", "Winter"], first
    assert same["stored"] == "winter" and same["reload"] is False, same      # winter is what is running
    assert changed["stored"] == "green" and changed["reload"] is True, changed
    assert german["value"] == "green" and german["labels"] == ["Automatisch", "Sommer", "Herbst", "Winter"], german
    assert after == {"snow": False, "search": "?advent=0"}, after            # the old link's season and snow are gone
    assert kept["value"] == "green" and kept["reload"] is False, kept
    assert errors == []


def test_dropdown_entries_are_readable(server):
    """The open list of a settings dropdown is dark (color-scheme: dark): its entries need light text, not the button's ink."""
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
        page.click("#settingsbtn")
        colors = page.evaluate("""() => [...document.querySelectorAll('#settings select.btn option')].map(o => {
          const s = getComputedStyle(o); return { id: o.parentElement.id, color: s.color, bg: s.backgroundColor } })""")
        b.close()
    assert colors, "no dropdown entries found"
    for c in colors:
        assert c["color"] == "rgb(245, 239, 224)" and c["bg"] == "rgb(20, 23, 29)", c   # --cream on --ink
    assert errors == []
