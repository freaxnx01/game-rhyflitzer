"""#2499: the Intro take-over -- a double-click (mouse) or double-tap (touch) on the free picture band of the menu
starts Cruise right where the tour is: the scene's vehicle at the tour vehicle's pose, or on foot (hovering) at the
camera, in the scene's own time layer. The taken car is never saved and goes back at the menu.
Slow (Playwright): run in the foreground, only this file, on the GPU browser (PW_CDP_ENDPOINT, never SwiftShader)."""
import math

from playwright.sync_api import sync_playwright

from test_attract import PLATTFORM_TOWER, TOURING, boot, go, loaded

# the player's own car, stored before the page loads: the take-over must lend its car without ever storing it
SEED_OWN_CAR = "(() => { try { localStorage.setItem('mm.car', JSON.stringify({ id: 'mclaren' })); } catch (e) {} })()"
ENABLED = "() => !document.getElementById('cruisebtn').disabled"
HIDE_TAB = "() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); }"
# the loading still covers the tour until it has faded (spec: the gesture is ignored while stillsCover()): a test
# that double-clicks right after go() on the full world would hit the still, not the band
STILLS_GONE = "() => !['holding', 'fading'].includes(window.__mm.stills().state)"
SHOW_TAB = "() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); document.dispatchEvent(new Event('visibilitychange')); }"


# the menu's controls (game.js TAKEOVER_CONTROLS): a tap on one of them, or near enough that the browser's touch
# adjustment snaps it there, is the control's, never the take-over's
CONTROLS = ('button, a, input, select, textarea, summary, label, [role="button"], [role="switch"], .logo h1, .edition, '
            '.slot, .subrow, #loadbox')
TAKEN_LOG = "Intro take-over:"


def band_point(page):
    """A free point of the menu picture (#2499 A17: everything but the controls), at least 40 px from every visible
    control so a touch tap is not snapped onto one: searched from the middle of the gap between the logo and the
    tiles outwards, the centre column first."""
    pt = page.evaluate("""(sel) => {
      const shown = [...document.querySelectorAll('#overlay .start :is(' + sel + ')')]
        .map((el) => el.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0);
      const clear = (x, y) => shown.every((r) => Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom)) >= 40);
      const free = (x, y) => { const el = document.elementFromPoint(x, y);
        return !!el && !!el.closest('#overlay') && !el.closest(sel) && clear(x, y); };
      const top = document.querySelector('#overlay .logo').getBoundingClientRect().bottom;
      const bottom = document.querySelector('#overlay .tiles').getBoundingClientRect().top;
      const mid = (top + bottom) / 2;
      for (let d = 0; d <= innerHeight; d += 8) {
        for (const y of [Math.round(mid - d), Math.round(mid + d)]) {
          if (y < 4 || y > innerHeight - 4) continue;
          for (const fx of [0.5, 0.35, 0.65, 0.2, 0.8, 0.08, 0.92]) {
            const x = Math.round(innerWidth * fx);
            if (free(x, y)) return { x, y };
          }
        }
      }
      return null;
    }""", CONTROLS)
    assert pt, "no free point on the menu picture"
    return pt


def double_click(page, pt):
    """The gesture itself: two real clicks within the 350 ms / 40 px window of TAKEOVER_TAP."""
    for _ in range(3):                                  # the remote browser's round trip can stretch one pair past the window
        page.mouse.click(pt["x"], pt["y"])
        page.mouse.click(pt["x"], pt["y"])
        if page.evaluate("() => document.getElementById('overlay').hidden"):
            return
        page.wait_for_timeout(600)                      # let the half-open gesture lapse, then a clean pair


