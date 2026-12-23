"""#538: what the game tells Umami. window.umami is stubbed by an init script, the real g.js is fulfilled empty, so the
tests never reach the real Umami. Hand-traced layout (world and terrain blocked): fast and deterministic."""
from playwright.sync_api import sync_playwright

from test_carselect import SETTLED
from test_hideout import into_room, needs_world, ride
from test_world import make_world, needs_ehr

ANALYTICS_WID = "aabbccddeeff"

ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
READY = "() => window.__mm && window.__mm.sim && document.querySelector('#worldstatus')?.textContent"
STUB = ("window.__umami = []; window.umami = { track: (a, b) => { window.__umami.push(typeof a === 'function' "
        "? { pageview: a({ website: 'w', url: location.pathname + location.search, title: 'T' }) } : { name: a, data: b }); } };")


def boot(p, server, query="", real_world=False):
    b = p.chromium.launch(args=ARGS)
    ctx = b.new_context(viewport={"width": 1280, "height": 720}, locale="en-US")
    ctx.add_init_script(STUB)
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.route("**/stats.freaxnx01.ch/**", lambda r: r.fulfill(status=200, content_type="text/javascript", body=""))
    if not real_world:   # #1171: the Hübel is swisstopo's hill, so its test needs the real world
        page.route("**/data/terrain_*.mmh", lambda r: r.fulfill(status=404, body=""))
        page.route("**/data/world_hochrhein.json", lambda r: r.fulfill(status=404, body=""))
    page.goto(f"{server}/index.html{query}")
    page.wait_for_function(READY, timeout=240000)
    return b, page, errors


def calls(page):
    return page.evaluate("() => window.__umami")


def named(page, name):
    return [c["data"] for c in calls(page) if c.get("name") == name]


def test_pageview_keeps_only_the_path_and_campaign_tags_and_game_ready_names_the_query_vehicle(server):
    with sync_playwright() as p:
        b, page, errors = boot(p, server, "?vehicle=delorean&world=secret123&utm_source=nfz")
        pv = [c["pageview"] for c in calls(page) if "pageview" in c]
        ready = named(page, "game-ready")
        everything = str(calls(page)); b.close()
    assert not errors
    assert len(pv) == 1 and pv[0]["url"] == "/index.html?utm_source=nfz"
    assert len(ready) == 1 and ready[0]["vehicle"] == "delorean" and ready[0]["vehicle_source"] == "query"
    assert ready[0]["region"] in ("hochrhein", "ehrendingen", "world")
    assert "secret123" not in everything


def test_start_sends_mode_start_and_a_garage_swap_sends_vehicle(server):
    with sync_playwright() as p:
        b, page, errors = boot(p, server, "?vehicle=delorean")
        page.evaluate("() => window.__mm.openCarSel()"); page.click("#csnext")
        page.wait_for_function(SETTLED, timeout=240000)      # #830: every car but the DeLorean is a glTF one; a model still arriving holds up the loop that reports the change
        page.wait_for_function("() => window.__umami.some((c) => c.name === 'vehicle')", timeout=10000)
        vehicle = named(page, "vehicle")
        page.click("#csback"); page.click("#startbtn")
        page.wait_for_function("() => window.__umami.some((c) => c.name === 'mode-start')", timeout=10000)
        start = named(page, "mode-start"); b.close()
    assert not errors
    assert len(vehicle) == 1 and vehicle[0]["previous"] == "delorean" and vehicle[0]["vehicle"] != "delorean"
    assert len(start) == 1 and start[0]["previous"] == "none" and start[0]["mode"] != "unknown"
    assert start[0]["vehicle"] == vehicle[0]["vehicle"]


def test_a_blocked_umami_never_breaks_the_game(server):
    with sync_playwright() as p:
        b = p.chromium.launch(args=ARGS)
        page = b.new_context(viewport={"width": 1280, "height": 720}).new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.route("**/stats.freaxnx01.ch/**", lambda r: r.abort())
        page.route("**/data/terrain_*.mmh", lambda r: r.fulfill(status=404, body=""))
        page.route("**/data/world_hochrhein.json", lambda r: r.fulfill(status=404, body=""))
        page.goto(f"{server}/index.html")
        page.wait_for_function(READY, timeout=240000)
        page.click("#startbtn"); page.wait_for_timeout(500); b.close()
    assert not errors


@needs_world
def test_a_ring_and_room_visit_is_counted_once_each(server):
    """#1171: down the lift to ring 1 and into the Eiffel room: one hideout-ring and one hideout-room (repeats: node tests)."""
    with sync_playwright() as p:
        b, page, errors = boot(p, server, real_world=True)
        page.click("#startbtn", timeout=180000)
        h = page.evaluate("() => window.__mm.hideout()")
        ride(page, h, "ring"); into_room(page, 0, "eiffel")
        page.wait_for_function("() => window.__umami.some((c) => c.name === 'hideout-room')", timeout=30000)
        page.wait_for_timeout(3000)
        rings, rooms = named(page, "hideout-ring"), named(page, "hideout-room"); b.close()
    assert not errors
    assert rings == [{"ring": 1}]
    assert len(rooms) == 1 and rooms[0]["ring"] == 1 and rooms[0]["room"]


@needs_ehr
def test_a_generated_world_sends_its_gemeinde_names_but_never_its_id(server, world_host):
    """#1100: Umami can tell which built world was played, by the pipeline's Gemeinde names; the id stays out."""
    url, root = world_host
    make_world(root, ANALYTICS_WID, name="Testdorf")
    with sync_playwright() as p:
        b, page, errors = boot(p, server, f"?worldhost={url}&world={ANALYTICS_WID}")
        ready = named(page, "game-ready")
        everything = str(calls(page)); b.close()
    assert not errors
    assert len(ready) == 1 and ready[0]["region"] == "world" and ready[0]["world"] == "Testdorf"
    assert ANALYTICS_WID not in everything


@needs_world
def test_a_jump_to_an_address_named_landmark_sends_only_address(server):
    """#1094: Bodenackerstrasse 6 is a landmark whose name is also a street address; Umami must never see the house number."""
    with sync_playwright() as p:
        b, page, errors = boot(p, server, real_world=True)
        page.click("#startbtn", timeout=180000)
        page.keyboard.press("KeyJ")
        page.keyboard.type("Bodenackerstrasse 6")
        page.keyboard.press("Enter")
        page.wait_for_function("() => window.__umami.some((c) => c.name === 'jump')", timeout=30000)
        jumps = named(page, "jump")
        b.close()
    assert jumps == [{"target": "address"}] and not errors


def test_a_minute_of_play_sends_one_playing_event(server):
    """#1365: with the tab visible and input every few seconds, one 'playing' event arrives after a minute of play."""
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
        for i in range(16):   # 80 s of mouse moves over the canvas, one every 5 s
            page.mouse.move(400 + (i % 2) * 20, 300)
            page.wait_for_timeout(5000)
            if named(page, "playing"):
                break
        playing = named(page, "playing"); b.close()
    assert not errors
    assert playing and playing[0] == {"minute": 1}
