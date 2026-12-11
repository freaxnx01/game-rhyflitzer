"""#842: the settings dialog -- Sound (the effects bus) and Music (menu music on the start screen,
car radio in a run), each an on/off switch and a volume slider. Hand-traced layout like
tests/test_about.py: fast and deterministic. Slow (Playwright): run in the foreground."""
from playwright.sync_api import sync_playwright

ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
READY = "() => window.__mm && window.__mm.sim && document.querySelector('#worldstatus')?.textContent"


def boot(p, server, locale="en-US", viewport=(1280, 720), args=ARGS):
    b = p.chromium.launch(args=args)
    ctx = b.new_context(viewport={"width": viewport[0], "height": viewport[1]}, locale=locale)
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.route("**/data/terrain_*.mmh", lambda r: r.fulfill(status=404, body=""))
    page.route("**/data/world_hochrhein.json", lambda r: r.fulfill(status=404, body=""))
    page.goto(f"{server}/index.html")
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
    assert state["sound"] == {"on": True, "engine": 10, "fx": 10}, state   # a fresh browser starts unmuted at the old fixed level
    assert visible and title == "Settings"
    assert held == [], held                                          # game keys never reach the game behind the dialog
    assert after == {"settings": {"open": False, "from": "start", "sound": {"on": True, "engine": 10, "fx": 10},
                                   "music": {"on": True, "menuOn": True, "vol": 6, "shuffle": True},
                                   "course": "turn", "gfx": "high", "lang": "en", "mouse": 5},
                     "overlay": True, "focus": "settingsbtn"}, after   # #1117: the race course, in turn on a fresh profile; #546: full quality, the browser's language, today's mouse speed
    assert errors == []


def test_m_and_the_dialog_share_the_sound_switch(server):
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
        page.keyboard.press("KeyM")                                  # dialog closed: M mutes the effects
        page.click("#settingsbtn")
        muted = page.evaluate("() => ({ checked: document.getElementById('setsound').getAttribute('aria-checked') })")
        page.click("#setsound")                                      # the switch turns the sound back on
        on = page.evaluate("() => window.__mm.settings().sound")
        set_range(page, "#setfxvol", 4)
        slid = page.evaluate("() => ({ sound: window.__mm.settings().sound, pct: document.getElementById('setfxpct').textContent, ls: { on: localStorage.getItem('mm.sound'), fx: localStorage.getItem('mm.fxVol') } })")
        page.reload()
        page.wait_for_function(READY, timeout=240000)
        kept = page.evaluate("() => window.__mm.settings().sound")   # D4: the sound level survives a reload
        b.close()
    assert muted == {"checked": "false"}, muted       # the dialog shows what M did
    assert on == {"on": True, "engine": 10, "fx": 10}, on
    assert slid == {"sound": {"on": True, "engine": 10, "fx": 4}, "pct": "Volume 40 %", "ls": {"on": "1", "fx": "4"}}, slid
    assert kept == {"on": True, "engine": 10, "fx": 4}, kept
    assert errors == []


def test_engine_and_effects_have_their_own_levels(server):
    """#546: the Sound row keeps the switch M flips; its one slider became two, each with its own bus."""
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
        page.click("#settingsbtn")
        set_range(page, "#setenginevol", 3)
        set_range(page, "#setfxvol", 8)
        got = page.evaluate("""async () => { const g = window.__mm.sfxGraph().ac;
          await new Promise(r => setTimeout(r, 400));   // applySound ramps with setTargetAtTime (0.02 s); read the settled gain
          return { sound: window.__mm.settings().sound, engine: g.engineBus.gain.value, fx: g.fxBus.gain.value,
          pct: [document.getElementById('setenginepct').textContent, document.getElementById('setfxpct').textContent],
          ls: [localStorage.getItem('mm.engineVol'), localStorage.getItem('mm.fxVol')] }; }""")
        page.reload(); page.wait_for_function(READY, timeout=240000)
        kept = page.evaluate("() => window.__mm.settings().sound")
        b.close()
    assert got["sound"] == {"on": True, "engine": 3, "fx": 8}, got
    assert abs(got["engine"] - 0.09) < 0.02 and abs(got["fx"] - 0.64) < 0.02, got   # setTargetAtTime: allow the ramp
    assert got["pct"] == ["Volume 30 %", "Volume 80 %"] and got["ls"] == ["3", "8"], got
    assert kept == {"on": True, "engine": 3, "fx": 8}, kept
    assert errors == []


