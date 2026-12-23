"""#735: the car radio and the menu music in a real browser. Hand layout (terrain and world blocked), autoplay allowed.
The SRF 3 stream is never reached: hermetic_api aborts *.srg-ssr.ch, and the stub tests answer it with a local mp3.
#841: the menu-music tests also run one load without the autoplay flag (blocked: silent until the first key).
#856: over CDP (PW_CDP_ENDPOINT) the launch flag does not apply: open_game presses Shift once, the load-start test is skipped.
Slow (Playwright): run in the foreground."""
from pathlib import Path

import pytest
from conftest import GPU
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).parents[1]
MMH_ROUTE = "**/data/terrain_hochrhein.mmh"
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required"]
SRF = "https://stream.srg-ssr.ch/srgssr/srf3/mp3/128"
STUB_MP3 = (ROOT / "assets/music/california-snares-and-synths.mp3").read_bytes()
T = 120000


def over_cdp():
    """#856: with PW_CDP_ENDPOINT the browser is connected over CDP, so the launch flags in ARGS (autoplay policy) never apply."""
    return GPU["endpoint"] is not None


def stub_srf(page, hits):
    def answer(route):
        hits.append(route.request.url)
        route.fulfill(status=200, headers={"Access-Control-Allow-Origin": "*", "Content-Type": "audio/mpeg"}, body=STUB_MP3)
    page.route(SRF, answer)


def open_game(p, server, srf_hits=None, touch=False, menu_music=False):
    b = p.chromium.launch(args=ARGS)
    ctx = b.new_context(viewport={"width": 390, "height": 844} if touch else {"width": 1280, "height": 720}, has_touch=touch)
    page = ctx.new_page()
    errors, music = [], []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("request", lambda r: music.append(r.url) if "/assets/music/" in r.url else None)
    page.route(MMH_ROUTE, lambda r: r.fulfill(status=404, body=""))
    page.route("**/data/world_hochrhein.json", lambda r: r.fulfill(status=404, body=""))
    if srf_hits is not None:
        stub_srf(page, srf_hits)
    # these tests step through the list in order (8 goes from track 0 to 1), so they turn the default shuffle off
    page.add_init_script("if (localStorage.getItem('mm.radioShuffle') === null) localStorage.setItem('mm.radioShuffle', '0')")
    if not menu_music:   # a playing menu song carries into the run and holds the radio back; the radio tests start on the radio itself
        page.add_init_script("if (localStorage.getItem('mm.menuMusic') === null) localStorage.setItem('mm.menuMusic', '0')")
    page.goto(f"{server}/index.html")
    page.wait_for_function("() => window.__mm && window.__mm.radio && document.querySelector('#worldstatus')?.textContent", timeout=240000)
    if over_cdp():
        page.keyboard.press("Shift")   # #856: no autoplay flag over CDP; one user activation lets the radio play
    return b, page, errors, music


def radio(page):
    return page.evaluate("() => window.__mm.radio()")


def to_srf3(page):
    """#1016: key 6 goes Mix -> Rock -> Cruise -> SRF 3 -> Argovia, so SRF 3 is three presses from a fresh start."""
    for _ in range(3):
        page.keyboard.press("6")


def start_run(page):
    page.click("#startbtn", timeout=180000)
    page.wait_for_function("() => window.__mm.radio().inRun", timeout=T)


def test_over_cdp_reflects_the_gpu_endpoint(monkeypatch):
    import conftest
    monkeypatch.setitem(conftest.GPU, "endpoint", "http://192.168.1.120:9223")
    assert over_cdp()
    monkeypatch.setitem(conftest.GPU, "endpoint", None)
    assert not over_cdp()


