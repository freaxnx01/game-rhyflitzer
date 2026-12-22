"""#1419: the de Havilland Venom J-1648 on its display mount at Flugplatz Schupfart -- it stands on the lawn at
(-1020, 4700) nose south, keeps trees off, stops a car driven at its nose, costs two draw calls and at most 4000
triangles, and is gone (and not solid) in 1952. Real world file, terrain blocked (deterministic heights).
Slow (Playwright): run in the foreground."""
import math
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

from test_carselect import ARGS, MMH_ROUTE, wait_frames

WORLD = Path(__file__).parents[1] / "data" / "world_hochrhein.json"
needs_world = pytest.mark.skipif(not WORLD.exists(), reason="run pipeline/osm.py build first")
VENOM_JS = "() => window.__mm.venom()"


def open_page(p, server):
    b = p.chromium.launch(args=ARGS)
    ctx = b.new_context(viewport={"width": 1280, "height": 720}, locale="en-US")
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.route(MMH_ROUTE, lambda r: r.fulfill(status=404, body=""))
    page.goto(f"{server}/index.html")
    page.wait_for_function("() => window.__mm && window.__mm.sim && window.__mm.venom && document.querySelector('#worldstatus')?.textContent", timeout=240000)
    page.click("#startbtn", timeout=180000)
    wait_frames(page)
    return b, page, errors


@needs_world
def test_venom_stands_on_the_lawn_stops_the_car_and_is_gone_in_1952(server):
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        d = page.evaluate(VENOM_JS)
        free = page.evaluate("() => window.__mm.free(-1020, 4700, 1)")
        r = page.evaluate("() => window.__mm.sim(-1020, 4716, -Math.PI / 2, 12, 3)")   # north, at the nose
        page.keyboard.press("Control+y")
        page.wait_for_function("() => window.__mm.era().on", timeout=60000)
        past = page.evaluate(VENOM_JS)
        b.close()
    assert (d["x"], d["z"]) == (-1020, 4700) and abs(d["rot"] - math.pi / 2) < 1e-9, d
    assert d["visible"] and d["colliders"] == 2 and d["solidsOff"] == 0, d
    assert 0 < d["tris"] <= 4000 and d["drawCalls"] == 2, d
    assert free is False and r["z"] > 4703, (free, r)
    assert past["visible"] is False and past["solidsOff"] == 2, past
    assert not errors, errors


@needs_world
def test_venom_is_a_landmark_and_gone_in_1952(server):
    """#1966: J lists the Venom, Enter parks the car by the jet; in 1952 the row is gone."""
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        page.keyboard.press("KeyJ")
        page.keyboard.type("venom")
        listed = page.evaluate("() => window.__mm.jumpList()")
        page.keyboard.press("Enter")
        c = page.evaluate("() => window.__mm.car()")
        page.keyboard.press("Control+y")
        page.wait_for_function("() => window.__mm.era().on", timeout=60000)
        page.keyboard.press("KeyJ")
        page.keyboard.type("venom")
        past = page.evaluate("() => window.__mm.jumpList()")
        b.close()
    assert [r["n"] for r in listed] == ["Venom J-1648", "Venom (ready for take-off)", "Random spot"], listed   # jumpRows() always trails a Random spot row (#1430); the take-off row after the landmark
    assert math.hypot(c["x"] + 1020, c["z"] - 4700) < 25, c
    assert [r["n"] for r in past if r["n"].startswith("Venom")] == [], past
    assert not errors, errors


@needs_world
def test_venom_lettering_sits_on_the_tail_booms(server):
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        d = page.evaluate("""async () => {
          const m = await import('/venommesh.js'), v = await import('/venom.js');
          const pos = m.buildVenom(v.VENOM).children[1].geometry.attributes.position, B = v.VENOM.boom, out = [];
          for (let i = 0; i < pos.count; i++) { const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
            if (x > -3.6 && x < -2.2 && y > 2.4 && y < 2.95 && Math.abs(z) > 1) out.push(Math.hypot(y - B.y, Math.abs(z) - B.z) - v.boomRadius(x)); }
          return out; }""")
        b.close()
    assert len(d) >= 90, len(d)   # two shells of 9 x 5 vertices, non-indexed
    assert all(0.005 <= e <= 0.02 for e in d), (min(d), max(d))
    assert not errors, errors


@needs_world
def test_venom_fences_are_airframe_grey_and_stubs_yellow(server):
    """#2145: the upper-wing fences are in the airframe colour; the under-wing pylon stubs stay yellow."""
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        d = page.evaluate("""async () => {
          const m = await import('/venommesh.js'), v = await import('/venom.js'), THREE = await import('three');
          const geo = m.buildVenom(v.VENOM).children[0].geometry, pos = geo.attributes.position, col = geo.attributes.color, out = {fence: [], stub: []};
          const grey = new THREE.Color(v.VENOM.colours.body), yellow = new THREE.Color(v.VENOM.colours.yellow);
          const W = v.VENOM.wing, F = v.VENOM.fence, zs = v.VENOM.stubs.z;
          for (let i = 0; i < pos.count; i++) { const y = pos.getY(i), az = Math.abs(pos.getZ(i));
            const c = [col.getX(i), col.getY(i), col.getZ(i)];
            if (Math.abs(az - F.z) < 0.1 && y > W.y + W.t / 2 + 0.02) out.fence.push(c);
            if ((Math.abs(az - zs[0]) < 0.1 || Math.abs(az - zs[1]) < 0.1) && y < W.y - W.t / 2) out.stub.push(c);
          }
          return {fence: out.fence, stub: out.stub, grey: [grey.r, grey.g, grey.b], yellow: [yellow.r, yellow.g, yellow.b]};
        }""")
        b.close()
    assert len(d["fence"]) >= 8, d["fence"]
    for c in d["fence"]:
        assert all(abs(c[k] - d["grey"][k]) < 1e-3 for k in range(3)), (c, d["grey"])
    assert len(d["stub"]) >= 8, d["stub"]
    for c in d["stub"]:
        assert all(abs(c[k] - d["yellow"][k]) < 1e-3 for k in range(3)), (c, d["yellow"])
    assert not errors, errors


@needs_world
def test_venom_flame_tip_ends_before_the_tailplane(server):
    """#2145: the outer flame's aft tip, even at the top of the flicker (scale.y 1.2), lies forward of x -4.0 in the jet frame."""
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        d = page.evaluate("""async () => {
          const m = await import('/venommesh.js'), v = await import('/venom.js');
          const g = m.buildVenomJet(v.VENOM), outer = g.getObjectByName('jetflame-outer'), glow = g.getObjectByName('jetflame-glow');
          return {height: outer.geometry.parameters.height, x: outer.parent.position.x, glow: !!glow};
        }""")
        b.close()
    assert d["glow"], d
    assert d["x"] - d["height"] * 1.2 > -4.0, d
    assert not errors, errors
