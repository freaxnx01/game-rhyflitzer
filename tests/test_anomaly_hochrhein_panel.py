"""The F3 debug panel's report-service block (Meldedienst): URL + token are saved to localStorage and take effect at
once, no reload; the status line follows /health and an authenticated probe; typing in the fields neither drives the
car nor fires game keys. A Playwright route stands in for the receiver. Slow (Playwright): run in the foreground, on a
GPU browser."""
import json

from playwright.sync_api import sync_playwright

from test_anomaly_hochrhein import SERVICE, car_pos, needs_world, open_page, wait_flushed


def stateful_service(page, posts, auth_seen, good_token="secret-token"):
    """/health open, GET /reports/<fp> 401 without the good bearer token else 404 (unknown fingerprint), POST 201.
    Every Authorization header lands in auth_seen."""
    cors = {"Access-Control-Allow-Origin": "*"}

    def handle(route, request):
        if request.method == "OPTIONS":
            route.fulfill(status=204, headers={**cors, "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
                                               "Access-Control-Allow-Headers": "Content-Type, Authorization"})
            return
        path = request.url[len(SERVICE):]
        auth = request.headers.get("authorization")
        if request.method == "GET" and path == "/health":
            route.fulfill(status=200, headers=cors, content_type="application/json", body='{"ok": true}')
        elif request.method == "GET":
            auth_seen.append(auth)
            code = 404 if auth == f"Bearer {good_token}" else 401
            route.fulfill(status=code, headers=cors, content_type="application/json", body="{}")
        else:
            auth_seen.append(auth)
            posts.append(json.loads(request.post_data))
            route.fulfill(status=201, headers=cors, content_type="application/json", body='{"ok": true}')
    page.route(f"{SERVICE}/**", handle)


def status_is(page, text):
    page.wait_for_function("(t) => document.querySelector('#debugrepstatus').textContent === t", arg=text)


@needs_world
def test_f3_panel_sets_the_report_service_and_token_without_a_reload(server):
    with sync_playwright() as p:
        b, page = open_page(p, server)
        posts, auth_seen = [], []
        stateful_service(page, posts, auth_seen)
        try:
            page.click("#cruisebtn")
            page.keyboard.press("F3")
            page.wait_for_selector("#debugrepurl", state="visible")
            status_is(page, "off")

            # typing does not drive the car nor fire game keys
            before = car_pos(page)
            page.click("#debugrepurl")
            page.keyboard.type("wasdxcvb")
            page.keyboard.press("ArrowUp")
            page.keyboard.press("Space")
            page.fill("#debugrepurl", "")
            page.wait_for_timeout(600)
            after = car_pos(page)
            assert abs(after[0] - before[0]) < 0.5 and abs(after[1] - before[1]) < 0.5, (before, after)

            # a foreign host is refused and stores nothing
            page.fill("#debugrepurl", "https://evil.example")
            page.click("#debugrepsave")
            status_is(page, "Address not allowed")
            assert page.evaluate("() => localStorage.getItem('anomaly-service')") is None

            # URL without a token
            page.fill("#debugrepurl", SERVICE)
            page.click("#debugrepsave")
            status_is(page, "Token missing")

            # a wrong token
            page.fill("#debugreptoken", "wrong")
            page.click("#debugrepsave")
            status_is(page, "Token wrong")

            # the right token: connected, and X posts with it at once (no reload)
            page.fill("#debugreptoken", "secret-token")
            page.click("#debugrepsave")
            status_is(page, "connected")
            assert page.evaluate("() => document.querySelector('#debugreptoken').value") == ""
            assert page.evaluate("() => window.__mm.anomaly().on") is True
            assert "secret-token" not in page.evaluate("() => JSON.stringify(window.__mm.anomaly())")
            auth_seen.clear()
            with page.expect_download(timeout=120000):
                page.keyboard.press("KeyX")
            wait_flushed(page)
            assert len(posts) == 1 and posts[0]["kind"] == "manual", posts
            assert auth_seen == ["Bearer secret-token"], auth_seen

            # an empty URL turns reporting off again
            page.fill("#debugrepurl", "")
            page.click("#debugrepsave")
            status_is(page, "off")
            assert page.evaluate("() => localStorage.getItem('anomaly-service')") is None
            assert page.evaluate("() => window.__mm.anomaly().on") is False

            # 2026-12-29: the grey placeholder looks filled in -- a token with an empty address takes the default service
            page.fill("#debugreptoken", "secret-token")
            page.click("#debugrepsave")
            assert page.evaluate("() => localStorage.getItem('anomaly-service')") == "https://anomaly.home.freaxnx01.ch"
            assert page.evaluate("() => localStorage.getItem('anomaly-token')") == "secret-token"
            assert page.evaluate("() => document.querySelector('#debugrepurl').value") == "https://anomaly.home.freaxnx01.ch"
        finally:
            b.close()
