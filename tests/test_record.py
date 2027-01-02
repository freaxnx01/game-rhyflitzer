"""#749: § records the 3D canvas with game sound as a video download.
Hand layout (world + terrain blocked). Slow (Playwright): run in the foreground."""
import re

from playwright.sync_api import sync_playwright

MMH_ROUTE = "**/data/terrain_hochrhein.mmh"
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]

NAME_RE = re.compile(r"^rhyflitzer-\d{8}-\d{6}\.(mp4|webm)$")


def start_hand(p, server, query="", **ctx):
    b = p.chromium.launch(args=ARGS)
    page = b.new_context(**({"viewport": {"width": 480, "height": 270}, "accept_downloads": True} | ctx)).new_page()
    page.route(MMH_ROUTE, lambda r: r.fulfill(status=404, body=""))
    page.route("**/data/world_hochrhein.json", lambda r: r.fulfill(status=404, body=""))
    page.goto(f"{server}/index.html")
    page.wait_for_function("() => window.__mm && document.querySelector('#worldstatus')?.textContent", timeout=240000)
    page.click("#startbtn", timeout=180000)
    return b, page


def test_recording_one_second_downloads_one_playable_video(server):
    with sync_playwright() as p:
        b, page = start_hand(p, server)
        state = page.evaluate("() => { __mm.record(true); return __mm.recordState(); }")
        page.wait_for_timeout(1500)                                     # ~1 s of recording
        with page.expect_download(timeout=120000) as d:
            page.evaluate("() => __mm.record(false)")
        download = d.value
        with open(download.path(), "rb") as f:
            data = f.read()
        final = page.evaluate("() => __mm.recordState()")
        b.close()
    assert state["state"] == "recording", state
    assert state["mime"], state                                        # a format was picked
    assert NAME_RE.match(download.suggested_filename), download.suggested_filename
    assert len(data) > 1000, len(data)                                  # a second of video, even under SwiftShader
    assert final["state"] == "idle", final
    assert final["bytes"] == 0 and final["seconds"] == 0, final         # cleaned up behind itself

def test_second_recording_in_the_same_session_still_has_live_audio(server):
    with sync_playwright() as p:
        b, page = start_hand(p, server)
        first = page.evaluate("() => { __mm.record(true); return __mm.recordState(); }")
        page.wait_for_timeout(1200)
        with page.expect_download(timeout=120000):
            page.evaluate("() => __mm.record(false)")
        second = page.evaluate("() => { __mm.record(true); return __mm.recordState(); }")
        page.wait_for_timeout(1200)
        with page.expect_download(timeout=120000) as d:
            page.evaluate("() => __mm.record(false)")
        with open(d.value.path(), "rb") as f:
            size = len(f.read())
        b.close()
    assert first["audioLive"] is True, first
    assert second["state"] == "recording", second
    assert second["audioLive"] is True, second                          # the sound tap survived recording 1
    assert size > 1000, size


# the browser's share dialog cannot be answered over CDP: a stand-in tab stream that opens on __share(), or is refused
SHARE = """() => {
  window.__asked = null;
  const ask = (opts) => new Promise((resolve, reject) => {
    window.__asked = opts;
    window.__refuse = () => reject(new DOMException('no', 'NotAllowedError'));
    window.__share = () => {
      const c = document.createElement('canvas'); c.width = 640; c.height = 360;
      const g = c.getContext('2d'); let n = 0;
      window.__draw = setInterval(() => { g.fillStyle = `hsl(${n++ * 7} 80% 50%)`; g.fillRect(0, 0, 640, 360); }, 30);
      const s = c.captureStream(30); window.__tab = s.getVideoTracks()[0]; resolve(s);
    };
  });
  // the GPU browser loads the game over plain http from a LAN host: no secure context, so no mediaDevices of its own
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getDisplayMedia: ask } });
}"""
PAUSED = "() => !document.getElementById('pause').hidden"


def test_ctrl_paragraph_records_the_shared_tab_with_game_sound(server):
    with sync_playwright() as p:
        b, page = start_hand(p, server)
        page.evaluate(SHARE)
        page.keyboard.press("Control+Backquote")
        asked = page.evaluate("() => window.__asked")
        waiting = page.evaluate("() => __mm.recordState().state")
        held = page.evaluate(PAUSED)
        page.evaluate("() => window.__share()")
        page.wait_for_function("() => __mm.recordState().state === 'recording'", timeout=60000)
        state = page.evaluate("() => __mm.recordState()")
        still_held = page.evaluate(PAUSED)
        light = page.evaluate("() => !document.getElementById('rec').hidden")
        page.wait_for_function("() => __mm.recordState().bytes > 1000", timeout=60000)
        with page.expect_download(timeout=120000) as d:                 # the browser's own "stop sharing"
            page.evaluate("() => { window.__tab.stop(); window.__tab.dispatchEvent(new Event('ended')); }")
        name = d.value.suggested_filename
        final = page.evaluate("() => __mm.recordState().state")
        b.close()
    assert asked["preferCurrentTab"] is True and asked["audio"] is False, asked
    assert waiting == "idle" and held, (waiting, held)                  # the game waits behind the dialog
    assert not still_held and not light, (still_held, light)            # neither the menu nor the red light is in the video
    assert state["audioLive"] is True, state
    assert NAME_RE.match(name), name
    assert final == "idle", final


def test_a_refused_share_dialog_returns_to_the_game_without_a_recording(server):
    with sync_playwright() as p:
        b, page = start_hand(p, server)
        page.evaluate(SHARE)
        page.keyboard.press("Control+Backquote")
        page.evaluate("() => window.__refuse()")
        page.wait_for_function("() => document.getElementById('pause').hidden", timeout=60000)
        toast = page.evaluate("() => window.__mm.toast()")
        state = page.evaluate("() => __mm.recordState().state")
        b.close()
    assert state == "idle", state
    assert toast["shown"] and toast["text"] == "No recording: the tab was not shared", toast