def take_over(page, scene, full_world=False, seed=None, timeout=10000):
    """Forces one tour scene, waits until the menu could start a run, double-clicks the band and waits for the run."""
    go(page, scene)
    page.wait_for_function(ENABLED, timeout=60000)
    page.wait_for_function(STILLS_GONE, timeout=60000)
    pt = band_point(page)
    pose = page.evaluate("() => window.__mm.attract().poses[0] ?? null")   # the tour vehicle, read right before the gesture
    double_click(page, pt)
    page.wait_for_function("() => document.getElementById('overlay').hidden", timeout=timeout)
    taken = page.evaluate("""() => ({ overlay: document.getElementById('overlay').hidden,
      state: window.__mm.pause().state, speed: window.__mm.pause().speed,
      attract: window.__mm.attract().on, scene: window.__mm.attract().scene,
      car: window.__mm.car(), vehicle: (window.__mm.vehicle().gltf || {}).id ?? null, pick: window.__mm.carsel().id,
      stored: localStorage.getItem('mm.car'), takeover: window.__mm.takeover(),
      border: document.getElementById('borderinfo').hidden })""")
    taken["pose"] = pose
    return taken


def test_car_scene_takeover_starts_cruise_with_the_tour_car(server):
    """sisseln-car: the run starts like the Cruise button, in the tour's hatchback at the tour pose with its speed,
    the stored choice untouched, the car keeps driving (no beam from the gesture's trailing dblclick), and the
    player's own car is back at the menu."""
    with sync_playwright() as p:
        b, page, errors, _ = boot(p, server, init_script=SEED_OWN_CAR)
        loaded(page)
        before = page.evaluate("() => ({ pick: window.__mm.carsel().id, stored: localStorage.getItem('mm.car') })")
        taken = take_over(page, "sisseln-car")
        page.wait_for_timeout(700)                       # past the gesture's 500 ms beam window
        moved = page.evaluate("""() => ({ x: window.__mm.car().x, z: window.__mm.car().z,
          speed: window.__mm.pause().speed })""")
        page.evaluate("() => window.__mm.toMenu()")
        page.wait_for_function(TOURING, timeout=60000)
        menu = page.evaluate("""() => ({ overlay: document.getElementById('overlay').hidden,
          pick: window.__mm.carsel().id, stored: localStorage.getItem('mm.car'),
          takeover: window.__mm.takeover(), attract: window.__mm.attract().on })""")
        b.close()
    assert taken["overlay"] and taken["state"] == "armed", taken
    assert taken["attract"] is False, "the tour is gone, the run owns the world"
    assert taken["vehicle"] == "hatchback" and taken["pick"] == "hatchback", taken
    pose = taken["pose"]
    assert pose, "the tour's vehicle was read before the gesture"
    d = math.hypot(taken["car"]["x"] - pose["x"], taken["car"]["z"] - pose["z"])
    assert d < 15, f"the car starts at the tour vehicle's pose: {d:.1f} m off {pose}"
    assert taken["speed"] > 3, f"the tour's own speed carries over: {taken['speed']}"
    assert taken["border"], "the gesture's trailing dblclick opens nothing on the world"
    driven = math.hypot(moved["x"] - taken["car"]["x"], moved["z"] - taken["car"]["z"])
    assert driven > 2 and moved["speed"] > 3, f"no beam: the car drives on, it is not stood on a road spot: {driven:.1f} m, {moved['speed']}"
    assert taken["takeover"]["carBefore"] and taken["takeover"]["carBefore"]["id"] == before["pick"], taken
    assert taken["stored"] == before["stored"] == menu["stored"], "the taken car is never saved"
    assert menu["overlay"] is False and menu["attract"] is True, "back at the menu, the tour runs again"
    assert menu["pick"] == before["pick"], f"the menu shows the player's own car again: {menu['pick']}"
    assert menu["takeover"]["carBefore"] is None, "the lent car is forgotten on the way back"
    assert errors == []