def test_menu_music_starts_during_loading(server):
    if over_cdp():
        pytest.skip("#856: asserts the menu track is fetched at load start, before any gesture; needs the autoplay launch flag, which a CDP-connected browser ignores")
    with sync_playwright() as p:
        b, page, errors, music = open_game(p, server, menu_music=True)
        assert any("pulsing-arpeggio.mp3" in u for u in music), music     # fetched at load start, autoplay allowed
        page.keyboard.press("Shift")
        page.wait_for_function("() => window.__mm.radio().playing.menu", timeout=T)
        page.click("#settingsbtn")   # #2492: the Music switch lives in Settings, the start screen has none
        page.click("#setmusic")
        page.wait_for_function("() => !window.__mm.radio().menuOn", timeout=T)
        assert page.evaluate("() => localStorage.getItem('mm.menuMusic')") == "0"
        assert page.get_attribute("#setmusic", "aria-checked") == "false"
        assert errors == [], errors
        b.close()


def test_menu_music_off_fetches_nothing_while_loading(server):
    with sync_playwright() as p:
        b = p.chromium.launch(args=ARGS)
        ctx = b.new_context(viewport={"width": 1280, "height": 720})
        ctx.add_init_script("localStorage.setItem('mm.menuMusic', '0')")
        page, music = ctx.new_page(), []
        page.on("request", lambda r: music.append(r.url) if "/assets/music/" in r.url else None)
        page.route(MMH_ROUTE, lambda r: r.fulfill(status=404, body=""))
        page.route("**/data/world_hochrhein.json", lambda r: r.fulfill(status=404, body=""))
        page.goto(f"{server}/index.html")
        page.wait_for_function("() => window.__mm && window.__mm.radio && document.querySelector('#worldstatus')?.textContent", timeout=240000)
        page.wait_for_timeout(1500)
        assert music == [], music
        b.close()


def test_menu_music_blocked_autoplay_waits_for_the_first_key(server):
    with sync_playwright() as p:
        b = p.chromium.launch(args=[a for a in ARGS if "autoplay" not in a])
        ctx = b.new_context(viewport={"width": 1280, "height": 720})
        page, errors = ctx.new_page(), []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.route(MMH_ROUTE, lambda r: r.fulfill(status=404, body=""))
        page.route("**/data/world_hochrhein.json", lambda r: r.fulfill(status=404, body=""))
        page.goto(f"{server}/index.html")
        page.wait_for_function("() => window.__mm && window.__mm.radio && document.querySelector('#worldstatus')?.textContent", timeout=240000)
        page.wait_for_timeout(500)
        assert not page.evaluate("() => window.__mm.radio().playing.menu")   # the refusal stays silent
        page.keyboard.press("Shift")
        page.wait_for_function("() => window.__mm.radio().playing.menu", timeout=T)
        assert errors == [], errors
        b.close()


def test_menu_song_plays_on_into_the_run_then_hands_over_to_rhyflitzer_fm(server):
    with sync_playwright() as p:
        b, page, errors, music = open_game(p, server, menu_music=True)
        page.keyboard.press("Shift")                    # the first input arms the menu music
        page.wait_for_function("() => window.__mm.radio().playing.menu && window.__mm.radio().menuAt > 0.5", timeout=T)
        at = radio(page)["menuAt"]
        start_run(page)
        r = radio(page)
        assert r["carry"] and r["playing"]["menu"] and not r["playing"]["fm"], r
        assert r["menuAt"] >= at and r["src"]["menu"].endswith("pulsing-arpeggio.mp3"), (at, r)   # same element, same place in the song
        assert "Pulsing Arpeggio" in page.evaluate("() => window.__mm.toast().text")
        page.evaluate("() => window.__mm.radioEndMenuSong()")
        page.wait_for_function("() => !window.__mm.radio().carry && window.__mm.radio().playing.fm && !window.__mm.radio().playing.menu", timeout=T)
        r = radio(page)
        assert r["station"] == "mix" and r["track"] == 0, r   # shuffle off: the mix opens with track 0, Cool Rider
        assert "Cool Rider" in page.evaluate("() => window.__mm.toast().text")
        assert errors == [], errors
        b.close()


