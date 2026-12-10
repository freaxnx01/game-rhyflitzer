"""#105: damage rises with impact strength; at 100 % the wheels fall off, the engine smokes, the car is dead and 3 s later a new
car stands on the last road position; the race clock runs on. Hand-traced layout. Slow (Playwright): run in the foreground."""
import pytest
from playwright.sync_api import sync_playwright

MMH_ROUTE = "**/data/terrain_hochrhein.mmh"
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
T = 120000
CRASH = "() => window.__mm.sim(1236.5, -127, Math.PI, 15, 1.6, [])"      # island at x 1217.4: strength 0.397 -> 11.9 % damage


def open_hand(p, server, start=False):
    b = p.chromium.launch(args=ARGS)
    page = b.new_context(viewport={"width": 640, "height": 360}, locale="en-US").new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.route(MMH_ROUTE, lambda r: r.fulfill(status=404, body=""))
    page.route("**/data/world_hochrhein.json", lambda r: r.fulfill(status=404, body=""))
    page.goto(f"{server}/index.html")
    page.wait_for_function("() => window.__mm && window.__mm.sim && document.querySelector('#worldstatus')?.textContent", timeout=240000)
    if start:
        page.click("#startbtn", timeout=T)
    return b, page, errors


def dmg(page):
    return page.evaluate("() => window.__mm.damage()")


def wait_frames(page, n=5):
    f = page.evaluate("() => window.__mm.pause().frame")
    page.wait_for_function(f"() => window.__mm.pause().frame >= {f + n}", timeout=T)


SETTLE_INIT = "(n) => { window.__settle = { last: null, same: 0, n: n, result: null }; }"
SETTLE_POLL = """() => {
  const s = window.__settle;
  const g = window.__mm.gpu(), key = JSON.stringify(g);
  if (key === s.last) s.same += 1; else { s.same = 0; s.last = key; }
  if (s.same >= s.n) { s.result = g; return true; }
  return false;
}"""


def settled_gpu(page, frames=20, timeout=120000):
    """#1745: renderer.info.memory moves for ~3-6 frames after a wreck (uploads); read it once it held still for `frames` frames.

    Polls via wait_for_function (which honors `timeout`) rather than a bespoke
    requestAnimationFrame Promise inside evaluate() (which does not), so a GPU
    that never stabilizes fails cleanly within the budget instead of hanging.
    """
    page.evaluate(SETTLE_INIT, frames)
    page.wait_for_function(SETTLE_POLL, timeout=timeout)
    return page.evaluate("() => window.__settle.result")


def test_a_hit_costs_damage_by_strength_and_a_slow_bump_is_free(server):
    with sync_playwright() as p:
        b, page, errors = open_hand(p, server)
        page.evaluate("() => window.__mm.setDamage(0)")
        page.evaluate(CRASH)
        hard = dmg(page)["dmg"]
        page.evaluate("() => window.__mm.setDamage(0)")
        page.evaluate("() => window.__mm.sim(1219, -127, Math.PI, 2.9, 1, [])")     # 1.6 m short of the island, under 3 m/s on arrival
        soft = dmg(page)["dmg"]
        b.close()
    assert hard == pytest.approx(0.119, abs=0.01), hard
    assert soft == 0, soft
    assert not errors, errors


def test_contact_is_charged_once_not_every_frame(server):
    """Gas held into the island for 4 s: one hard hit, then pressing against it (under 3 m/s) must cost nothing more."""
    with sync_playwright() as p:
        b, page, _ = open_hand(p, server)
        page.evaluate("() => window.__mm.setDamage(0)")
        page.evaluate("() => window.__mm.sim(1236.5, -127, Math.PI, 15, 4, ['KeyW'])")
        held = dmg(page)["dmg"]
        b.close()
    assert held < 0.35, held      # one hit of strength ~0.9 is 0.27; 240 steps of the old per-step formula would have wrecked it