def test_duck_1952_takeover_drives_the_ente_and_the_layer_back(server):
    """duck-1952 (full world): the take-over starts in the Ente through the 1952 layer, and back at the menu the
    layer is modern again and the stored car is back."""
    with sync_playwright() as p:
        b, page, errors, _ = boot(p, server, full_world=True, init_script=SEED_OWN_CAR)
        loaded(page)
        before = page.evaluate("() => localStorage.getItem('mm.car')")
        taken = take_over(page, "duck-1952", timeout=20000)
        run = page.evaluate("""() => ({ era: window.__mm.era().on, pick: window.__mm.carsel().id,
          built: window.__mm.eraCar().built, future: window.__mm.future().on,
          stored: localStorage.getItem('mm.car'), takeover: window.__mm.takeover() })""")
        page.evaluate("() => window.__mm.toMenu()")
        page.wait_for_function(TOURING, timeout=120000)
        menu = page.evaluate("""() => ({ era: window.__mm.era().on, future: window.__mm.future().on,
          pick: window.__mm.carsel().id, layer: window.__mm.attract().layer,
          stored: localStorage.getItem('mm.car') })""")
        b.close()
    assert taken["overlay"] and taken["state"] == "armed", taken
    assert run["era"] and run["pick"] == "duck" and run["built"] == "duck", run
    assert run["future"] is False, "1952 and the future are never on together"
    assert run["takeover"]["carBefore"] is None, "the Ente comes through the layer's own switch, not TAKE"
    assert run["stored"] == before == menu["stored"], "nothing is stored on the way through 1952"
    assert menu["era"] is False and menu["future"] is False and menu["layer"] == "modern", menu
    assert menu["pick"] == "mclaren", f"the stored car is back: {menu['pick']}"
    assert errors == []


def test_plane_takeovers_fly_on_without_a_stall(server):
    """planes-rhine and venom-action (full world): the player flies the tour's own machine, in the air, and three
    seconds with hands off do not stall it."""
    with sync_playwright() as p:
        b, page, errors, _ = boot(p, server, full_world=True)
        loaded(page)
        for scene, kind, v_full in (("planes-rhine", "cub", 24), ("venom-action", "venom", 45)):
            taken = take_over(page, scene)
            flown = page.evaluate("""() => ({ ...window.__mm.plane(), state: window.__mm.pause().state,
              attract: window.__mm.attract().on })""")
            hands_off = page.evaluate("() => window.__mm.planeSim(3)")
            page.evaluate("() => window.__mm.toMenu()")
            page.wait_for_function(TOURING, timeout=120000)
            assert taken["overlay"] and taken["state"] == "armed", f"{scene}: {taken}"
            assert flown["on"] and flown["state"] == "armed" and flown["attract"] is False, f"{scene}: {flown}"
            assert flown["kind"] == kind, f"{scene}: the player flies the tour's own machine: {flown}"
            assert flown["ground"] is False and flown["agl"] > 5, f"{scene}: taken over in flight: {flown}"
            assert flown["v"] >= v_full, f"{scene}: at least vFull: {flown}"
            assert hands_off["stalled"] is False and hands_off["ground"] is False, f"{scene}: 3 s hands off, no stall: {hands_off}"
        b.close()
    assert errors == []


def test_heli_plattform_and_cablecar_takeovers(server):
    """heli-holzbruecke: the helicopter in the air. plattform-orbit: on foot, hovering at the camera. cablecar-future:
    on foot with the future layer carried over, and back at the menu the layer is modern again. Full world: the
    Holzbrücke, the Plattform tower, the 1952 and future layers only exist there."""
    with sync_playwright() as p:
        b, page, errors, _ = boot(p, server, full_world=True)
        loaded(page)
        heli = take_over(page, "heli-holzbruecke")
        flown = page.evaluate("""() => ({ ...window.__mm.fly(), state: window.__mm.pause().state })""")
        page.wait_for_timeout(300)                        # a frame sets heli.visible from FLY.on
        assert heli["overlay"] and flown["on"] and flown["state"] == "armed", flown
        assert 0 < flown["v"] <= 40, f"the heli keeps a flying speed, clamped to its top: {flown}"
        assert flown["heliVisible"], "the borrowed tour heli is the player's while they fly it"

        page.evaluate("() => window.__mm.toMenu()")
        page.wait_for_function(TOURING, timeout=120000)
        go(page, "plattform-orbit")
        page.wait_for_function(ENABLED, timeout=60000)
        page.wait_for_function("""() => { const a = window.__mm.attract();
          return a.pos[1] - 1.7 - window.__mm.ground(a.pos[0], a.pos[2], a.pos[1]) > 4; }""", timeout=30000)
        double_click(page, band_point(page))
        page.wait_for_function("() => document.getElementById('overlay').hidden", timeout=10000)
        walk = page.evaluate("""() => ({ ...window.__mm.foot(), state: window.__mm.pause().state })""")
        assert walk["on"] and walk["state"] == "armed", walk
        assert walk["hover"], f"the orbit camera flies: the walker hovers at it: {walk}"
        assert walk["y"] - walk["ground"] > 3, walk
        near = math.hypot(walk["x"] - PLATTFORM_TOWER[0], walk["z"] - PLATTFORM_TOWER[1])
        assert near < 25, f"the walker stands where the camera was, on the tower's orbit: {near:.1f} m"

        page.evaluate("() => window.__mm.toMenu()")
        page.wait_for_function(TOURING, timeout=120000)
        taken = take_over(page, "cablecar-future")
        ride = page.evaluate("""() => ({ ...window.__mm.foot(), future: window.__mm.future().on,
          era: window.__mm.era().on, state: window.__mm.pause().state })""")
        page.evaluate("() => window.__mm.toMenu()")
        page.wait_for_function(TOURING, timeout=120000)
        menu = page.evaluate("""() => ({ future: window.__mm.future().on, era: window.__mm.era().on,
          layer: window.__mm.attract().layer })""")
        b.close()
    assert taken["overlay"] and ride["on"] and ride["state"] == "armed", ride
    assert ride["future"] and not ride["era"], "the cable car carries the future layer over"
    assert menu["future"] is False and menu["era"] is False and menu["layer"] == "modern", menu
    assert errors == []


