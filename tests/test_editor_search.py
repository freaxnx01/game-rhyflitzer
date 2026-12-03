"""#1312: the editor's place / postcode search against a stubbed swisstopo SearchServer.
Slow (Playwright): run in the foreground. No live swisstopo: every SearchServer answer comes from page.route."""
import json
import re
from urllib.parse import parse_qs, urlparse

from playwright.sync_api import sync_playwright

from test_editor import Api, EHR, job, open_page, umami

SISS = {"attrs": {"label": "<b>Sisseln (AG)</b>", "origin": "gg25", "x": 1266924.5, "y": 2641072.5}}   # probed: x is N, y is E
ZURZ = {"attrs": {"label": "<b>Zurzach (AG)</b>", "origin": "gazetteer", "x": 1270000.5, "y": 2652000.5}}
PLZ = {"attrs": {"label": "<b>4334</b> <i>Sisseln</i>", "origin": "zipcode", "x": 1266900, "y": 2641000}}
SISS_RECT = [2640000, 1266000, 2642000, 1268000]   # the 2 x 2 km frame centred on Sisseln, on the 250 m grid
ZURZ_RECT = [2651000, 1269000, 2653000, 1271000]
SEARCH_ROUTE = "**/api3.geo.admin.ch/rest/services/api/SearchServer*"


def search_route(results, calls):
    """The stubbed SearchServer; registered after open_page's api3 catch-all, so it wins. Counts the calls."""
    def route(r):
        calls.append(r.request.url)
        r.fulfill(status=200, content_type="application/json", headers={"Access-Control-Allow-Origin": "*"},
                  body=json.dumps({"results": list(results)}))
    return route


def open_search_page(p, server, api, **kw):
    b, page, errs = open_page(p, server, api, **kw)
    page.set_default_timeout(5000)   # headless RED runs fail fast on a missing #q
    return b, page, errs


def type_into(page, text):
    page.locator("#q").press_sequentially(text, delay=25)   # slower than the 300 ms debounce is a different test


def test_typing_debounces_into_one_call_and_renders_plain_text(server):
    calls = []
    with sync_playwright() as p:
        b, page, errs = open_search_page(p, server, Api())
        page.route(SEARCH_ROUTE, search_route([SISS], calls))
        type_into(page, "Sis")
        type_into(page, "seln")   # both batches inside one debounce window: one request
        page.wait_for_timeout(900)
        got = page.evaluate("""() => ({ opts: [...document.querySelectorAll('#results li')].map((li) => li.textContent),
            open: !document.querySelector('#results').hidden, bold: document.querySelectorAll('#results b').length,
            expanded: document.querySelector('#q').getAttribute('aria-expanded'), role: document.querySelector('#results').getAttribute('role') })""")
        b.close()
    assert errs == []
    assert len(calls) == 1
    assert urlparse(calls[0]).path.endswith("/rest/services/api/SearchServer")
    assert parse_qs(urlparse(calls[0]).query)["searchText"] == ["Sisseln"]
    assert got == {"opts": ["Sisseln (AG)"], "open": True, "bold": 0, "expanded": "true", "role": "listbox"}


def test_clicking_an_option_moves_the_map_and_centres_the_frame(server):
    calls = []
    with sync_playwright() as p:
        b, page, errs = open_search_page(p, server, Api())
        page.route(SEARCH_ROUTE, search_route([SISS], calls))
        type_into(page, "Sisseln")
        page.wait_for_function("() => document.querySelectorAll('#results li').length === 1", timeout=5000)
        page.click("#results li")
        page.wait_for_timeout(200)
        got = page.evaluate("""() => ({ rect: window.__ed.rect(), q: document.querySelector('#q').value,
            listHidden: document.querySelector('#results').hidden, msgHidden: document.querySelector('#searchmsg').hidden,
            build: document.querySelector('#buildbtn').disabled })""")
        b.close()
    assert errs == []
    assert got == {"rect": SISS_RECT, "q": "Sisseln (AG)", "listHidden": True, "msgHidden": True, "build": False}


def test_arrows_and_enter_pick_escape_closes_and_keeps_the_text(server):
    calls = []
    with sync_playwright() as p:
        b, page, errs = open_search_page(p, server, Api())
        page.route(SEARCH_ROUTE, search_route([SISS, ZURZ], calls))
        type_into(page, "Sisseln")
        page.wait_for_function("() => document.querySelectorAll('#results li').length === 2", timeout=5000)
        page.keyboard.press("ArrowDown")   # active: the first option
        page.keyboard.press("ArrowDown")   # active: the second option
        page.keyboard.press("Enter")
        page.wait_for_function("(r) => JSON.stringify(window.__ed.rect()) !== JSON.stringify(r)", arg=EHR, timeout=5000)
        rect = page.evaluate("() => window.__ed.rect()")
        page.wait_for_timeout(300)
        page.fill("#q", "Sis")   # one input event: the list opens again
        page.wait_for_function("() => document.querySelectorAll('#results li').length === 2", timeout=5000)
        page.keyboard.press("Escape")
        closed = page.evaluate("() => ({ hidden: document.querySelector('#results').hidden, value: document.querySelector('#q').value })")
        b.close()
    assert errs == []
    assert rect == ZURZ_RECT   # ArrowDown twice + Enter: the SECOND of the two hits
    assert closed == {"hidden": True, "value": "Sis"}