def test_heavier_vehicle_takes_less(server):
    with sync_playwright() as p:
        b, page, _ = open_hand(p, server)
        page.evaluate("() => window.__mm.setDamage(0)")
        page.evaluate(CRASH)
        light = dmg(page)["dmg"]
        page.evaluate("() => { const c = window.__mm.vehicles().compact; c.mass = 8; window.__mm.setVehicle(c); window.__mm.setDamage(0); }")
        page.evaluate(CRASH)
        heavy = dmg(page)["dmg"]
        b.close()
    assert heavy == pytest.approx(light / 8, rel=0.1), (light, heavy)


SEQUENCE = """() => {
  const m = window.__mm;
  m.setDamage(0.95);
  const safe = [...m.damage().safe];
  m.sim(1236.5, -127, Math.PI, 15, 1.6, []);
  const hit = m.damage();
  m.wreckSim(1.5);
  const mid = m.damage(), car = m.car();
  const ground = mid.wheels.map((w) => m.ground(w.x, w.z, w.y));
  const speedAfter = m.sim(1836, -292, 0, 0, 2.5, ['KeyW']).speed;      // gas held on the straight: a wreck does not drive
  m.wreckSim(1.6);                                                     // 3.1 s in all: the new car
  return { safe, hit, speedAfter, mid, car, ground, end: m.damage(), carEnd: m.car() };
}"""


def test_wreck_sequence(server):
    with sync_playwright() as p:
        b, page, errors = open_hand(p, server)
        r = page.evaluate(SEQUENCE)
        b.close()
    assert r["hit"]["wrecked"] and r["hit"]["dmg"] == 1 and r["hit"]["wheelsOff"] == 4, r["hit"]
    assert r["speedAfter"] < 1.0, r["speedAfter"]
    assert r["mid"]["smoke"] > 0, r["mid"]
    for w, ground in zip(r["mid"]["wheels"], r["ground"]):
        assert w["y"] >= ground - 0.01, (w, ground)          # never below the ground
    assert max(abs(w["x"] - r["car"]["x"]) + abs(w["z"] - r["car"]["z"]) for w in r["mid"]["wheels"]) > 2, "the wheels flew off the car"
    assert not r["end"]["wrecked"] and r["end"]["dmg"] == 0 and r["end"]["wheelsOff"] == 0, r["end"]
    assert (r["carEnd"]["x"], r["carEnd"]["z"]) == pytest.approx(tuple(r["safe"][:2]), abs=0.5), (r["carEnd"], r["safe"])
    assert not errors, errors


def test_f_is_ignored_during_a_wreck(server):
    with sync_playwright() as p:
        b, page, _ = open_hand(p, server, start=True)       # F only works once the start screen is gone
        page.evaluate("() => window.__mm.setDamage(1)")
        assert dmg(page)["wrecked"]
        page.keyboard.press("KeyF")
        flying = page.evaluate("() => window.__mm.fly().on")
        b.close()
    assert flying is False


def test_r_ends_a_wreck_at_once(server):
    with sync_playwright() as p:
        b, page, _ = open_hand(p, server)
        page.evaluate("() => window.__mm.setDamage(1)")
        page.keyboard.press("KeyR")
        d = dmg(page)
        b.close()
    assert not d["wrecked"] and d["dmg"] == 0 and d["wheelsOff"] == 0, d


def test_r_without_a_wreck_keeps_the_damage(server):
    with sync_playwright() as p:
        b, page, _ = open_hand(p, server)
        page.evaluate("() => window.__mm.setDamage(0.4)")
        page.keyboard.press("KeyR")
        d = dmg(page)
        b.close()
    assert d["dmg"] == pytest.approx(0.4, abs=0.001), d


