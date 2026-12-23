"""#1076: the installed app shows a Reload button in the pause menu (#2492: no longer on the start screen); the website does not.
Slow (Playwright): run in the foreground."""
from playwright.sync_api import sync_playwright

from test_start_screen import boot, READY, T


def test_pwa_reload_button_only_in_the_installed_app(server):
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
        assert page.locator("#reloadbtn").count() == 0
        assert page.locator("#pausereload").count() == 1
        display = lambda: page.evaluate("() => getComputedStyle(document.getElementById('pausereload')).display")
        assert display() == "none"
        assert page.evaluate("() => document.documentElement.classList.contains('installed')") is False
        page.evaluate("() => document.documentElement.classList.add('installed')")
        assert display() != "none"
        assert page.locator("#pausereload").text_content().strip() == "Reload"
        page.evaluate("() => document.getElementById('pausereload').click()")
        page.wait_for_function(READY, timeout=T)
        assert page.evaluate("() => performance.getEntriesByType('navigation')[0].type") == "reload"
        assert errors == []
        b.close()
