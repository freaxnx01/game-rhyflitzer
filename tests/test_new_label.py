"""#2051: the NEW / NEU label -- a vehicle within 30 days of its since date and not yet picked shows a badge on its gallery
tile; a mode within 30 days and not yet started shows a chip on its start-menu button. The clock is pinned so the 30-day
window is exact. Hand-traced layout (world + terrain blocked). Slow (Playwright): run in the foreground."""
import json

from playwright.sync_api import sync_playwright

from test_carselect import T, open_carsel, open_page, wait_for_the_start_car
from test_car_gallery import open_gallery

LABELS_JS = "() => window.__mm.newLabels()"


def open_at(p, server, when, phone=False, init=None):
    """Open the page with the browser clock pinned to `when`, the way the build-time test pins it for its tooltip."""
    def before(page):
        page.clock.set_fixed_time(when)
        if init:
            init(page)
    b, page, errors = open_page(p, server, phone=phone, before=before)
    return b, page, errors


def test_gallery_labels_the_six_new_vehicles_only(server):
    with sync_playwright() as p:
        b, page, errors = open_at(p, server, "2026-12-20T12:00:00")
        wait_for_the_start_car(page)
        open_gallery(page)
        labels, texts = page.evaluate(LABELS_JS), page.evaluate(
            "() => [...document.querySelectorAll('#csgallery .cs-new')].map(e => e.textContent)")
        b.close()
    assert sorted(labels["tiles"]) == ["boxer", "duck", "etype", "pony", "rumble", "tourer", "wedge"], labels
    assert texts == ["NEW"] * 7, texts
    assert not errors, errors


def test_picking_a_vehicle_clears_its_label_for_good(server):
    with sync_playwright() as p:
        b, page, errors = open_at(p, server, "2026-12-20T12:00:00")
        wait_for_the_start_car(page)
        open_gallery(page)
        page.click("#csgallery [data-id=boxer]")
        page.wait_for_function("() => !window.__mm.carGallery().open", timeout=T)
        stored = page.evaluate("() => localStorage.getItem('mm.newSeen')")
        page.reload()
        page.wait_for_function("() => window.__mm && window.__mm.sim && document.querySelector('#worldstatus')?.textContent", timeout=T)
        open_gallery(page)
        labels = page.evaluate(LABELS_JS)
        b.close()
    assert json.loads(stored)["v"]["boxer"] == 1, stored
    assert sorted(labels["tiles"]) == ["duck", "etype", "pony", "rumble", "tourer", "wedge"], labels
    assert not errors, errors


def test_label_gone_after_30_days(server):
    with sync_playwright() as p:
        b, page, errors = open_at(p, server, "2027-01-20T12:00:00")   # day 45 (future) / 38 (era) -- both past the window
        wait_for_the_start_car(page)
        open_gallery(page)
        labels = page.evaluate(LABELS_JS)
        b.close()
    assert labels["tiles"] == [] and labels["buttons"] == [], labels
    assert not errors, errors


def test_mode_buttons_future_and_era_labelled_until_started(server):
    with sync_playwright() as p:
        b, page, errors = open_at(p, server, "2026-12-20T12:00:00")
        page.wait_for_function("() => !document.querySelector('#futurebtn').disabled", timeout=T)
        before = page.evaluate(LABELS_JS)
        # the hand-traced layout hides the Time travel group (the buttons need the OSM world), so the
        # click goes through the button's own handler instead of a mouse event on a hidden element
        page.evaluate("() => document.querySelector('#futurebtn').click()")
        page.wait_for_function("() => (localStorage.getItem('mm.newSeen') || '').includes('future')", timeout=T)
        page.reload()
        page.wait_for_function("() => window.__mm && window.__mm.sim && document.querySelector('#worldstatus')?.textContent", timeout=T)
        after = page.evaluate(LABELS_JS)
        b.close()
    assert sorted(before["buttons"]) == ["erabtn", "futurebtn"], before
    assert after["buttons"] == ["erabtn"], after
    assert not errors, errors


def test_a_new_child_gives_its_tile_a_chip(server):
    """#2492: a group tile shows a NEW chip while any visible child carries one. The hand-traced layout hides Time travel
    (its trips need the OSM world), so the wiring is checked on Challenges: mark a child NEW, let the tiles follow."""
    with sync_playwright() as p:
        b, page, errors = open_at(p, server, "2026-12-20T12:00:00")
        page.wait_for_function("() => !document.querySelector('#startbtn').disabled", timeout=T)
        chip = "() => document.querySelector('#challengesbtn').dataset.new || null"
        none = page.evaluate(chip)
        look = """() => { const t = document.querySelector('#timebtn'); t.hidden = false; t.dataset.new = 'NEW'; const c = getComputedStyle(t, '::after'), a = getComputedStyle(t, '::before');
            return { chip: c.content, arrow: a.content, chipFirst: +c.order < +a.order }; }"""
        shown = page.evaluate(look)
        page.evaluate("() => { document.querySelector('#blitzbtn').dataset.new = 'NEW'; window.__mm.renderTiles(); }")
        marked = page.evaluate(chip)
        page.evaluate("() => { document.querySelector('#blitzbtn').hidden = true; window.__mm.renderTiles(); }")
        hidden_child = page.evaluate(chip)
        b.close()
    assert shown["chip"] == '"NEW"' and shown["arrow"] in ('"\u25b8"', '"\u25be"') and shown["chipFirst"], shown   # the chip keeps its text next to the label, the arrow stays (open under the flat menu)
    assert (none, marked, hidden_child) == (None, "NEW", None), (none, marked, hidden_child)
    assert not errors, errors


def test_blocked_storage_shows_no_label(server):
    def block(page):
        # unreadable just for the label's own key: the store read must fail closed (no label, no uncaught error),
        # while every other mm.* key keeps working -- their access is not this feature's to break
        page.add_init_script("""(() => { const real = Storage.prototype.getItem;
          Storage.prototype.getItem = function (k) { if (k === 'mm.newSeen') throw new Error('blocked'); return real.call(this, k); }; })()""")
    with sync_playwright() as p:
        b, page, errors = open_at(p, server, "2026-12-20T12:00:00", init=block)
        wait_for_the_start_car(page)
        open_gallery(page)
        labels = page.evaluate(LABELS_JS)
        b.close()
    assert labels["tiles"] == [] and labels["buttons"] == [], labels
    assert not errors, errors


def test_german_label_is_neu(server):
    with sync_playwright() as p:
        b, page, errors = open_at(p, server, "2026-12-20T12:00:00", phone=True)   # open_page(phone=True) is de-CH
        wait_for_the_start_car(page)
        open_gallery(page)
        texts = page.evaluate("() => [...document.querySelectorAll('#csgallery .cs-new')].map(e => e.textContent)")
        b.close()
    assert texts and set(texts) == {"NEU"}, texts
    assert not errors, errors