def test_changing_the_vehicle_during_a_wreck_ends_it_cleanly(server):
    """The pause menu's Change vehicle rebuilds the car (buildCar): the detached wheels must not be left behind in the scene."""
    with sync_playwright() as p:
        b, page, errors = open_hand(p, server)
        page.evaluate("() => window.__mm.setDamage(1)")
        page.evaluate("() => { const c = window.__mm.vehicles().delorean; window.__mm.setVehicle(c); }")
        d = dmg(page)
        b.close()
    assert not d["wrecked"] and d["wheelsOff"] == 0 and d["dmg"] == 0, d
    assert not errors, errors


def test_the_race_clock_runs_through_a_wreck_and_a_pause_freezes_it(server):
    with sync_playwright() as p:
        b, page, _ = open_hand(p, server, start=True)
        page.keyboard.down("Space")
        page.wait_for_function("() => window.__mm.pause().state === 'racing' && window.__mm.pause().t > 0.3", timeout=T)
        page.evaluate("() => window.__mm.setDamage(1)")
        t0 = page.evaluate("() => window.__mm.pause().t")
        wait_frames(page, 10)
        t1 = page.evaluate("() => window.__mm.pause().t")
        assert t1 > t0, (t0, t1)
        assert page.evaluate("() => window.__mm.raceFlags().jumped") is False
        page.keyboard.press("Escape")
        page.keyboard.up("Space")
        page.wait_for_function("() => window.__mm.pause().on", timeout=T)
        w0 = dmg(page)
        wait_frames(page, 10)
        w1 = dmg(page)
        b.close()
    assert w0["t"] == w1["t"] and w0["wheels"] == w1["wheels"], "countdown and wheels freeze while paused"


def test_hud_shows_the_damage(server):
    with sync_playwright() as p:
        b, page, _ = open_hand(p, server)
        page.evaluate("() => window.__mm.setDamage(0.8)")
        wait_frames(page, 3)
        pct = page.text_content("#dmgpct")
        crit = page.evaluate("() => document.querySelector('#dmg').classList.contains('crit')")
        b.close()
    assert "80" in pct, pct
    assert crit


def test_wreck_and_respawn_leave_gpu_memory_flat(server):
    with sync_playwright() as p:
        b, page, _ = open_hand(p, server)
        page.evaluate("() => { window.__mm.setDamage(1); window.__mm.wreckSim(3.2); }")
        before = settled_gpu(page)      # the first visible puff uploads the sprite quad and the smoke texture once; like test_rebuilds_free_gpu_memory, measure after that (#1745: settled, not after 2 frames)
        for _ in range(2):
            page.evaluate("() => { window.__mm.setDamage(1); window.__mm.wreckSim(3.2); }")
        after = settled_gpu(page)
        b.close()
    assert after == before, (before, after)


LAND = """([h]) => { const m = window.__mm, x = 1236.5, z = -127, g = m.ground(x, z, -Infinity);
  m.setDamage(0); m.sim(x, z, 0, 0, 2.5, [], g + h); return m.damage().dmg; }"""


def test_a_hard_landing_costs_damage_even_inside_the_snap_window(server):
    """#971: the 0.6 m landing snap zeroed vy before landingHurts saw it, so no fall ever hurt (10 m drop: dmg 0 at 20.2 m/s)."""
    with sync_playwright() as p:
        b, page, _ = open_hand(p, server)
        hard = page.evaluate(LAND, [10])
        harder = page.evaluate(LAND, [15])
        b.close()
    assert hard == pytest.approx(0.24, abs=0.03), hard      # sink 20.2 m/s: strength 0.78 x 0.3
    assert harder == pytest.approx(0.30, abs=0.03), harder  # sink 25.3 m/s: full strength


def test_a_jump_sized_landing_stays_free(server):
    """#971 / #969: a Sprungschanze jump lands at ~15 m/s (a 6 m drop is 15.4); only a fall from a high edge hurts."""
    with sync_playwright() as p:
        b, page, _ = open_hand(p, server)
        soft = page.evaluate(LAND, [6])
        b.close()
    assert soft == 0, soft
