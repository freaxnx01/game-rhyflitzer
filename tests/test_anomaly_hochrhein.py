"""#2633: the Hochrhein anomaly report. ?at= starts the first free drive at that pose (a malformed value is ignored);
with a service configured, key X and the patrol's findings are posted to it (a Playwright route stands in for the
receiver here, CORS header included) -- without one nothing leaves the page, and a dead service never stops the patrol.
The token never travels in a URL. Slow (Playwright): run in the foreground, on a GPU browser."""
import json
import re
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

from conftest import start_ready

WORLD = Path(__file__).parents[1] / "data" / "world_hochrhein.json"
MMH_ROUTE = "**/data/terrain_hochrhein.mmh"
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
T = 300000
needs_world = pytest.mark.skipif(not WORLD.exists(), reason="run pipeline/osm.py build first")
AT_SPOT = (1722.2, -442.1)   # #2620: where the car stood at the Schulhausstrasse
SERVICE = "http://127.0.0.1:9"
MANUAL_RE = re.compile(r"^anomalie-hochrhein-\d{8}-\d{6}$")


def open_page(p, server, query=""):
    b = p.chromium.launch(args=ARGS)
    page = b.new_page(viewport={"width": 1280, "height": 720}, locale="en-US", accept_downloads=True)
    page.set_default_timeout(T)   # the checks read the drawn triangles: headless stepping is slow
    page.route(MMH_ROUTE, lambda r: r.fulfill(status=404, body=""))
    page.goto(f"{server}/index.html{query}")
    page.wait_for_function(start_ready(), timeout=T)
    return b, page


def car_pos(page):
    pos = page.evaluate("() => window.__mm.debug().pos")
    return (pos["x"], pos["z"])


def service_route(page, posts, abort=False):
    """The receiver's stand-in: a CORS-clean 201 for every POST (the preflight answered, too), or a dead line."""
    def handle(route, request):
        if request.method == "OPTIONS":
            route.fulfill(status=204, headers={
                "Access-Control-Allow-Origin": "*",
                "Access-Control-Allow-Methods": "POST, OPTIONS",
                "Access-Control-Allow-Headers": "Content-Type, Authorization",
            })
            return
        posts.append(json.loads(request.post_data) if request.post_data else None)
        if abort:
            route.abort()
        else:
            route.fulfill(status=201, headers={"Access-Control-Allow-Origin": "*"},
                          content_type="application/json", body='{"ok": true}')
    page.route(f"{SERVICE}/**", handle)


def wait_flushed(page, answers=1):
    page.wait_for_function("(n) => window.__mm.anomaly().queued === 0"
                           " && Object.values(window.__mm.anomaly().results).reduce((a, b) => a + b, 0) >= n",
                           arg=answers)


def wait_next_second(page):
    second = page.evaluate("() => new Date().getSeconds()")
    page.wait_for_function("(s) => new Date().getSeconds() !== s", arg=second, timeout=3000)


@needs_world
def test_at_starts_the_first_free_drive_at_that_pose(server):
    with sync_playwright() as p:
        b, page = open_page(p, server, "?at=1722.2,-442.1,2.36")
        try:
            page.click("#cruisebtn")
            x, z = car_pos(page)
            assert abs(x - AT_SPOT[0]) < 2 and abs(z - AT_SPOT[1]) < 2, (x, z)
        finally:
            b.close()


@needs_world
def test_a_malformed_at_is_ignored(server):
    with sync_playwright() as p:
        b, page = open_page(p, server, "?at=1,2")
        try:
            before = car_pos(page)   # the start screen's car, at the default start
            page.click("#cruisebtn")
            after = car_pos(page)
            assert abs(after[0] - before[0]) < 1 and abs(after[1] - before[1]) < 1, (before, after)
        finally:
            b.close()