def test_no_result_says_so_and_keeps_the_frame(server):
    calls = []
    with sync_playwright() as p:
        b, page, errs = open_search_page(p, server, Api())
        page.route(SEARCH_ROUTE, search_route([], calls))
        type_into(page, "Sisseln")
        page.wait_for_function("!document.querySelector('#searchmsg').hidden", timeout=5000)
        got = page.evaluate("""() => ({ msg: document.querySelector('#searchmsg').textContent, listHidden: document.querySelector('#results').hidden,
            rect: window.__ed.rect(), q: !document.querySelector('#q').disabled })""")
        b.close()
    assert errs == []
    assert got == {"msg": "No place found.", "listHidden": True, "rect": EHR, "q": True}


def test_an_unreachable_search_says_so_and_keeps_the_frame(server):
    with sync_playwright() as p:
        b, page, errs = open_search_page(p, server, Api())
        page.route(SEARCH_ROUTE, lambda r: r.abort())   # the request never arrives
        type_into(page, "Sisseln")
        page.wait_for_function("!document.querySelector('#searchmsg').hidden", timeout=5000)
        got = page.evaluate("""() => ({ msg: document.querySelector('#searchmsg').textContent, rect: window.__ed.rect(),
            build: document.querySelector('#buildbtn').disabled, q: !document.querySelector('#q').disabled })""")
        b.close()
    assert errs == []
    assert got == {"msg": "The search is not available right now. Try again later.", "rect": EHR, "build": False, "q": True}


def test_enter_picks_the_first_hit_without_arrows(server):
    calls = []
    with sync_playwright() as p:
        b, page, errs = open_search_page(p, server, Api())
        page.route(SEARCH_ROUTE, search_route([PLZ], calls))
        type_into(page, "4334")
        page.keyboard.press("Enter")   # still inside the debounce: Enter flushes the query and picks the first hit
        page.wait_for_function("(r) => JSON.stringify(window.__ed.rect()) !== JSON.stringify(r)", arg=EHR, timeout=5000)
        got = page.evaluate("() => ({ rect: window.__ed.rect(), q: document.querySelector('#q').value })")
        page.wait_for_timeout(600)   # a leaked debounce timer would fire a second request by now
        b.close()
    assert errs == []
    assert len(calls) == 1
    assert got == {"rect": SISS_RECT, "q": "4334 Sisseln"}


def test_a_running_build_disables_the_search(server):
    with sync_playwright() as p:
        b, page, errs = open_search_page(p, server, Api(post=(200, job("ready", "done"))))
        before = page.evaluate("() => !document.querySelector('#q').disabled")
        page.click("#buildbtn")
        page.wait_for_function("() => window.__ed.state() === 'done'", timeout=20000)
        after = page.evaluate("() => ({ d: document.querySelector('#q').disabled, listHidden: document.querySelector('#results').hidden })")
        b.close()
    assert errs == []
    assert before is True
    assert after == {"d": True, "listHidden": True}


def test_german_texts_phone_layout_and_lang_parameter(server):
    calls = []
    with sync_playwright() as p:
        b, page, errs = open_search_page(p, server, Api(), viewport=(390, 800), lang="de")
        page.route(SEARCH_ROUTE, search_route([SISS], calls))
        static = page.evaluate("""() => ({ ph: document.querySelector('#q').placeholder, aria: document.querySelector('#q').getAttribute('aria-label') })""")
        type_into(page, "Sisseln")
        page.wait_for_function("() => document.querySelectorAll('#results li').length === 1", timeout=5000)
        layout = page.evaluate("() => ({ h: document.querySelector('#q').getBoundingClientRect().height, scrollW: document.documentElement.scrollWidth })")
        b.close()
    assert errs == []
    assert static == {"ph": "Ort oder PLZ", "aria": "Ort oder Postleitzahl suchen"}
    assert parse_qs(urlparse(calls[0]).query)["lang"] == ["de"]
    assert layout["h"] >= 44 and layout["scrollW"] <= 390


def test_umami_gets_the_hit_kind_only_never_the_query(server):
    calls = []
    with sync_playwright() as p:
        b, page, errs = open_search_page(p, server, Api())
        page.route(SEARCH_ROUTE, search_route([SISS], calls))
        type_into(page, "Sisseln")
        page.wait_for_function("() => document.querySelectorAll('#results li').length === 1", timeout=5000)
        page.click("#results li")
        page.wait_for_timeout(3600)   # let the frame settle: the preview reporter adds its own editor-frame event
        events = umami(page)
        b.close()
    assert errs == []
    picks = [c for c in events if c.get("name") == "editor-search"]
    assert len(picks) == 1 and picks[0]["data"] == {"origin": "gg25"}
    assert "Sisseln" not in json.dumps(events)
    assert not re.search(r"26[4-7]\d{4}|12[6-7]\d{4}", json.dumps(events)), json.dumps(events)