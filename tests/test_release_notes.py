"""#1918: `release-notes.js` (verbatim snippet, ai-instructions `.ai/references/browser-game/release-notes-js.md`) —
the version badge opens a modal with the latest releases in `window.GG_LANG`, highlights what is new since the last
visit, escapes entry text, and does not leak keys to the page while open. Run on a fixture page (no game, no WebGPU)
plus one check per real badge (Hochrhein, Zürich).

Slow (Playwright): run in the foreground."""
import json

import pytest
from playwright.sync_api import sync_playwright

ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
FIXTURE = "/tests/fixtures/release-notes.html"

NOTES = {
    "current": "0.3.0",
    "releases": [
        {
            "version": "0.3.0",
            "date": "2026-12-12",
            "entries": [
                {"time": "2026-12-12 12:30", "de": "Die **Brücke** ist neu.", "en": "The **bridge** is new."},
                {"time": "2026-12-12 12:31", "de": "<img src=x onerror=alert(1)>", "en": "<img src=x onerror=alert(1)>"},
            ],
        },
        {
            "version": "0.2.0",
            "date": "2026-11-01",
            "entries": [
                {"time": "2026-11-01 10:00", "de": "Alter Eintrag.", "en": "Alter Eintrag."},
            ],
        },
    ],
}


def open_page(p, server, lang=None, seen=None, notes=NOTES, status=200):
    """seen: (key, value) stored in localStorage before the page's own scripts run."""
    b = p.chromium.launch(args=ARGS)
    ctx = b.new_context(viewport={"width": 1000, "height": 700})
    if lang:
        ctx.add_init_script(f"try {{ localStorage.setItem('gg-lang', '{lang}'); }} catch (e) {{}}")
    if seen:
        key, value = seen
        ctx.add_init_script(f"try {{ localStorage.setItem('{key}', '{value}'); }} catch (e) {{}}")
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    if status == 404:
        page.route("**/release-notes.json", lambda r: r.fulfill(status=404, body=""))
    else:
        page.route("**/release-notes.json", lambda r: r.fulfill(status=200, content_type="application/json", body=json.dumps(notes, ensure_ascii=False)))
    page.goto(f"{server}{FIXTURE}")
    page.wait_for_function("() => typeof window.ggOpenReleaseNotes === 'function'", timeout=60000)
    return b, page, errors


def seen_key(server):
    return f"gg-notes-seen:{server}{FIXTURE.rsplit('/', 1)[0]}/release-notes.json"


@pytest.mark.parametrize("lang,expected", [("de", "Die Brücke ist neu."), ("en", "The bridge is new.")])
def test_badge_click_shows_text_in_gg_lang(server, lang, expected):
    with sync_playwright() as p:
        b, page, errors = open_page(p, server, lang=lang)
        page.click("#badge")
        page.wait_for_selector("#gg-release-notes h3")
        text = page.text_content("#gg-release-notes li")
        b.close()
    assert expected in text
    assert errors == []


def test_langchange_while_open_rerenders(server):
    with sync_playwright() as p:
        b, page, errors = open_page(p, server, lang="en")
        page.click("#badge")
        page.wait_for_selector("#gg-release-notes h3")
        before = page.text_content("#gg-release-notes h2")
        page.evaluate("() => window.ggSetLang('de')")
        after = page.text_content("#gg-release-notes h2")
        b.close()
    assert before == "What's new"
    assert after == "Neuigkeiten"
    assert errors == []


def test_first_visit_marks_only_newest(server):
    with sync_playwright() as p:
        b, page, errors = open_page(p, server, lang="en")
        page.click("#badge")
        page.wait_for_selector("#gg-release-notes h3")
        badges = page.locator("#gg-release-notes h3 span").all_text_contents()
        b.close()
    assert badges == ["NEW"]
    assert errors == []


def test_seen_0_2_0_marks_0_3_0(server):
    key = seen_key(server)
    with sync_playwright() as p:
        b, page, errors = open_page(p, server, lang="en", seen=(key, "0.2.0"))
        page.click("#badge")
        page.wait_for_selector("#gg-release-notes h3")
        badges = page.locator("#gg-release-notes h3 span").all_text_contents()
        stored = page.evaluate(f"() => localStorage.getItem({json.dumps(key)})")
        b.close()
    assert badges == ["NEW"]
    assert stored == "0.3.0"
    assert errors == []


def test_escape_closes_and_key_does_not_reach_page(server):
    with sync_playwright() as p:
        b, page, errors = open_page(p, server, lang="en")
        page.click("#badge")
        page.wait_for_selector("#gg-release-notes h3")
        page.keyboard.press("Escape")
        page.wait_for_selector("#gg-release-notes", state="detached")
        keys = page.evaluate("() => window.__keys")
        b.close()
    assert keys == 0
    assert errors == []


def test_entry_html_is_escaped(server):
    with sync_playwright() as p:
        b, page, errors = open_page(p, server, lang="en")
        page.click("#badge")
        page.wait_for_selector("#gg-release-notes h3")
        img_count = page.locator("#gg-release-notes img").count()
        text = page.text_content("#gg-release-notes")
        b.close()
    assert img_count == 0
    assert "<img src=x onerror=alert(1)>" in text
    assert errors == []


def test_missing_json_shows_no_notes_line(server):
    with sync_playwright() as p:
        b, page, errors = open_page(p, server, lang="en", status=404)
        page.click("#badge")
        page.wait_for_selector("#gg-release-notes p")
        text = page.text_content("#gg-release-notes p")
        b.close()
    assert text == "No release notes available."
    assert errors == []


def test_hochrhein_badge_opens_panel(server):
    from test_i18n import open_page as open_game_page

    with sync_playwright() as p:
        b, page, errors = open_game_page(p, server)
        page.click("#version-badge a")
        page.wait_for_selector("#gg-release-notes")
        b.close()
    assert errors == []


def test_zuerich_badge_shows_own_version(server):
    with sync_playwright() as p:
        b = p.chromium.launch(args=ARGS)
        page = b.new_context(viewport={"width": 1000, "height": 700}).new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(f"{server}/poc/webgpu-zuerich/index.html", wait_until="domcontentloaded")
        page.wait_for_function("() => document.getElementById('zh-version')?.textContent")
        got = page.evaluate("""() => ({
            text: document.getElementById('zh-version').textContent,
            attr: document.getElementById('zh-version').getAttribute('data-gg-release-notes'),
        })""")
        b.close()
    assert got == {"text": "v0.0.0", "attr": ""}