@needs_world
def test_patrol_finding_is_posted_with_a_png_and_a_repro_link(server):
    with sync_playwright() as p:
        b, page = open_page(p, server, f"?reportservice={SERVICE}")
        posts = []
        service_route(page, posts)
        try:
            page.evaluate("() => window.__mm.patrolNote({ kind: 'house', id: 4712, x: 12.0, z: -40.5, value: 0.8 })")
            wait_flushed(page)
            assert len(posts) == 1, posts
            body = posts[0]
            assert body["game"] == "hochrhein" and body["kind"] == "house" and body["source"] == "patrol", body
            assert body["id"] == 4712 and abs(body["value"] - 0.8) < 1e-9
            assert "House floats" in body["text"], body["text"]
            assert str(body["png"]).startswith("iVBOR"), str(body.get("png"))[:20]
            assert "?at=" in body["repro"], body["repro"]
            assert body["version"] == page.evaluate("() => window.GAME_VERSION || '0.0.0'")
            assert body["run"], body["run"]
            assert isinstance(body["pose"]["x"], (int, float)) and isinstance(body["pose"]["z"], (int, float))
        finally:
            b.close()


@needs_world
def test_patrol_finding_pose_and_repro_are_the_findings_not_the_cars(server):
    import math
    with sync_playwright() as p:
        b, page = open_page(p, server, f"?reportservice={SERVICE}")
        posts = []
        service_route(page, posts)
        try:
            cx, cz = car_pos(page)
            fx, fz = cx + 80.0, cz + 10.0   # a finding well out of the car's reach
            grid_before = page.evaluate("() => window.__mm.groundGrid().shown")
            page.evaluate("(f) => window.__mm.patrolNote({ kind: 'roadGap', id: 'far', x: f[0], z: f[1], value: 0.9 })", [fx, fz])
            wait_flushed(page)
            assert len(posts) == 1, posts
            body = posts[0]
            assert body["pose"]["x"] == fx and body["pose"]["z"] == fz, body["pose"]
            at = [float(v) for v in body["repro"].split("?at=")[1].split("&")[0].split(",")]
            assert math.hypot(at[0] - fx, at[1] - fz) <= 45, (at, fx, fz)
            toward = math.atan2(fz - at[1], fx - at[0])
            assert abs(math.atan2(math.sin(at[2] - toward), math.cos(at[2] - toward))) < 0.1, (at, toward)
            assert abs(body["pose"]["heading"] - at[2]) < 0.01, body["pose"]
            assert str(body["png"]).startswith("iVBOR")
            assert page.evaluate("() => window.__mm.groundGrid().shown") == grid_before   # the player's grid is back as it was
            same = page.evaluate("""async (f) => { const before = window.__mm.cam().d, pending = window.__mm.anomalyShot({ kind: 'roadGap', id: 'x', x: f[0], z: f[1], value: 1 });
              const after = window.__mm.cam().d;   // the camera is put back before the snapshot's promise settles, no frame in between
              const shot = await pending; return { aimed: shot.aimed, moved: Math.max(...before.map((v, i) => Math.abs(v - after[i]))) }; }""", [fx, fz])
            assert same["aimed"] and same["moved"] < 1e-6, same   # the shot aims the camera at the finding, then puts it back
        finally:
            b.close()


@needs_world
@pytest.mark.parametrize("kind", ["sunk", "stuck", "fall"])
def test_a_car_bound_shot_is_the_chase_view_not_a_black_frame(server, kind):
    """The patrol tooling asks for the shot outside the render task; the canvas has no preserveDrawingBuffer, so without a
    frame drawn first the car's own kinds (chase view, not aimed) came out uniformly black."""
    with sync_playwright() as p:
        b, page = open_page(p, server, f"?reportservice={SERVICE}")
        try:
            cx, cz = car_pos(page)
            stats = page.evaluate("""async (f) => {
              const shot = await window.__mm.anomalyShot(f);
              const img = new Image(); img.src = 'data:image/png;base64,' + shot.png; await img.decode();
              const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
              const x = c.getContext('2d'); x.drawImage(img, 0, 0);
              const d = x.getImageData(0, 0, c.width, c.height).data; let max = 0;
              for (let i = 0; i < d.length; i += 4) max = Math.max(max, d[i], d[i + 1], d[i + 2]);
              return { aimed: shot.aimed, max };
            }""", {"kind": kind, "id": "black", "x": cx, "z": cz, "value": 1})
            assert not stats["aimed"], stats
            assert stats["max"] > 16, stats   # a cleared drawing buffer is all zero
        finally:
            b.close()


