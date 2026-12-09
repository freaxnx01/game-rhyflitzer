"""#657: the host picks the session's nitro in the lobby — tank (the standard) or unlimited. The guest sees the
choice as text, and it governs the whole shared drive: the shared cruise runs with the tank unless the host
says otherwise. Two pages, one browser, the codes copied page to page like test_multiplayer_lobby.
Slow (Playwright, two heavy pages): run in the foreground."""
import pytest
from playwright.sync_api import sync_playwright

from test_multiplayer_lobby import ARGS, T, connect, open_page   # noqa: F401  (ARGS re-exported for the fixture)
from test_multiplayer_cruise import ready_both

# two pages in one browser: without these the background page's timers drop to 1 Hz (as in test_multiplayer_cruise)
NO_THROTTLE = [
    "--disable-background-timer-throttling",
    "--disable-backgrounding-occluded-windows",
    "--disable-renderer-backgrounding",
]


@pytest.fixture(name="pair")
def pair_fixture(server):
    with sync_playwright() as p:
        browser = p.chromium.launch(args=ARGS + NO_THROTTLE)
        host, host_errors = open_page(browser, server)
        guest, guest_errors = open_page(browser, server)
        yield host, guest, host_errors + guest_errors
        browser.close()


def tank(page):
    return page.evaluate("() => window.__mm.nitroTank()")


def test_host_picks_nitro_mode_and_guest_sees_it(pair):
    """The host's buttons start on tank; the guest gets the choice as text and follows every change."""
    host, guest, errors = pair
    connect(host, guest)

    host.bring_to_front()
    assert host.locator("#mpnitrobtns button[aria-pressed=true]").get_attribute("data-nitro") == "tank"

    guest.bring_to_front()
    guest.wait_for_function("() => window.__mm.net().lobby?.nitro === 'tank'", timeout=T)
    assert guest.locator("#mpnitrobtns button").count() == 0
    assert "tank" in guest.locator("#mpnitrotext").inner_text()

    host.bring_to_front()
    host.locator("#mpnitrobtns button[data-nitro=endless]").click()
    assert host.evaluate("() => localStorage.getItem('mm.mpNitro')") == "endless"

    guest.bring_to_front()
    guest.wait_for_function("() => window.__mm.net().lobby?.nitro === 'endless'", timeout=T)
    assert "unlimited" in guest.locator("#mpnitrotext").inner_text()

    assert not errors


def test_shared_cruise_uses_the_host_choice(pair):
    """The shared cruise runs with the tank by default; with unlimited picked it does not — on both pages."""
    host, guest, errors = pair
    connect(host, guest)

    ready_both(host, guest)
    host.click("#mpgo")
    for page in (host, guest):
        page.wait_for_function("() => window.__mm.net().session", timeout=T)
        assert tank(page)["on"] is True

    host.click("#pausebtn"); host.click("#pauselobby")   # #1110: back to the lobby, the next mode is picked there
    for page in (host, guest):
        page.wait_for_function("() => !document.querySelector('#mplobby').hidden", timeout=T)
    host.locator("#mpnitrobtns button[data-nitro=endless]").click()
    guest.wait_for_function("() => window.__mm.net().lobby?.nitro === 'endless'", timeout=T)
    ready_both(host, guest)
    host.click("#mpgo")
    for page in (host, guest):
        page.wait_for_function("() => window.__mm.net().session", timeout=T)
        assert tank(page)["on"] is False

    assert not errors
