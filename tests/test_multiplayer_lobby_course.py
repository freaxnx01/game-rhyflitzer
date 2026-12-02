"""#1285: host picks course mode (rotation vs random) in the multiplayer lobby."""
import re

import pytest
from playwright.sync_api import sync_playwright

from test_multiplayer_lobby import connect   # one copy of the code handshake: its R<version> prefix follows CODE_VERSION

ARGS = [
    "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist",
    "--disable-features=WebRtcHideLocalIpsWithMdns",
]
RELAY = re.compile(r"^wss://relay\.freaxnx01\.ch")
READY = "() => window.__mm && window.__mm.sim && window.__mm.net && document.querySelector('#worldstatus')?.textContent"
T = 120000


def refuse_relay(ws):
    ws.on_message(lambda _frame: ws.close())


def open_page(browser, server, init=None, relay=None):
    ctx = browser.new_context(viewport={"width": 1280, "height": 900}, locale="en-US")
    if init:
        ctx.add_init_script(init)
    ctx.route_web_socket(RELAY, relay or refuse_relay)
    page = ctx.new_page()
    page.set_default_timeout(T)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.route("**/data/terrain_hochrhein.mmh", lambda r: r.fulfill(status=404, body=""))
    page.route("**/data/world_hochrhein.json", lambda r: r.fulfill(status=404, body=""))
    page.goto(f"{server}/index.html?netice=none")
    page.wait_for_function(READY, timeout=240000)
    return page, errors


def net(page):
    return page.evaluate("() => window.__mm.net()")


@pytest.fixture(name="pair")
def pair_fixture(server):
    with sync_playwright() as p:
        browser = p.chromium.launch(args=ARGS)
        host, host_errors = open_page(browser, server)
        guest, guest_errors = open_page(browser, server)
        yield host, guest, host_errors + guest_errors
        browser.close()


def test_host_toggle_and_guest_text_follow_one_setting(pair):
    """Host toggles course mode buttons; guest sees the mode as text; settings dialog change syncs to lobby."""
    host, guest, errors = pair
    connect(host, guest)

    host.bring_to_front()
    assert host.locator("#mpcoursebtns button[aria-pressed=true]").get_attribute("data-course") == "turn"

    host.locator("#mpcoursebtns button[data-course=random]").click()
    assert host.evaluate("() => window.__mm.settings().course") == "random"

    guest.bring_to_front()
    guest.wait_for_function("() => window.__mm.net().lobby?.course === 'random'")
    assert guest.locator("#mpcoursebtns button").count() == 0
    assert "andom checkpoints" in guest.locator("#mpcoursetext").inner_text()

    host.bring_to_front()
    host.evaluate("() => { const s = document.getElementById('setcourse'); s.value = 'turn'; s.dispatchEvent(new Event('change')); }")
    host.wait_for_function("() => document.querySelector('#mpcoursebtns button[aria-pressed=true]').dataset.course === 'turn'")

    guest.bring_to_front()
    guest.wait_for_function("() => window.__mm.net().lobby?.course === 'turn'")

    assert not errors


def test_host_repeated_hello_with_non_default_course_preserves_mode(pair):
    """When a guest resends hello (repeated hello), host sends back the lobby with the correct course mode."""
    host, guest, errors = pair
    connect(host, guest)

    host.bring_to_front()
    # Host sets course to random (non-default)
    host.locator("#mpcoursebtns button[data-course=random]").click()
    host.wait_for_function("() => window.__mm.settings().course === 'random'")

    guest.bring_to_front()
    guest.wait_for_function("() => window.__mm.net().lobby?.course === 'random'")

    # #1019's repeated-hello path: the host answers a second hello with the lobby again, and that answer must carry the
    # course too. Mark the guest's copy stale, resend the hello through the test hook, and wait for a fresh lobby.
    guest.evaluate("() => { window.__mm.net().lobby.course = 'stale'; }")
    guest.evaluate("() => window.__mm.netSend(0, { type: 'hello', name: 'Ben' })")
    guest.wait_for_function("() => window.__mm.net().lobby?.course === 'random'", timeout=T)

    assert not errors
