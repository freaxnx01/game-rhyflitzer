"""#2604: stepping through the Intro scenes -- ←/→ on the PC, a swipe left/right on the free picture of the menu on
touch. The jump goes through the usual dip to black and the tour plays on from the chosen scene; both ends wrap; a
swipe never starts the take-over (#2499) and a double tap still does; the page never zooms.
Slow (Playwright): run in the foreground, only this file and tests/test_attract_takeover.py, on the GPU browser
(PW_CDP_ENDPOINT, never SwiftShader)."""
from playwright.sync_api import sync_playwright

from test_attract import boot, go, loaded
from test_attract_takeover import ENABLED, STILLS_GONE, band_point

JUMP_LOG = "Attract tour: stepping"


def press_and_expect_dip(page, key, scene):
    """One arrow key: the jump enters the usual dip to black at once, and the tour then plays the target scene."""
    page.keyboard.press(key)
    dipped = page.evaluate("() => window.__mm.attract().phase")
    assert dipped == "dip", f"{key} jumps through the dip to black, not: {dipped}"
    page.wait_for_function("() => window.__mm.attract().dip", timeout=2000)
    page.wait_for_function(f"() => window.__mm.attract().scene === {scene!r} && window.__mm.attract().phase === 'play'", timeout=60000)


def swipe(page, pt, dx):
    """A real one-finger touch swipe through CDP: from pt by dx px, horizontal and fast enough for swipeDir's window."""
    cdp = page.context.new_cdp_session(page)
    try:
        cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": pt["x"], "y": pt["y"], "id": 1}]})
        for i in (1, 2, 3):
            cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [{"x": pt["x"] + dx * i / 3, "y": pt["y"], "id": 1}]})
        cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
    finally:
        cdp.detach()


def test_arrow_keys_step_the_next_and_previous_scene_through_a_dip(server):
    """→ steps the tour from the Venom loop to the helicopter scene through the dip, the tour plays on from there,
    and ← steps back the same way -- no run starts, the menu keeps the tour."""
    with sync_playwright() as p:
        b, page, errors, _ = boot(p, server)
        loaded(page)
        go(page, "venom-action")
        page.wait_for_function(STILLS_GONE, timeout=60000)
        press_and_expect_dip(page, "ArrowRight", "heli-holzbruecke")
        press_and_expect_dip(page, "ArrowLeft", "venom-action")
        state = page.evaluate("""() => ({ overlay: document.getElementById('overlay').hidden,
          scene: window.__mm.attract().scene, run: window.__mm.pause().state })""")
        b.close()
    assert state["scene"] == "venom-action", state
    assert state["overlay"] is False and state["run"] == "ready", f"no key starts anything: {state}"
    assert errors == []


def test_arrow_keys_wrap_at_both_ends(server):
    """From the last scene of the order (duck-1952, full world: the 1952 layer needs it) → wraps to the first (the
    coupé drift), and from there ← wraps back to the last -- both through the dip."""
    with sync_playwright() as p:
        b, page, errors, _ = boot(p, server, full_world=True)
        loaded(page)
        go(page, "duck-1952")
        page.wait_for_function(STILLS_GONE, timeout=60000)
        page.wait_for_function("() => window.__mm.gltfVehicle('coupe').state === 'ready'", timeout=120000)
        press_and_expect_dip(page, "ArrowRight", "coupe-drift")
        press_and_expect_dip(page, "ArrowLeft", "duck-1952")
        b.close()
    assert errors == []


def test_arrow_keys_with_ctrl_or_in_a_focused_select_step_nothing(server):
    """A modifier combo is the browser's, an arrow typed into a menu select is the field's own: neither steps the
    tour, and the field keeps its focus."""
    with sync_playwright() as p:
        b, page, errors, _ = boot(p, server)
        loaded(page)
        go(page, "train")
        page.wait_for_function(STILLS_GONE, timeout=60000)
        page.keyboard.press("Control+ArrowRight")
        page.wait_for_timeout(400)
        after_ctrl = page.evaluate("() => window.__mm.attract().scene")
        page.evaluate("""() => {
          const sel = document.createElement('select');
          sel.id = 'jump-guard-probe';
          sel.innerHTML = '<option>one</option><option>two</option><option>three</option>';
          document.querySelector('#overlay .start').appendChild(sel);
          sel.focus();
        }""")
        page.keyboard.press("ArrowLeft")
        page.wait_for_timeout(400)
        after_field = page.evaluate("""() => ({ scene: window.__mm.attract().scene,
          focus: document.activeElement && document.activeElement.id })""")
        b.close()
    assert after_ctrl == "train", "Ctrl+→ is not a step"
    assert after_field["scene"] == "train", "an arrow typed into a select is the field's own"
    assert after_field["focus"] == "jump-guard-probe", "the key steals no focus"
    assert errors == []