@needs_world
def test_a_restored_finding_is_reported_again_once_per_run(server):
    seeded = json.dumps([{"kind": "house", "id": 4711, "x": 12.0, "z": -40.5, "value": 0.8, "key": "house:4711"}])
    with sync_playwright() as p:
        b, page = open_page(p, server, f"?reportservice={SERVICE}")
        posts = []
        service_route(page, posts)
        try:
            # seeded the way test_patrol_mode seeds its stored list: a setItem and a reload -- the game restores
            # the stored findings at load. (A page.add_init_script never reached the page on the GPU browser.)
            page.evaluate("(stored) => localStorage.setItem('mm.patrolFindings', stored)", seeded)
            page.reload()
            page.wait_for_function(start_ready(), timeout=T)
            assert page.evaluate("() => window.__mm.patrol.findings.length") == 1   # the stored list is back
            for _ in range(2):
                page.evaluate("() => window.__mm.patrolNote({ kind: 'house', id: 4711, x: 12.0, z: -40.5, value: 0.8 })")
            wait_flushed(page)
            page.wait_for_timeout(500)   # a second POST of the same kind:id would have landed by now
            assert len(posts) == 1, posts
            assert posts[0]["id"] == 4711 and posts[0]["game"] == "hochrhein"
        finally:
            b.close()


@needs_world
def test_a_roadgap_warning_stays_local(server):
    with sync_playwright() as p:
        b, page = open_page(p, server, f"?reportservice={SERVICE}")
        posts = []
        service_route(page, posts)
        try:
            page.evaluate("() => window.__mm.patrolNote({ kind: 'roadGap', id: '70,-19', x: 1684.0, z: -439.0, value: 0.2 })")
            page.wait_for_timeout(700)   # a warning is never even queued
            assert page.evaluate("() => window.__mm.patrol.findings.some((f) => f.kind === 'roadGap' && f.value === 0.2)")
            assert page.evaluate("() => window.__mm.anomaly()")["queued"] == 0
            assert posts == []
            page.evaluate("() => window.__mm.patrolNote({ kind: 'roadGap', id: '71,-19', x: 1700.0, z: -439.0, value: 0.5 })")
            wait_flushed(page)
            assert len(posts) == 1 and posts[0]["kind"] == "roadGap" and posts[0]["value"] == 0.5, posts
        finally:
            b.close()


@needs_world
def test_x_saves_the_photo_and_reports_the_frame(server):
    with sync_playwright() as p:
        b, page = open_page(p, server, f"?reportservice={SERVICE}")
        posts = []
        service_route(page, posts)
        try:
            page.click("#cruisebtn")
            with page.expect_download(timeout=120000):
                page.keyboard.press("KeyX")     # the photo is still downloaded
            wait_flushed(page)
            assert len(posts) == 1, posts
            body = posts[0]
            assert body["kind"] == "manual" and body["source"] == "manual", body
            assert MANUAL_RE.match(str(body["id"])), body["id"]
            assert str(body["png"]).startswith("iVBOR")
            assert "?at=" in body["repro"], body["repro"]
            page.wait_for_function("() => (window.__mm.toast().text || '') === 'Anomaly reported'")

            # the pause menu's X reports the same frame, too
            page.keyboard.press("KeyP")
            page.wait_for_function("() => !document.querySelector('#pause').hidden", timeout=120000)
            wait_next_second(page)   # the manual id is per second: let it tick so this is a second report
            with page.expect_download(timeout=120000):
                page.keyboard.press("KeyX")
            wait_flushed(page, 2)
            assert len(posts) == 2 and posts[1]["kind"] == "manual", posts
            assert MANUAL_RE.match(str(posts[1]["id"])), posts[1]["id"]
        finally:
            b.close()


