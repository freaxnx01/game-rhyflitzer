"""#2390: icons and a fresher look for the ☰ touch menu (#tMenuList).

Each row is now a flex button with an `.t-menu-icon` span (fixed-width column) and a
`.t-menu-label` span. This test opens the menu in the car context at 1024×768 (the
tester's tablet), checks every row carries a non-empty icon in its own column and
that the icons line up, then takes a screenshot in `de` and `en`.

The labels / wrapping / tap behaviour are already covered by test_touch_menu_tablet.py
(#2389); this test stays scoped to the icon column and the screenshots.

Slow (Playwright): run in the foreground.
"""
import pytest
from playwright.sync_api import sync_playwright

MMH_ROUTE = "**/data/terrain_hochrhein.mmh"
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
T = 120000
VP = {"width": 1024, "height": 768}


def open_tablet(p, server, locale="de-CH"):
    b = p.chromium.launch(args=ARGS)
    ctx = b.new_context(viewport=VP, has_touch=True, is_mobile=True, locale=locale)
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.route(MMH_ROUTE, lambda r: r.fulfill(status=404, body=""))
    page.route("**/data/world_hochrhein.json", lambda r: r.fulfill(status=404, body=""))
    page.goto(f"{server}/index.html")
    page.wait_for_function(
        "() => window.__mm && window.__mm.sim && document.querySelector('#worldstatus')?.textContent", timeout=240000)
    page.click("#startbtn")
    return b, page, errors


def open_menu(page):
    page.tap("#tMenu")
    page.wait_for_selector("#tMenuList", state="visible", timeout=T)


def rows(page):
    return page.evaluate("""() => [...document.querySelectorAll('#tMenuList button')].map(b => {
        const icon = b.querySelector('.t-menu-icon'), label = b.querySelector('.t-menu-label');
        const ir = icon && icon.getBoundingClientRect(), lr = label && label.getBoundingClientRect();
        return { cmd: b.dataset.cmd, icon: icon ? icon.textContent : null, iconW: ir ? Math.round(ir.width) : 0,
                 iconLeft: ir ? Math.round(ir.left) : 0, iconTop: ir ? Math.round(ir.top) : 0,
                 label: label ? label.textContent : null, labelLeft: lr ? Math.round(lr.left) : 0 };
    })""")


@pytest.mark.parametrize("locale,slug", [("de-CH", "de"), ("en-GB", "en")], ids=["de", "en"])
def test_tablet_menu_has_icon_column_and_screenshot(server, tmp_path, locale, slug):
    with sync_playwright() as p:
        b, page, errors = open_tablet(p, server, locale=locale)
        open_menu(page)
        r = rows(page)
        assert len(r) > 0, "the menu has rows"
        # every row carries a non-empty icon and a non-empty label
        for row in r:
            assert row["icon"], f"icon empty for {row['cmd']}"
            assert row["label"], f"label empty for {row['cmd']}"
        # icons line up in one column: same left edge and the same fixed width
        iconLefts = {row["iconLeft"] for row in r}
        iconWidths = {row["iconW"] for row in r}
        assert len(iconLefts) == 1, f"icon column left edges differ: {iconLefts}"
        assert len(iconWidths) == 1, f"icon column widths differ: {iconWidths}"
        # the label starts to the right of the icon column in every row
        for row in r:
            assert row["labelLeft"] > row["iconLeft"], f"label not right of icon: {row}"
        # screenshot of the open menu in this language
        page.screenshot(path=str(tmp_path / f"tmenu-{slug}.png"))
        print("screenshot:", tmp_path / f"tmenu-{slug}.png")
        b.close()
    assert errors == []


def test_tablet_menu_row_still_taps(server):
    """#2390 AC: rows still tap to their command and close the list."""
    with sync_playwright() as p:
        b, page, errors = open_tablet(p, server, locale="de-CH")
        open_menu(page)
        page.tap("#tMenuList button[data-cmd=KeyV]")   # hideCar in the car context
        hidden = page.evaluate("() => document.querySelector('#tMenuList').hidden")
        carHidden = page.evaluate("() => window.__mm.hud().carVisible === false")
        b.close()
    assert errors == []
    assert hidden is True
    assert carHidden is True