def test_a_radio_key_ends_the_carried_menu_song(server):
    with sync_playwright() as p:
        b, page, errors, music = open_game(p, server, menu_music=True)
        page.keyboard.press("Shift")
        page.wait_for_function("() => window.__mm.radio().playing.menu", timeout=T)
        start_run(page)
        assert radio(page)["carry"]
        page.keyboard.press("0")                        # the volume keeps the song
        assert radio(page)["carry"]
        page.keyboard.press("8")                        # 8 leaves it for the radio's current track, it does not skip one
        page.wait_for_function("() => !window.__mm.radio().carry && window.__mm.radio().playing.fm && !window.__mm.radio().playing.menu", timeout=T)
        assert radio(page)["track"] == 0
        assert errors == [], errors
        b.close()


def test_radio_off_ends_the_menu_song_at_the_run_start(server):
    with sync_playwright() as p:
        b, page, errors, music = open_game(p, server, menu_music=True)
        page.evaluate("() => localStorage.setItem('mm.radio', '0')")
        page.reload()
        page.wait_for_function("() => window.__mm && window.__mm.radio && document.querySelector('#worldstatus')?.textContent", timeout=240000)
        page.keyboard.press("Shift")
        page.wait_for_function("() => window.__mm.radio().playing.menu", timeout=T)
        start_run(page)
        page.wait_for_function("() => !window.__mm.radio().playing.menu && !window.__mm.radio().carry", timeout=T)
        assert errors == [], errors
        b.close()


def test_music_button_on_the_result_screen_switches_the_radio_and_says_so(server):
    """#1118: after a finish the run is still on, so the Settings music switch (#setmusic, #2492) flips the radio; it must follow."""
    with sync_playwright() as p:
        b, page, errors, music = open_game(p, server)
        start_run(page)
        page.keyboard.press("5")
        page.wait_for_function("() => !window.__mm.radio().on", timeout=T)
        page.evaluate("() => window.__mm.finishNow()")
        page.wait_for_function("() => !document.getElementById('overlay').hidden", timeout=T)
        page.click("#settingsbtn")
        btn = lambda: page.evaluate("() => ({ checked: document.getElementById('setmusic').getAttribute('aria-checked') })")
        assert btn() == {"checked": "false"}
        page.click("#setmusic")
        page.wait_for_function("() => window.__mm.radio().on && window.__mm.radio().playing.fm", timeout=T)
        assert btn() == {"checked": "true"}
        page.click("#setmusic")
        page.wait_for_function("() => !window.__mm.radio().on", timeout=T)
        assert btn() == {"checked": "false"}
        assert errors == [], errors
        b.close()


def test_keys_drive_the_radio_and_show_the_display(server):
    with sync_playwright() as p:
        b, page, errors, music = open_game(p, server)
        start_run(page)
        page.wait_for_function("() => window.__mm.radio().playing.fm && !window.__mm.radio().playing.menu", timeout=T)
        t = page.evaluate("() => window.__mm.toast()")
        assert "Cool Rider" in t["text"] and t["shown"], t
        assert page.evaluate("() => document.getElementById('toast').classList.contains('radio')")
        page.keyboard.press("8")
        assert radio(page)["track"] == 1 and "Neon Afterglow" in page.evaluate("() => window.__mm.toast().text")
        page.keyboard.press("7")
        assert radio(page)["track"] == 0
        for _ in range(5):                              # Review Focus 1: rapid skips while loading never throw
            page.keyboard.press("8")
        assert radio(page)["track"] == 5                # 0 + 5 skips on six tracks (8d34c93 added the two soft-rock tracks; with four it wrapped to 1)
        vol = radio(page)["vol"]
        page.keyboard.press("0")
        assert radio(page)["vol"] == vol + 1
        page.keyboard.press("Shift+0")                  # Review Focus 2: Shift+0 is not the radio
        assert radio(page)["vol"] == vol + 1
        page.keyboard.press("5")
        page.wait_for_function("() => !window.__mm.radio().on && !window.__mm.radio().playing.fm", timeout=T)
        assert page.evaluate("() => localStorage.getItem('mm.radio')") == "0"
        shown = page.evaluate("() => window.__mm.toast()")   # the fade runs on game time (dt clamped, under 1 fps headless): assert the 3 s budget, not the wall clock
        assert "Radio off" in shown["text"] and 0 < shown["left"] <= 3, shown
        assert errors == [], errors
        b.close()