def test_non_free_taps_start_nothing(server):
    """Every control of the four-tile menu (#2492) is the control's own: a real double-click on the logo text, the
    world plate, each of the four tiles, the text links (First steps only exists on the full world) and the credit line never takes the tour over (whatever the
    control itself opens or starts), and a first click on the picture followed by one on a tile takes nothing over
    either. The take-over logs every gesture it sees ("Intro take-over: ..."), so a fired gesture cannot hide behind
    a dialog the control opened."""
    with sync_playwright() as p:
        b, page, errors, logs = boot(p, server)
        loaded(page)
        go(page, "train")
        page.wait_for_function(ENABLED, timeout=60000)
        page.wait_for_function(STILLS_GONE, timeout=60000)

        def back_to_the_tour(restore):
            if restore == "menu":
                page.evaluate("() => window.__mm.toMenu()")
            elif restore and page.locator(restore).is_visible():
                page.locator(restore).click()
            page.wait_for_function(TOURING, timeout=60000)
            page.wait_for_function(ENABLED, timeout=60000)

        probes = (("#overlay .logo h1", None), ("#editionbtn", "#worldsback"), ("#challengesbtn", None),
                  ("#timebtn", None), ("#mpbtn", "#mpclose"), ("#aboutbtn", "#aboutback"),
                  ("#settingsbtn", "#settingsback"), ("#credit", "#aboutback"), ("#cruisebtn", "menu"))
        for probe, restore in probes:
            box = page.locator(probe).bounding_box()
            assert box, f"{probe} is on the menu"
            touring = page.evaluate(TOURING)
            page.mouse.dblclick(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
            page.wait_for_timeout(300)
            taken = [m for m in logs if m.startswith(TAKEN_LOG)]
            assert touring and not taken, f"{probe}: the tour ran ({touring}) and nothing was taken over: {taken}"
            back_to_the_tour(restore)

        band = band_point(page)
        page.mouse.click(band["x"], band["y"])                       # the first click: free
        page.wait_for_timeout(60)
        box = page.locator("#challengesbtn").bounding_box()
        page.mouse.click(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)   # the second: on a tile
        page.wait_for_timeout(300)
        mixed = {"taken": [m for m in logs if m.startswith(TAKEN_LOG)],
                 "overlay": page.evaluate("() => document.getElementById('overlay').hidden"),
                 "state": page.evaluate("() => window.__mm.pause().state")}

        page.mouse.click(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)   # the sub-row closes again
        band = band_point(page)
        page.mouse.dblclick(band["x"], band["y"])               # the same double-click on the picture: taken over
        page.wait_for_function("() => document.getElementById('overlay').hidden", timeout=10000)
        control = [m for m in logs if m.startswith(TAKEN_LOG)]
        b.close()
    assert not mixed["taken"] and mixed["overlay"] is False and mixed["state"] == "ready", mixed
    assert any("Cruise runs from" in m for m in control), f"the probe can see a take-over: {control}"
    assert errors == []


def test_dip_takeover_uses_the_placed_scene_and_ignores_the_rest(server):
    """In the dip between two scenes: a double-click on a dip with nothing placed yet is ignored, and never an
    error; once the next scene is placed, the double-click starts the run from that scene."""
    with sync_playwright() as p:
        b, page, errors, _ = boot(p, server)
        loaded(page)
        page.wait_for_function("() => window.__mm.gltfVehicle('hatchback').state === 'ready'", timeout=120000)
        go(page, "train")
        page.wait_for_function(ENABLED, timeout=60000)
        # the loading still first: hidden in a dip, the tour plays no frame, so a still held past go() would cover
        # both double-clicks -- ignored for the still (A13), not for the dip this test is about
        page.wait_for_function(STILLS_GONE, timeout=60000)

        page.evaluate(HIDE_TAB)                          # a hidden tab freezes the scheduler: the dip stays unplaced
        page.evaluate("() => window.__mm.attractGo('sisseln-car')")
        double_click(page, band_point(page))
        page.wait_for_timeout(300)
        unplaced = page.evaluate("""() => ({ overlay: document.getElementById('overlay').hidden,
          attract: window.__mm.attract().on, scene: window.__mm.attract().scene,
          state: window.__mm.pause().state, stills: window.__mm.stills().state })""")

        page.evaluate(SHOW_TAB)                          # the scheduler places the scene and holds the dip
        page.wait_for_function("() => window.__mm.attract().scene === 'sisseln-car'", timeout=30000)
        double_click(page, band_point(page))
        page.wait_for_function("() => document.getElementById('overlay').hidden", timeout=10000)
        placed = page.evaluate("""() => ({ overlay: document.getElementById('overlay').hidden,
          state: window.__mm.pause().state, pick: window.__mm.carsel().id })""")
        b.close()
    assert unplaced["overlay"] is False and unplaced["state"] == "ready", unplaced
    assert unplaced["attract"] and unplaced["scene"] is None, "the tap on the unplaced dip is ignored, the tour runs on"
    assert unplaced["stills"] == "off", f"the dip itself ignored the tap, not a loading still over it: {unplaced}"
    assert placed["overlay"] and placed["state"] == "armed" and placed["pick"] == "hatchback", placed
    assert errors == [], "a dip double-click never throws"


def test_touch_double_tap_starts_the_run_without_zooming(server):
    """A phone with a touchscreen: two taps on the free band start the run, the page does not zoom (touch-action:
    manipulation), no menu button is pressed and no beam lands after the start."""
    with sync_playwright() as p:
        b, page, errors, _ = boot(p, server, viewport=(390, 844), has_touch=True)
        loaded(page)
        go(page, "sisseln-car")
        page.wait_for_function(ENABLED, timeout=60000)
        page.wait_for_function(STILLS_GONE, timeout=60000)
        pt = band_point(page)
        for _ in range(3):                              # the remote browser's round trip can stretch one pair past the window
            page.touchscreen.tap(pt["x"], pt["y"])
            page.touchscreen.tap(pt["x"], pt["y"])
            if page.evaluate("() => document.getElementById('overlay').hidden"):
                break
            page.wait_for_timeout(600)                  # let the half-open gesture lapse, then a clean pair
        page.wait_for_function("() => document.getElementById('overlay').hidden", timeout=10000)
        page.wait_for_timeout(600)                      # past the gesture's 500 ms beam window
        state = page.evaluate("""() => ({ overlay: document.getElementById('overlay').hidden,
          state: window.__mm.pause().state, speed: window.__mm.pause().speed,
          pick: window.__mm.carsel().id, scale: visualViewport.scale })""")
        b.close()
    assert state["overlay"] and state["state"] == "armed", state
    assert state["pick"] == "hatchback" and state["speed"] > 3, f"no button press, no beam: {state}"
    assert state["scale"] == 1, f"the double-tap does not zoom the page: {state['scale']}"
    assert errors == []
