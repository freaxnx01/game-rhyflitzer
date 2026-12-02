"""#1285: host picks course mode (rotation vs random) in the multiplayer lobby."""
import re

import pytest
from playwright.sync_api import sync_playwright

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


def connect(host, guest):
    """Host Anna invites, guest Ben answers."""
    host.click("#mpbtn")
    host.fill("#mpname", "Anna")
    host.click("#mphostbtn")
    host.click("#mpmanual")
    host.wait_for_function("() => document.querySelector('#mpcode').value.startsWith('R5H.')", timeout=T)
    host_code = host.input_value("#mpcode")

    guest.click("#mpbtn")
    guest.fill("#mpname", "Ben")
    guest.click("#mpguestbtn")
    guest.click("#mpmanual")
    guest.fill("#mpin", host_code)
    guest.click("#mpmake")
    guest.wait_for_function("() => document.querySelector('#mpcode').value.startsWith('R5G.')", timeout=T)

    host.fill("#mpanswerin", guest.input_value("#mpcode"))
    host.click("#mpaccept")
    for page in (host, guest):
        page.wait_for_function("() => !document.querySelector('#mplobby').hidden && window.__mm.net().lobby", timeout=T)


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

    # Test the repeated-hello code path: inject a hello message to simulate the guest resending the hello
    # (e.g., because the first response was lost due to network issues)
    host.bring_to_front()

    # Set up message capture before sending the repeated hello
    host.evaluate("""
      () => {
        window.__capturedLobbyMessages = [];
        const originalSend = window.__mm.net().link.send;
        window.__mm.net().link.send = function(peerId, msg) {
          if (msg.type === 'lobby') {
            window.__capturedLobbyMessages.push({ peerId, msg });
          }
          return originalSend.call(this, peerId, msg);
        };
      }
    """)

    # Send a hello message from the guest (simulating a resent hello if the first response was lost)
    guest.evaluate("() => { window.__mm.net().link.send('host', { type: 'hello', name: 'Ben', custom: undefined }); }")

    # Give the host time to process and respond
    host.wait_for_function(
        "() => window.__capturedLobbyMessages.length > 0 && window.__capturedLobbyMessages[window.__capturedLobbyMessages.length - 1].msg.course === 'random'",
        timeout=T
    )

    # Verify the most recent lobby message sent includes the correct course mode
    latest_msg = host.evaluate("() => window.__capturedLobbyMessages[window.__capturedLobbyMessages.length - 1].msg")
    assert latest_msg["course"] == "random", f"Expected course='random', got {latest_msg.get('course')}"

    assert not errors