def test_srf3_plays_the_stubbed_stream(server):
    with sync_playwright() as p:
        hits = []
        b, page, errors, music = open_game(p, server, srf_hits=hits)
        start_run(page)
        to_srf3(page)
        page.wait_for_function("() => window.__mm.radio().playing.srf && !window.__mm.radio().playing.fm", timeout=T)
        r = radio(page)
        assert r["station"] == "srf3" and r["src"]["srf"] == "https://stream.srg-ssr.ch/srgssr/srf3/mp3/128", r
        assert hits and all(u.startswith("https://stream.srg-ssr.ch/") for u in hits), hits
        assert "SRF 3 live" in page.evaluate("() => window.__mm.toast().text")
        track = r["track"]
        page.keyboard.press("8")                        # no tracks on a live station: the display only
        assert radio(page)["track"] == track
        assert errors == [], errors
        b.close()


def test_srf3_failure_falls_back_to_rhyflitzer_fm(server):
    with sync_playwright() as p:
        b, page, errors, music = open_game(p, server)   # no stub: hermetic_api aborts the stream
        start_run(page)
        to_srf3(page)
        page.wait_for_function("() => window.__mm.radio().failed === 1 && window.__mm.radio().station === 'mix'", timeout=T)
        page.wait_for_function("() => window.__mm.radio().playing.fm", timeout=T)
        assert "SRF 3" in page.evaluate("() => window.__mm.toast().text")
        assert page.evaluate("() => localStorage.getItem('mm.radioStation')") == "mix"
        assert errors == [], errors
        b.close()


def test_pause_pauses_and_resumes_the_radio(server):
    with sync_playwright() as p:
        hits = []
        b, page, errors, music = open_game(p, server, srf_hits=hits)
        start_run(page)
        to_srf3(page)
        page.wait_for_function("() => window.__mm.radio().playing.srf", timeout=T)
        page.keyboard.press("Escape")
        page.wait_for_function("() => window.__mm.radio().held && !window.__mm.radio().playing.srf", timeout=T)
        page.keyboard.press("Escape")
        page.wait_for_function("() => !window.__mm.radio().held && window.__mm.radio().playing.srf", timeout=T)   # Review Focus 4: live again
        for _ in range(100):                            # playing.srf is just !paused: the route handler runs a moment after play(), so wait for the reload request
            if len(hits) >= 2:
                break
            page.wait_for_timeout(100)
        assert len(hits) >= 2, hits                     # the stream was reloaded on resume
        assert errors == [], errors
        b.close()


def test_touch_radio_panel(server):
    with sync_playwright() as p:
        b, page, errors, music = open_game(p, server, touch=True)
        start_run(page)
        boxes = page.evaluate("""() => { const r = (s) => { const e = document.querySelector(s); if (!e || getComputedStyle(e).display === 'none') return null;
            const b = e.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom]; };
            return { radio: r('#radiobtn'), pause: r('#pausebtn'), tr: r('#tr'), br: r('#br'), menu: r('#tMenu') }; }""")
        assert boxes["radio"], boxes
        ov = lambda a, c: c and not (a[2] <= c[0] or c[2] <= a[0] or a[3] <= c[1] or c[3] <= a[1])
        for k in ("pause", "tr", "br", "menu"):
            assert not ov(boxes["radio"], boxes[k]), (k, boxes)
        page.tap("#radiobtn")
        assert page.is_visible("#radiopanel")
        page.tap("#radiopanel [data-radio=next]")
        assert radio(page)["track"] == 1
        page.tap("#radiopanel [data-radio=up]")
        assert radio(page)["vol"] == 7
        page.tap("#radiobtn")
        assert not page.is_visible("#radiopanel")
        assert errors == [], errors
        b.close()