@needs_world
def test_without_a_service_nothing_is_posted(server):
    with sync_playwright() as p:
        b, page = open_page(p, server)
        reports = []
        page.on("request", lambda r: reports.append(r.url) if "/report" in r.url else None)
        try:
            page.click("#cruisebtn")
            with page.expect_download(timeout=120000):
                page.keyboard.press("KeyX")   # X still saves the photo
            page.evaluate("() => window.__mm.patrolNote({ kind: 'house', id: 4713, x: 12.0, z: -40.5, value: 0.8 })")
            assert page.evaluate("() => window.__mm.patrol.findings.some((f) => f.kind === 'house')")
            page.wait_for_timeout(700)
            assert page.evaluate("() => window.__mm.anomaly()") == {"on": False, "queued": 0, "results": {}}
            assert reports == []
        finally:
            b.close()


@needs_world
def test_a_dead_service_does_not_stop_the_patrol(server):
    with sync_playwright() as p:
        b, page = open_page(p, server, f"?reportservice={SERVICE}")
        posts = []
        service_route(page, posts, abort=True)
        try:
            assert page.evaluate("() => window.__mm.patrol.start({ r: 150 })") is True
            page.evaluate("() => window.__mm.patrolNote({ kind: 'house', id: 4714, x: 12.0, z: -40.5, value: 0.8 })")
            before = page.evaluate("() => window.__mm.patrol.progress")
            sim = page.evaluate("() => window.__mm.patrolSim(5)")
            assert sim["running"] is True and sim["progress"] > before, (sim, before)
            assert page.evaluate("() => window.__mm.patrol.findings.some((f) => f.kind === 'house')")   # still listed
            page.wait_for_function("() => window.__mm.anomaly().results.failed >= 1")   # the POST was tried, in vain
        finally:
            b.close()


@needs_world
def test_patrol_grid_shows_the_ground_grid_with_the_debug_panel_closed(server):
    """Route shots want the grid but not the panel: the panel covers the frame and draws its other layers into it."""
    with sync_playwright() as p:
        b, page = open_page(p, server)
        try:
            assert page.evaluate("() => window.__mm.debug().on") is False
            page.evaluate("() => window.__mm.patrolGrid(true)")
            page.wait_for_function("() => window.__mm.groundGrid().shown", timeout=T)
            assert page.evaluate("() => window.__mm.debug().on") is False, "the panel stays closed"
            assert page.evaluate("() => window.__mm.groundGrid().segments") > 0
            page.evaluate("() => window.__mm.patrolGrid(false)")
            assert page.evaluate("() => window.__mm.groundGrid().shown") is False
        finally:
            b.close()


RED_PIXELS = """async (f) => {
  const shot = await window.__mm.anomalyShot(f);
  const img = new Image(); img.src = 'data:image/png;base64,' + shot.png; await img.decode();
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
  const x = c.getContext('2d'); x.drawImage(img, 0, 0);
  const d = x.getImageData(0, 0, c.width, c.height).data; const w = c.width, h = c.height;
  let above = 0, below = 0, total = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i] < 200 || d[i + 1] > 110 || d[i + 2] > 100) continue;   // the arrow's 0xff3b30, not fog- or tone-shifted
    const px = (i / 4) % w, py = Math.floor(i / 4 / w);
    total++;
    if (Math.abs(px - w / 2) < w / 12) { if (py < h / 2) above++; else below++; }
  }
  return { aimed: shot.aimed, above, below, total };
}"""


