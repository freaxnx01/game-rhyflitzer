"""#1313: the region editor's jump targets card (address: street + house number). Slow (Playwright): run in the foreground.
Never presses Build: the altcha human check fails off localhost; the done card's links are covered by tests/editor-api.test.mjs."""
from playwright.sync_api import sync_playwright

from test_editor import Api, open_page, umami


def add(page, text):
    page.fill("#tinput", text); page.click("#tadd")


def test_targets_add_remove_limit(server):
    with sync_playwright() as p:
        b, page, errs = open_page(p, server, Api())
        page.set_default_timeout(5000)
        add(page, "Bahnhofstrasse 12")
        assert page.locator("#tlist li").count() == 1
        assert "Bahnhofstrasse 12" in page.locator("#tlist li").first.inner_text()
        assert page.locator("#terr").is_hidden()
        add(page, "nonsense")
        assert page.locator("#terr").is_visible() and page.locator("#tlist li").count() == 1
        page.locator("#tlist li button").first.click()
        assert page.locator("#tlist li").count() == 0
        for i in range(1, 12):
            add(page, f"Dorfweg {i}")
        assert page.locator("#tlist li").count() == 10 and page.locator("#terr").is_visible()
        tracked = str(umami(page))
        b.close()
    assert errs == [] and "Dorfweg" not in tracked   # #1094: no target text to Umami