def test_touch_swipe_steps_the_scene_without_a_takeover(server):
    """A swipe to the left on the free picture steps to the next scene (a swipe to the right, back) through the dip
    -- and none of it starts a run or zooms the page."""
    with sync_playwright() as p:
        b, page, errors, _ = boot(p, server, viewport=(390, 844), has_touch=True)
        loaded(page)
        go(page, "venom-action")
        page.wait_for_function(STILLS_GONE, timeout=60000)
        pt = band_point(page)
        swipe(page, pt, -120)
        page.wait_for_function("() => window.__mm.attract().phase === 'dip'", timeout=2000)
        page.wait_for_function("() => window.__mm.attract().scene === 'heli-holzbruecke'", timeout=60000)
        swipe(page, pt, 120)
        page.wait_for_function("() => window.__mm.attract().scene === 'venom-action'", timeout=60000)
        state = page.evaluate("""() => ({ overlay: document.getElementById('overlay').hidden,
          scene: window.__mm.attract().scene, run: window.__mm.pause().state, scale: visualViewport.scale })""")
        b.close()
    assert state["scene"] == "venom-action" and state["scale"] == 1, f"no zoom, the tour went back: {state}"
    assert state["overlay"] is False and state["run"] == "ready", f"a swipe starts no run: {state}"
    assert errors == []


def test_a_swipe_from_a_tile_steps_nothing(server):
    """A swipe that starts on a menu tile is the tile's own touch, never a step: nothing jumps, nothing opens."""
    with sync_playwright() as p:
        b, page, errors, logs = boot(p, server, viewport=(390, 844), has_touch=True)
        loaded(page)
        go(page, "venom-action")
        page.wait_for_function(STILLS_GONE, timeout=60000)
        box = page.locator("#challengesbtn").bounding_box()
        assert box, "the Challenges tile is on the menu"
        swipe(page, {"x": box["x"] + box["width"] / 2, "y": box["y"] + box["height"] / 2}, -120)
        page.wait_for_timeout(400)
        scene = page.evaluate("() => window.__mm.attract().scene")
        jumps = [m for m in logs if m.startswith(JUMP_LOG)]
        b.close()
    assert scene == "venom-action", f"the tile's swipe steps nothing: {scene}"
    assert not jumps, jumps
    assert errors == []


def test_tap_swipe_tap_takes_nothing_over_but_a_double_tap_still_does(server):
    """A swipe never starts the take-over and breaks its double-tap window: tap, swipe, tap starts no run -- but a
    real double tap on the band still does."""
    with sync_playwright() as p:
        b, page, errors, logs = boot(p, server, viewport=(390, 844), has_touch=True)
        loaded(page)
        go(page, "sisseln-car")
        page.wait_for_function(ENABLED, timeout=60000)
        page.wait_for_function(STILLS_GONE, timeout=60000)
        pt = band_point(page)
        page.wait_for_function("() => window.__mm.gltfVehicle('bus').state === 'ready'", timeout=120000)
        page.touchscreen.tap(pt["x"], pt["y"])                       # the first tap: free, but no second follows
        swipe(page, pt, -120)                                        # the jump -- and the tap above must not survive it
        page.wait_for_function("() => window.__mm.attract().scene === 'postauto-thanks'", timeout=60000)
        page.touchscreen.tap(pt["x"], pt["y"])
        page.wait_for_timeout(600)
        after = page.evaluate("""() => ({ overlay: document.getElementById('overlay').hidden,
          scene: window.__mm.attract().scene, run: window.__mm.pause().state })""")
        taken = [m for m in logs if m.startswith("Intro take-over:")]
        for _ in range(3):                                           # the remote browser's round trip can stretch one pair past the window
            page.touchscreen.tap(pt["x"], pt["y"])
            page.touchscreen.tap(pt["x"], pt["y"])
            if page.evaluate("() => document.getElementById('overlay').hidden"):
                break
            page.wait_for_timeout(600)
        run = page.evaluate("""() => ({ overlay: document.getElementById('overlay').hidden,
          state: window.__mm.pause().state, pick: window.__mm.carsel().id })""")
        b.close()
    assert after["overlay"] is False and not taken, f"tap, swipe, tap starts no run: {after}, {taken}"
    assert run["overlay"] and run["state"] == "armed" and run["pick"] == "bus", f"the double tap still takes over (the post bus of the scene it landed on): {run}"
    assert errors == []