def test_old_sound_level_seeds_both_new_levels(server):
    """#546: a profile from before the split has no mm.engineVol / mm.fxVol -- both start at the level it had."""
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
        page.evaluate("() => { localStorage.setItem('mm.soundVol', '4'); localStorage.removeItem('mm.engineVol'); localStorage.removeItem('mm.fxVol'); }")
        page.reload(); page.wait_for_function(READY, timeout=240000)
        s = page.evaluate("() => window.__mm.settings().sound")
        b.close()
    assert s == {"on": True, "engine": 4, "fx": 4}, s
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
        off = page.evaluate("() => ({ btn: document.getElementById('musicbtn').getAttribute('aria-checked'), music: window.__mm.radio().menuOn, sw: document.getElementById('setmusic').getAttribute('aria-checked') })")
        page.keyboard.press("Escape")
        page.keyboard.press("Digit5")                                # with the dialog closed, 5 flips the same switch
        page.click("#settingsbtn")
        back = page.evaluate("() => ({ checked: document.getElementById('setmusic').getAttribute('aria-checked') })")
        set_range(page, "#setmusicvol", 3)
        vol = page.evaluate("() => ({ vol: window.__mm.radio().vol, pct: document.getElementById('setmusicpct').textContent, ls: localStorage.getItem('mm.radioVol') })")
        b.close()
    assert caption == "Menu music", caption
    assert off == {"btn": "false", "music": False, "sw": "false"}, off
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


def test_quality_low_caps_the_renderer_and_survives_reload(server):
    """#546: Quality is a cap over the style -- High is today's rendering, Low cuts resolution, shadows and view distance."""
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
        before = page.evaluate("() => window.__mm.gfx()")
        page.click("#settingsbtn")
        page.select_option("#setstyle", "smooth")
        page.select_option("#setquality", "low")
        low = page.evaluate("() => window.__mm.gfx()")
        page.select_option("#setquality", "medium")
        med = page.evaluate("() => window.__mm.gfx()")
        page.select_option("#setquality", "low")
        page.reload(); page.wait_for_function(READY, timeout=240000)
        kept = page.evaluate("() => ({ gfx: window.__mm.gfx(), ls: localStorage.getItem('mm.gfx') })")
        b.close()
    assert before["tier"] == "high" and before["far"] == 4200, before
    assert low["style"] == "smooth" and low["far"] == 1500 and low["shadows"] is False and low["pixel"] <= 0.75, low
    assert med["far"] == 2500 and med["shadows"] is True and med["shadowMap"] == 1024 and med["pixel"] <= 1, med
    assert kept["gfx"]["tier"] == "low" and kept["gfx"]["far"] == 1500 and kept["ls"] == "low", kept
    assert errors == []


def test_t_key_and_style_select_agree(server):
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
        page.keyboard.press("KeyT")
        page.click("#settingsbtn")
        shown = page.eval_on_selector("#setstyle", "s => s.value")
        b.close()
    assert shown == "smooth", shown
    assert errors == []


def test_low_quality_keeps_shadows_off_after_the_cave(server):
    """#546: leaving the cave restores the style's shadows -- on Low there are none to restore."""
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
        page.evaluate("() => { window.__mm.setStyle('smooth'); window.__mm.setQuality('low'); window.__mm.setCave(true); window.__mm.setCave(false); }")
        g = page.evaluate("() => window.__mm.gfx()")
        b.close()
    assert g["shadows"] is False and g["far"] == 1500, g
    assert errors == []


def test_language_select_switches_the_dialog(server):
    """#546: the Language row calls ggSetLang, and the dialog relabels itself at once -- no reload."""
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
        page.click("#settingsbtn")
        page.select_option("#setlang", "de")
        got = page.evaluate("() => ({ title: document.getElementById('settingstitle').textContent, lang: window.GG_LANG, ls: localStorage.getItem('gg-lang'), sel: document.getElementById('setlang').value })")
        b.close()
    assert got == {"title": "Einstellungen", "lang": "de", "ls": "de", "sel": "de"}, got
    assert errors == []


def test_controls_list_shows_car_and_foot_keys(server):
    """#546: the Controls list is built from controls.js, it never restates a key."""
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
        page.click("#settingsbtn")
        car = page.inner_text("#setkeyscar")
        foot = page.inner_text("#setkeysfoot")
        b.close()
    assert "N" in car and "F1" in car, car       # nitro and all keys, from controls.js barEntries('car')
    assert foot.strip() != "", foot
    assert errors == []


def test_mouse_sensitivity_scales_foot_look_and_persists(server):
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
        page.click("#settingsbtn")
        set_range(page, "#setmouse", 10)
        got = page.evaluate("() => ({ s: window.__mm.settings().mouse, ls: localStorage.getItem('mm.mouseSens') })")
        page.reload(); page.wait_for_function(READY, timeout=240000)
        kept = page.evaluate("() => window.__mm.settings().mouse")
        b.close()
    assert got == {"s": 10, "ls": "10"} and kept == 10, (got, kept)
    assert errors == []


def test_controls_hidden_on_touch(server):
    """#546: the key list and the mouse slider say nothing on a phone -- hidden there, like the key bar."""
    with sync_playwright() as p:
        b = p.chromium.launch(args=ARGS)
        page = b.new_context(viewport={"width": 390, "height": 844}, has_touch=True).new_page()
        for r in ("**/data/terrain_*.mmh", "**/data/world_hochrhein.json"): page.route(r, lambda x: x.fulfill(status=404, body=""))
        page.goto(f"{server}/index.html")
        page.wait_for_function(READY, timeout=240000)
        page.tap("#settingsbtn")
        shown = page.evaluate("() => ({ mouse: !!document.getElementById('setmouserow').offsetParent, keys: !!document.getElementById('setkeysrow').offsetParent })")
        b.close()
    assert shown == {"mouse": False, "keys": False}, shown