@needs_world
@pytest.mark.parametrize("kind", ["house", "roadGap"])
def test_an_aimed_shot_marks_the_spot_with_a_red_arrow_and_leaves_nothing_in_the_scene(server, kind):
    with sync_playwright() as p:
        b, page = open_page(p, server, f"?reportservice={SERVICE}")
        try:
            cx, cz = car_pos(page)
            finding = {"kind": kind, "id": "mark", "x": cx + 60.0, "z": cz + 10.0, "value": 1}
            stats = page.evaluate(RED_PIXELS, finding)
            assert stats["aimed"] and stats["above"] > 30, stats   # the column/cone stand over the centre, where the target is
            assert page.evaluate("() => window.__mm.patrolMarkShown()") is False   # the player's scene is as before
            plain = page.evaluate(RED_PIXELS, {**finding, "kind": "fall"})   # a car-bound kind is the chase view: no mark
            assert not plain["aimed"] and plain["above"] == 0, plain
        finally:
            b.close()


@needs_world
def test_the_arrow_tip_stands_1m_over_the_drawn_ground_or_the_findings_own_height(server):
    """Not over the aim point (a house is aimed 2 m up), and not lower: it would hide the grid's red post at the spot."""
    with sync_playwright() as p:
        b, page = open_page(p, server, f"?reportservice={SERVICE}")
        try:
            cx, cz = car_pos(page)
            x, z = cx + 60.0, cz + 10.0
            page.evaluate("(f) => window.__mm.anomalyShot({ kind: 'house', id: 'tip', x: f[0], z: f[1], value: 1 })", [x, z])
            tip = page.evaluate("() => window.__mm.patrolMarkTip()")
            ground = page.evaluate("(f) => window.__mm.ground(f[0], f[1], 1e4)", [x, z])
            assert tip["x"] == x and tip["z"] == z and abs(tip["y"] - (ground + 1)) < 1e-6, (tip, ground)
            page.evaluate("(f) => window.__mm.anomalyShot({ kind: 'deck', id: 'tip', x: f[0], z: f[1], y: 123.0, value: 1 })", [x, z])
            assert abs(page.evaluate("() => window.__mm.patrolMarkTip()")["y"] - 124.0) < 1e-6
        finally:
            b.close()


RED_IN_PNG = """async (png) => {
  const img = new Image(); img.src = 'data:image/png;base64,' + png; await img.decode();
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
  const x = c.getContext('2d'); x.drawImage(img, 0, 0);
  const d = x.getImageData(0, 0, c.width, c.height).data; let n = 0;
  for (let y = 0; y < c.height / 2; y++) for (let px = Math.floor(c.width * 5 / 12); px < c.width * 7 / 12; px++) {
    const i = (y * c.width + px) * 4; if (d[i] >= 200 && d[i + 1] <= 110 && d[i + 2] <= 100) n++;
  }
  return n;
}"""


@needs_world
def test_a_manual_shot_in_the_frame_of_an_aimed_one_shows_the_players_view(server):
    with sync_playwright() as p:
        b, page = open_page(p, server, f"?reportservice={SERVICE}")
        posts = []
        service_route(page, posts)
        try:
            page.click("#cruisebtn")
            cx, cz = car_pos(page)
            with page.expect_download(timeout=120000):   # both in one task: the next frame flushes the finding and the photo
                page.evaluate("""(f) => {
                  window.__mm.patrolNote({ kind: 'house', id: 'both', x: f[0], z: f[1], value: 1 });
                  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyX', key: 'x', bubbles: true }));
                }""", [cx + 60.0, cz + 10.0])
            wait_flushed(page, 2)
            shots = {body["kind"]: body["png"] for body in posts}
            assert [body["kind"] for body in posts] == ["manual", "house"], [body["kind"] for body in posts]
            assert page.evaluate(RED_IN_PNG, shots["house"]) > 30
            assert page.evaluate(RED_IN_PNG, shots["manual"]) == 0
        finally:
            b.close()