def test_desktop_has_no_radio_widget(server):
    with sync_playwright() as p:
        b, page, errors, music = open_game(p, server)
        start_run(page)
        assert not page.is_visible("#radiobtn") and not page.is_visible("#radiopanel")
        b.close()


ARGOVIA = "https://stream.streambase.ch/argovia/mp3-192/direct/"


def stub_url(page, url, hits):
    def answer(route):
        hits.append(route.request.url)
        route.fulfill(status=200, headers={"Access-Control-Allow-Origin": "*", "Content-Type": "audio/mpeg"}, body=STUB_MP3)
    page.route(url, answer)


def test_key_6_cycles_through_argovia(server):
    with sync_playwright() as p:
        hits = []
        b, page, errors, music = open_game(p, server, srf_hits=[])
        stub_url(page, ARGOVIA, hits)
        start_run(page)
        page.keyboard.press("6")                        # rock: its first track (shuffle off here)
        rock = page.evaluate("() => ({ r: window.__mm.radio(), toast: window.__mm.toast().text })")
        page.keyboard.press("6")                        # cruise
        cruise = page.evaluate("() => ({ r: window.__mm.radio(), toast: window.__mm.toast().text })")
        assert rock["r"]["station"] == "rock" and rock["r"]["src"]["fm"].endswith("cool-rider.mp3"), rock
        assert "Rhyflitzer FM Rock: Cool Rider" in rock["toast"], rock
        assert cruise["r"]["station"] == "cruise" and cruise["r"]["src"]["fm"].endswith("neon-afterglow.mp3"), cruise
        assert "Rhyflitzer FM Cruise: Neon Afterglow" in cruise["toast"], cruise
        page.keyboard.press("6")                        # srf3
        page.wait_for_function("() => window.__mm.radio().station === 'srf3' && window.__mm.radio().playing.srf", timeout=T)
        with page.expect_request(lambda r: "argovia" in r.url, timeout=T):
            page.keyboard.press("6")                    # argovia: the one live voice reloads with the new stream
        page.wait_for_function("() => window.__mm.radio().station === 'argovia' && window.__mm.radio().playing.srf", timeout=T)
        assert radio(page)["src"]["srf"] == ARGOVIA and hits, (radio(page), hits)
        assert "Radio Argovia" in page.evaluate("() => window.__mm.toast().text")
        assert page.evaluate("() => localStorage.getItem('mm.radioStation')") == "argovia"
        page.keyboard.press("6")                        # back to the FM mix
        page.wait_for_function("() => window.__mm.radio().station === 'mix' && window.__mm.radio().playing.fm && !window.__mm.radio().playing.srf", timeout=T)
        assert errors == [], errors
        b.close()


def test_argovia_failure_falls_back_to_rhyflitzer_fm(server):
    with sync_playwright() as p:
        b, page, errors, music = open_game(p, server)   # no stub: hermetic_api aborts the stream
        page.evaluate("() => localStorage.setItem('mm.radioStation', 'argovia')")
        page.reload()
        page.wait_for_function("() => window.__mm && window.__mm.radio && document.querySelector('#worldstatus')?.textContent", timeout=240000)
        start_run(page)
        page.wait_for_function("() => window.__mm.radio().failed === 1 && window.__mm.radio().station === 'mix'", timeout=T)
        assert "Argovia" in page.evaluate("() => window.__mm.toast().text")
        assert errors == [], errors
        b.close()
