"""#2071 attract mode: the stills while the world is built, and the live tour behind the main menu.
Slow (Playwright): run in the foreground, only this file."""
import math
from pathlib import Path
from urllib.parse import urlparse

import pytest
from playwright.sync_api import sync_playwright

from test_venom_hud import GREEN_PIXELS   # #2399: samples the green pixels on #jethud, the HUD's #46ff8c filter

ROOT = Path(__file__).parents[1]

ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
READY = "() => window.__mm && window.__mm.sim && document.querySelector('#worldstatus')?.textContent"
TOURING = "() => window.__mm.attract().on && window.__mm.attract().scene"


def from_disk(route):
    """Answers one request out of the repo file instead of over the connection: the server is served from the repo
    root, so the URL path is the file path."""
    route.fulfill(path=str(ROOT / urlparse(route.request.url).path.lstrip("/")))


def boot(p, server, query="", motion=None, viewport=(1280, 720), full_world=False, init_script=None, served=(), has_touch=False):
    """The game on the hand-traced layout (the world file and the terrain are 404ed, as the other page tests do),
    so a run costs seconds instead of the full OSM build. full_world=True loads the real Hochrhein world: the 1952
    and future layers exist only there, so the tour's 1952 and cable-car scenes can only run with it. init_script is
    injected with page.add_init_script before navigation, so it runs before the page's own scripts and can record
    transient state the test-layout build leaves too fast for a Playwright poll (#2346). served is a list of URL
    globs answered straight from the repo file: the build's own asset flood queues a small fetch behind every .glb
    on the same six connections, and a queued one can even fail outright -- real, but not what a test of what
    happens *after* the build is about. has_touch=True gives the context a touchscreen (#2499: the double-tap)."""
    b = p.chromium.launch(args=ARGS)
    ctx = b.new_context(viewport={"width": viewport[0], "height": viewport[1]}, locale="en-US",
                        reduced_motion=motion, has_touch=has_touch)
    page = ctx.new_page()
    errors, logs = [], []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: logs.append(m.text))
    if init_script is not None:
        page.add_init_script(init_script)
    for glob in served:
        page.route(glob, from_disk)
    if not full_world:
        page.route("**/data/terrain_*.mmh", lambda r: r.fulfill(status=404, body=""))
        page.route("**/data/world_hochrhein.json", lambda r: r.fulfill(status=404, body=""))
    page.goto(f"{server}/index.html{query}")
    return b, page, errors, logs


def loaded(page):
    page.wait_for_function(READY, timeout=240000)
    return page


# the glTF a scene's vehicle drives (ATTRACT_CARS in game.js); the procedural scenes (planes, venom, heli, train,
# cable car) need no file. Jumping while the file is still loading makes the scheduler skip the scene, and a skip
# costs a whole tour loop before the scene is asked again -- more than the play wait below on a slow runner.
SCENE_MODEL = {"sisseln-car": "hatchback", "postauto-thanks": "bus", "sportscar-country": "etype",
               "duck-1952": "duck", "boxer-nitro": "boxer", "coupe-drift": "coupe", "tanker-suedspange": "tanker",
               "harvester-field": "harvester"}


def go(page, scene_id):
    """Forces one tour scene and waits until it plays. Generous: on the full world the first 1952 scene waits for the
    Ente's model and the layer switch behind the dip (about 40 s on the GPU browser)."""
    page.wait_for_function("() => window.__mm.attract().on", timeout=120000)
    model = SCENE_MODEL.get(scene_id)
    if model:
        page.wait_for_function(f"() => window.__mm.gltfVehicle({model!r}).state === 'ready'", timeout=120000)
    page.evaluate(f"() => window.__mm.attractGo({scene_id!r})")
    page.wait_for_function(f"() => window.__mm.attract().scene === {scene_id!r} && window.__mm.attract().phase === 'play'", timeout=180000)


# ---------- the stills while the world is built ----------

# #2346: records the first #attractstills.on img.shown frame in the page with a MutationObserver, because the
# test-layout build ends in under ~2 s on the Windows GPU runners, before Playwright's wait_for_selector poll can
# land inside that window. The observer runs on the page's own main thread, between the build's synchronous
# stages, so it captures the transient state no matter how short it is.
STILLS_PROBE = """(() => {
  window.__stillsSeen = { first: null };
  const observe = () => {
    if (window.__stillsSeen.first) return;
    const box = document.querySelector('#attractstills');
    if (!box || !box.classList.contains('on')) return;
    const img = box.querySelector('img.shown');
    if (!img) return;
    const overlay = document.querySelector('#overlay');
    const r = img.getBoundingClientRect();
    window.__stillsSeen.first = {
      t: performance.now(),
      loading: overlay ? overlay.classList.contains('loading') : null,
      src: img.getAttribute('src'),
      w: r.width,
      h: r.height,
    };
  };
  new MutationObserver(observe).observe(document, {
    subtree: true, childList: true, attributes: true, attributeFilter: ['class'],
  });
  observe();
})()"""


def test_stills_show_while_hochrhein_loads(server):
    with sync_playwright() as p:
        b, page, errors, logs = boot(p, server, init_script=STILLS_PROBE)
        loaded(page)
        shown = page.evaluate("() => window.__stillsSeen && window.__stillsSeen.first")
        if not shown:
            diag = page.evaluate("() => ({ gfx: window.__mm.gfx(), dm: navigator.deviceMemory ?? null })")
            stills_logs = [t for t in logs if "stills" in t.lower() or "GFX" in t]
            diag = {**diag, "logs": stills_logs}
        else:
            diag = None
        page.wait_for_function("() => !document.querySelector('#attractstills').classList.contains('on')", timeout=20000)
        b.close()
    assert shown, f"the stills never showed during the load: {diag}"
    assert shown["loading"], "the stills run while the overlay is still in its loading state"
    assert shown["src"].startswith("assets/attract/") and shown["src"].endswith(".webp")
    assert shown["w"] > 600 and shown["h"] > 300, f"the still fills the screen: {shown}"
    assert errors == []


def test_no_stills_for_other_worlds(server):
    with sync_playwright() as p:
        b, page, errors, _ = boot(p, server, "?region=ehrendingen")
        loaded(page)
        state = page.evaluate("""() => ({ on: document.querySelector('#attractstills').classList.contains('on'),
          srcs: [...document.querySelectorAll('#attractstills img')].map(i => i.getAttribute('src')) })""")
        b.close()
    assert state["on"] is False
    assert state["srcs"] == [None, None], "no Hochrhein picture is even fetched in another world"
    assert errors == []


# #2306: the stills must never overtake each other, however long a build stage blocks the main thread. The fixed
# six pictures, in the order attractstills.js's ATTRACT_STILLS lists them.
STILL_NAMES = ["plane-rhine", "heli-holzbruecke", "train", "postauto-sisseln", "ente-1952", "cablecar-future"]

# Delays the world fetch well past this test's own blocking (see below), so the build never finishes mid-test and
# tears the stills down under us; records every class/src change on the two still layers in chronological order so
# the assertions below can replay the state machine from the DOM mutations alone.
# The busy loop blocks the main thread for the whole 9 s, so every mutation showStill/retireStill make in one
# setInterval tick lands in a single synchronous burst -- MutationObserver still delivers one record per mutation,
# but its callback only runs once, after the burst, so re-reading the attribute live (as a naive recorder would)
# gives every record in that burst the same, final, post-burst value. attributeOldValue plus one record of
# lookahead reconstructs the value each mutation actually produced at the time it happened.
SLOW_WORLD_FETCH_AND_RECORDER = """(() => {
  window.__rec = [];
  const real = window.fetch;
  window.fetch = async (url, ...rest) => {
    if (String(url).includes('world_hochrhein')) await new Promise((r) => setTimeout(r, 30000));
    return real(url, ...rest);
  };
  document.addEventListener('DOMContentLoaded', () => {
    const box = document.getElementById('attractstills');
    if (!box) return;
    const imgs = [...box.querySelectorAll('img')];
    new MutationObserver((muts) => {
      for (let k = 0; k < muts.length; k++) {
        const m = muts[k], img = m.target, i = imgs.indexOf(img);
        if (i === -1) continue;   // a mutation on #attractstills itself (the 'on' class), not one of the two still layers
        let after = img.getAttribute(m.attributeName);
        for (let j = k + 1; j < muts.length; j++) {
          if (muts[j].target === img && muts[j].attributeName === m.attributeName) { after = muts[j].oldValue; break; }
        }
        window.__rec.push([i, m.attributeName, after]);
      }
    }).observe(box, { subtree: true, attributes: true, attributeOldValue: true, attributeFilter: ['class', 'src'] });
  });
})();"""


def test_stills_stay_in_order_and_never_cut_after_a_blocked_main_thread(server):
    """#2306: stillAt picked the picture to show from absolute elapsed time, so a main-thread block longer than one
    slot could skip by any number of indices -- sometimes onto the layer already on screen, a hard cut with no fade
    (measured on the real game at 17.0 s/47.8 s, see the issue). Freezes the main thread with a busy loop twice,
    instead of waiting for a real long build stage, which is deterministic and far cheaper."""
    with sync_playwright() as p:
        b, page, errors, _ = boot(p, server, init_script=SLOW_WORLD_FETCH_AND_RECORDER)
        page.wait_for_selector("#attractstills.on img.shown", state="attached", timeout=120000)
        page.evaluate("() => { const until = performance.now() + 9000; while (performance.now() < until) {} }")
        page.wait_for_timeout(1500)
        page.evaluate("() => { const until = performance.now() + 9000; while (performance.now() < until) {} }")
        page.wait_for_timeout(6000)
        rec = page.evaluate("() => window.__rec")
        b.close()

    current_src = {0: None, 1: None}
    shown = {0: False, 1: False}
    ken = {0: False, 1: False}
    shows, layer_order = [], []
    for i, attr, after in rec:
        if attr == "src":
            src = (after or "").split("/")[-1].removesuffix(".webp")
            assert not shown[i], f"src changed on layer {i} while it was still shown: {(i, attr, after)}"
            current_src[i] = src
            continue
        classes = (after or "").split()
        was_shown, was_ken = shown[i], ken[i]
        now_shown, now_ken = "shown" in classes, "ken" in classes
        assert not (was_shown and now_shown and was_ken and not now_ken), \
            f"ken dropped from layer {i} while it stayed shown: {(i, attr, after)}"
        if now_shown and not was_shown:
            shows.append(current_src[i])
            layer_order.append(i)
        shown[i], ken[i] = now_shown, now_ken

    assert len(shows) >= 3, f"too few pictures were shown to tell anything: {shows}"
    for k in range(1, len(layer_order)):
        assert layer_order[k] != layer_order[k - 1], f"the same layer took two pictures in a row: {layer_order}"
    start = STILL_NAMES.index(shows[0])
    for k, name in enumerate(shows):
        assert name == STILL_NAMES[(start + k) % len(STILL_NAMES)], f"skipped a picture: {shows}"
    assert errors == []


# ---------- the handover from the last still into the tour (#2307) ----------

# One row per rendered frame: how much of the still is on screen, how black the dip is, and where the tour stands.
# A per-frame record, not a poll: the handover is a handful of frames long and every one of them has to be calm, so
# "no frame was ever black" is only provable from the frames themselves.
FRAMES = """(() => {
  window.__rec = [];
  const opacity = (el) => (el ? parseFloat(getComputedStyle(el).opacity) || 0 : 0);
  const tick = () => {
    const box = document.getElementById('attractstills'), dip = document.getElementById('attractdip');
    const overlay = document.getElementById('overlay');
    const imgs = box ? [...box.querySelectorAll('img')] : [];
    if (box) window.__rec.push({
      t: Math.round(performance.now()),
      box: box.classList.contains('on'),
      still: Math.max(...imgs.map(opacity), 0),
      srcs: imgs.filter((i) => opacity(i) > 0.01).map((i) => (i.getAttribute('src') || '').split('/').pop()),
      dip: opacity(dip),
      phase: window.__mm && window.__mm.attract ? window.__mm.attract().phase : null,
      loading: overlay ? overlay.classList.contains('loading') : null,
      bar: getComputedStyle(document.querySelector('#overlay .bar')).visibility,
    });
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
})();"""


def test_last_still_holds_then_crossfades_into_the_tour(server):
    """#2307: the last loading still stays fully on screen until the tour's first scene really plays, then fades out
    once. Before the fix endLoading() dropped both layers at once and startAttract() dipped the bare world to black,
    so the player saw a hard cut, then black, then the scene fading in."""
    with sync_playwright() as p:
        b, page, errors, _ = boot(p, server, init_script=FRAMES, served=["**/data/attract-hochrhein.json"])
        loaded(page)
        page.wait_for_function("() => !document.querySelector('#attractstills').classList.contains('on')", timeout=60000)
        rec = page.evaluate("() => window.__rec")
        b.close()

    built = next((k for k, r in enumerate(rec) if r["loading"] is False), None)
    assert built is not None, "the overlay never left its loading state"
    gone = next((k for k in range(built, len(rec)) if not rec[k]["box"]), None)
    assert gone is not None, f"the stills box never went away after the build ({len(rec) - built} frames)"
    handover = rec[built:gone + 1]

    black = [r for r in handover if r["dip"] > 0.01]
    assert black == [], f"the screen went black over the still: {black[:4]}"
    # The hold ends with the last full-opacity frame; the crossfade out is everything after it. The build can end in
    # the middle of a slideshow crossfade -- that one finishes on the compositor, so the first frames after the build
    # may still be reading the incoming picture's fade *in*, which is not the handover.
    full = [k for k, r in enumerate(handover) if r["still"] >= 0.99]
    assert full, f"the still was never held at full opacity: {handover[:4]}"
    pictures = {s for r in handover for s in r["srcs"]}
    assert len(pictures) <= 2, f"the slideshow stepped to another picture during the hold: {pictures}"
    assert handover[full[-1] + 1]["phase"] == "play", f"the still started fading before the scene played: {handover[full[-1] + 1]}"
    assert handover[-1]["phase"] == "play", f"the still left before the tour played: {handover[-1]}"
    # #2288 keeps the bar hidden while the world is built; #2307 hands it back the moment the build ends, so the
    # player can press a start button during the hold instead of waiting it out behind the picture.
    assert [r for r in rec[:built] if r["box"] and r["bar"] != "hidden"] == [], "the bar stays hidden while the world is built"
    assert [r for r in handover if r["bar"] != "visible"] == [], f"the bar is back from the end of loading: {handover[0]}"
    assert errors == []


def test_still_leaves_at_once_when_the_player_starts_a_run(server):
    """The hold never traps the player behind a picture: pressing a start button drops the still now, not after the
    hold limit -- which, counted in clamped frames, is far more than these few seconds on any slow browser, so this
    can only pass through the abandon path."""
    with sync_playwright() as p:
        b, page, errors, _ = boot(p, server)
        loaded(page)
        page.click("#cruisebtn")
        page.wait_for_function("() => window.__mm.stills().state === 'off'", timeout=15000)
        left = page.evaluate("() => window.__mm.stills()")
        b.close()
    assert left["on"] is False, f"the stills box is gone with the still: {left}"
    assert left["playFrames"] == 0, f"no scene ever played, so the still left because the player did: {left}"
    assert left["heldMs"] < 4000, f"the still left on the player's button, not on the hold limit: {left}"
    assert errors == []


# ---------- the live tour ----------

def test_tour_runs_after_load(server):
    with sync_playwright() as p:
        b, page, errors, _ = boot(p, server)
        loaded(page)
        page.wait_for_function(TOURING, timeout=60000)
        seen, first = set(), page.evaluate("() => window.__mm.attract()")
        for _ in range(8):                       # the scenes are 6-8 s: two of them fit in a 20 s window
            page.wait_for_timeout(2500)
            seen.add(page.evaluate("() => window.__mm.attract().scene"))
            if len(seen - {None}) >= 2:
                break
        b.close()
    assert first["on"] and first["tracks"]
    assert len(seen - {None}) >= 2, f"the tour moved on to another scene: {seen}"
    assert errors == []


def test_postauto_scene_shows_thanks(server):
    with sync_playwright() as p:
        b, page, errors, _ = boot(p, server)
        loaded(page)
        go(page, "postauto-thanks")
        led = page.evaluate("() => window.__mm.attractLed()")
        page.wait_for_timeout(4200)              # the rear display has to stay readable for the 4 s of #800
        still = page.evaluate("() => window.__mm.attractLed()")
        state = page.evaluate("() => window.__mm.attract()")
        b.close()
    assert led["thanks"] == "Thank you!", led
    assert still == led, "the thank-you does not change while the scene runs"
    assert state["scene"] == "postauto-thanks" and state["vehicles"] == 1
    assert errors == []



def test_harvester_scene_reel_turns(server):
    """#2317: the green combine harvester crosses its field with the reel turning. The full world: the field and the
    model exist only there."""
    with sync_playwright() as p:
        b, page, errors, _ = boot(p, server, full_world=True)
        loaded(page)
        go(page, "harvester-field")
        first = page.evaluate("() => window.__mm.attract().poses[0].reel")
        page.wait_for_timeout(1500)
        state = page.evaluate("() => window.__mm.attract()")
        b.close()
    assert state["scene"] == "harvester-field" and state["vehicles"] == 1, state
    assert first is not None, "the tour harvester has a reel to turn"
    assert state["poses"][0]["reel"] != first, "the reel turns while the scene plays"
    assert errors == []


CAR_SCENES = ["sisseln-car", "postauto-thanks", "sportscar-country", "duck-1952", "boxer-nitro", "tanker-suedspange",
              "harvester-field"]
# x of the open river under the Sisseln bridge (road 52453787, abutments at 1287.5 and 1326.9): the bed lies 2-4 m under
# the deck there. Over the two abutments the deck meets the bank (0.2-0.4 m over the ground at the east end), so a car
# correctly on the deck is not 2 m over "the bed" -- only the river span can tell a deck from the river bed.
# #2476 lifts the west bank road up to the abutment and the road-end band carries that ground about 10 m into the span
# (0.3 m under the deck at x 1294, 0.9 m at 1297), so the open river starts at about x 1299 now.
SISSELN_DECK = (1300.0, 1316.0)
ON_ROAD = """() => {
  const out = [];
  for (let t = 0; t <= 7.0001; t += 0.5) {       // the shortest of the car scenes; attractDraw clamps to the track anyway
    const s = window.__mm.attractDraw(t);
    const [x, y, z] = s.pos;
    out.push({ t, x, y, z, pitch: s.rot[2], ground: window.__mm.ground(x, z, y), terrain: window.__mm.terrainAt(x, z) });
  }
  return out;
}"""


def test_car_scenes_stand_on_the_road(server):
    """#2251: a tour car stands on whatever the player's car would stand on there (and the harvester on its field, #2317)
    -- the Sisseln bridge deck included, not the river bed under it. The full world, as the roads and the deck only exist there."""
    with sync_playwright() as p:
        b, page, errors, _ = boot(p, server, full_world=True)
        loaded(page)
        samples = {}
        for scene in CAR_SCENES:
            go(page, scene)
            samples[scene] = page.evaluate(ON_ROAD)
        b.close()
    for scene, taken in samples.items():
        assert len(taken) >= 14, f"{scene}: only {len(taken)} samples"
        worst = max(taken, key=lambda s: abs(s["y"] - s["ground"]))
        assert abs(worst["y"] - worst["ground"]) < 0.05, f"{scene} floats at {worst['t']} s: {worst}"
    deck = [s for s in samples["sisseln-car"] if SISSELN_DECK[0] < s["x"] < SISSELN_DECK[1]]
    assert len(deck) >= 2, f"the Sisseln shot crosses the bridge: {[s['x'] for s in samples['sisseln-car']]}"
    lowest = min(s["y"] - s["terrain"] for s in deck)
    assert lowest > 2, f"over the bridge the car stands on the deck, not in the river: {lowest:.2f} m over the bed"
    assert errors == []


def test_coupe_scene_cuts_slips_and_smokes(server):
    """#2393: the tour opens on the coupé -- four hard-cut shots (the clock picks the shot, the car jumps place at a
    cut), the handbrake turn slips the body past its direction of travel and the rear tyres smoke, all on the ground."""
    with sync_playwright() as p:
        b, page, errors, _ = boot(p, server, full_world=True)
        loaded(page)
        go(page, "coupe-drift")
        at = lambda t: page.evaluate(f"""() => {{ window.__mm.attractDraw({t});      // the pose is read in the same tick: the tour's own clock runs on
          const a = window.__mm.attract(); return {{ shot: a.shot, slip: a.slip }}; }}""")
        cuts = {t: at(t) for t in (1, 5, 9, 13)}
        jump = page.evaluate("""() => {
          const a = window.__mm.attractDraw(6.99), b = window.__mm.attractDraw(7.01);   // the cut into the hairpin
          return Math.hypot(a.pos[0] - b.pos[0], a.pos[1] - b.pos[1], a.pos[2] - b.pos[2]);
        }""")
        page.wait_for_function("() => window.__mm.attract().t >= 10.5", timeout=30000)   # the live tour reaches the spin
        spinning = page.evaluate("() => { const a = window.__mm.attract(); return { slip: a.slip, smoke: a.smoke }; }")
        ground = page.evaluate("""() => {
          let worst = 0;
          for (let t = 0; t <= 15.0001; t += 0.5) {
            const s = window.__mm.attractDraw(t);
            worst = Math.max(worst, Math.abs(s.pos[1] - window.__mm.ground(s.pos[0], s.pos[2], s.pos[1])));
          }
          return worst;
        }""")
        b.close()
    assert [cuts[t]["shot"] for t in (1, 5, 9, 13)] == [0, 1, 2, 3], cuts   # the shots start at 0 / 3.5 / 7 / 12 s
    assert jump > 100, f"the car changes place at the hard cut into the hairpin: only {jump:.0f} m"
    assert spinning["slip"] > 2.0, spinning        # the handbrake turn: the body points past 115 degrees of slip
    assert spinning["smoke"] > 0, spinning        # and the rear tyres smoke while it spins
    assert ground < 0.05, f"the coupé stands on the ground in every shot: {ground:.3f} m off"
    assert errors == []


# #2316: the Plattform Sisslerfeld orbit -- the tower stands at (304.8, 427.1), the camera path stays within 20 m of it
# (a 16 m radius) and sweeps half a round, so it moves well over 20 m between t = 0 and t = 7.
PLATTFORM_TOWER = (304.8, 427.1)


def test_plattform_orbit_scene_runs(server):
    """#2316: the plattform-orbit scene runs with no vehicle at all -- the platform is the subject -- and is never
    marked failed. The full world, as the tower is a landmark of the real layout."""
    with sync_playwright() as p:
        b, page, errors, _ = boot(p, server, full_world=True)
        loaded(page)
        go(page, "plattform-orbit")
        state = page.evaluate("() => window.__mm.attract()")
        cam = {t: page.evaluate(f"() => window.__mm.attractDraw({t})")["cam"] for t in (0, 7)}
        b.close()
    assert state["scene"] == "plattform-orbit", state
    assert state["vehicles"] == 0, f"no vehicle in the orbit shot: {state}"
    assert state["failed"] == [], "the orbit scene is never marked failed"
    assert errors == []
    moved = math.hypot(cam[0][0] - cam[7][0], cam[0][2] - cam[7][2])
    assert moved > 20, f"the camera floats half a round, {moved:.1f} m in 7 s"
    for t, pos in cam.items():
        near = math.hypot(pos[0] - PLATTFORM_TOWER[0], pos[2] - PLATTFORM_TOWER[1])
        assert near < 20, f"the camera stays near the tower at t = {t}: {pos}"


# #2429: the landmark scenes -- one 4.5 s camera-only orbit per shot, the shots starting at 0 / 4.5 / 9 s; the third
# Stein shot is the flight through the covered Holzbruecke. Each row: the shot's building centre and orbit radius,
# None standing for the bridge flight (checked on the deck instead of on a circle).
LANDMARK_ORBITS = {
    "landmarks-sisseln": [((1744, -425), 28), ((1965, -323), 24)],
    "landmarks-industrie": [((1833, 628), 80), ((1065, 345), 135), ((1126, -94), 75)],
    "landmarks-stein": [((-1178, 796), 42), ((-1182.4, -83.4), 60), None],
}


@pytest.mark.parametrize("scene", list(LANDMARK_ORBITS))
def test_landmark_scenes_run_with_no_vehicle(server, scene):
    """#2429: each landmark scene runs with no vehicle, is never marked failed, and the camera is at the right
    landmark in every shot -- on its orbit circle around that shot's building, on the bridge deck in the flight.
    The full world: the buildings and the Holzbruecke only exist there."""
    with sync_playwright() as p:
        b, page, errors, _ = boot(p, server, full_world=True)
        loaded(page)
        go(page, scene)
        state = page.evaluate("() => window.__mm.attract()")
        drawn = {}
        for k in range(len(LANDMARK_ORBITS[scene])):
            t = 4.5 * k + 0.1                     # the shots start at 0 / 4.5 / 9 s
            drawn[k] = page.evaluate(f"""() => {{ const d = window.__mm.attractDraw({t});
              return {{ shot: window.__mm.attract().shot, cam: d.cam }}; }}""")
        b.close()
    assert state["scene"] == scene, state
    assert state["vehicles"] == 0, f"no vehicle in the landmark shots: {state}"
    assert state["failed"] == [], "the landmark scene is never marked failed"
    for k, orbit in enumerate(LANDMARK_ORBITS[scene]):
        cam = drawn[k]["cam"]
        assert drawn[k]["shot"] == k, f"shot {k + 1} of {scene} starts at {4.5 * k} s: {drawn[k]}"
        if orbit is None:                          # the flight: 2 m over the deck, on the centreline stretch
            assert 4.8 <= cam[1] <= 6.0, f"{scene} shot 3 flies at y {cam[1]:.2f}, not over the deck: {cam}"
            assert -1210 <= cam[0] <= -1140, f"{scene} shot 3 is off the bridge walkway: {cam}"
        else:
            (cx, cz), radius = orbit
            near = math.hypot(cam[0] - cx, cam[2] - cz)
            assert abs(near - radius) < 3, \
                f"{scene} shot {k + 1} sits {near:.1f} m from the centre, not on the {radius} m orbit: {cam}"
    assert errors == []


# #2440: the landscape scene -- three hard-cut drone shots over the Jura ridge, the Sisslerfeld knoll and the meadow
# valley, 5 s each; the ridge and the knoll are 3 km apart, so the cut between shots 1 and 2 moves the camera by
# kilometres, and every shot floats high over the ground it looks down at.
def test_landscape_views_scene_cuts_between_three_views(server):
    """#2440: the vehicle-less landscape scene -- three hard-cut drone shots (the clock picks the shot, the camera
    jumps place at a cut), each at least 25 m over the ground. The full world, as the shots fly over its terrain."""
    with sync_playwright() as p:
        b, page, errors, _ = boot(p, server, full_world=True)
        loaded(page)
        go(page, "landscape-views")
        state = page.evaluate("() => window.__mm.attract()")
        at = lambda t: page.evaluate(f"""() => {{ window.__mm.attractDraw({t});      // the pose is read in the same tick: the tour's own clock runs on
          const a = window.__mm.attract(); return {{ shot: a.shot }}; }}""")
        cuts = {t: at(t) for t in (1, 6, 12)}
        jump = page.evaluate("""() => {
          const a = window.__mm.attractDraw(4.99), b = window.__mm.attractDraw(5.01);   // the cut into the knoll
          return Math.hypot(a.cam[0] - b.cam[0], a.cam[1] - b.cam[1], a.cam[2] - b.cam[2]);
        }""")
        ground = page.evaluate("""() => {
          let worst = Infinity, lowest = Infinity;
          for (let t = 0; t <= 15.0001; t += 0.5) {
            const s = window.__mm.attractDraw(t);
            worst = Math.min(worst, s.cam[1] - window.__mm.ground(s.cam[0], s.cam[2], s.cam[1]));
            lowest = Math.min(lowest, s.cam[1]);
          }
          return { worst, lowest };
        }""")
        b.close()
    assert state["scene"] == "landscape-views", state
    assert state["vehicles"] == 0, f"no vehicle in the landscape shots: {state}"
    assert state["failed"] == [], "the landscape scene is never marked failed"
    assert [cuts[t]["shot"] for t in (1, 6, 12)] == [0, 1, 2], cuts   # the shots start at 0 / 5 / 10 s
    assert jump > 500, f"the camera changes place at the hard cut into the knoll: only {jump:.0f} m"
    assert ground["worst"] >= 25, f"the camera stays at least 25 m over the ground: {ground['worst']:.1f} m"
    assert ground["lowest"] >= 0, f"the camera never dips below y 0: {ground['lowest']:.1f} m"
    assert errors == []


def test_boxer_scene_keeps_its_nitro_flames_in_the_middle(server):
    """#2319: the Boxer at top speed, nitro cones lit and near the middle of the picture the whole scene."""
    with sync_playwright() as p:
        b, page, errors, _ = boot(p, server, full_world=True)
        loaded(page)
        go(page, "boxer-nitro")
        lit = page.evaluate("() => window.__mm.attract().nitro")
        shots = [page.evaluate(f"() => window.__mm.attractDraw({t})") for t in (0, 1, 2, 3, 4, 5, 6, 7)]
        b.close()
    assert lit, "the nitro cones are lit while the scene plays"
    for t, s in enumerate(shots):
        x, y, z = s["flame"]
        assert abs(x) < 0.3 and abs(y) < 0.45 and z < 1, f"at {t} s the flame is at {s['flame']}, not in the middle of the picture"
    assert errors == []


def test_cub_flies_the_rhine_scene_alone(server):
    with sync_playwright() as p:
        b, page, errors, _ = boot(p, server)
        loaded(page)
        go(page, "planes-rhine")
        state = page.evaluate("() => window.__mm.attract()")
        b.close()
    assert state["vehicles"] == 1, f"the Super Cub flies alone: {state}"
    assert errors == []


def test_venom_scene_loops_rocks_and_clears_the_ground(server):
    with sync_playwright() as p:
        b, page, errors, _ = boot(p, server, full_world=True)
        loaded(page)
        go(page, "venom-action")
        state = page.evaluate("() => window.__mm.attract()")
        samples = [page.evaluate(f"() => window.__mm.attractDraw({t})") for t in (0.5, 3.3, 5.5, 7.4)]
        clearance = page.evaluate("""() => {
            let worst = Infinity;
            for (let t = 0; t <= 8; t += 0.5) {
                const s = window.__mm.attractDraw(t);
                worst = Math.min(worst, s.cam[1] - window.__mm.terrainAt(s.cam[0], s.cam[2]), s.pos[1] - window.__mm.terrainAt(s.pos[0], s.pos[2]));
            }
            return worst;
        }""")
        b.close()
    assert state["vehicles"] == 1 and state["flame"] is True and state["gear"] is False, state
    assert abs(samples[1]["rot"][2]) > 2.5, f"upside down at the top of the loop: {samples[1]}"      # pitch past 143 degrees at 3.3 s
    assert abs(samples[2]["rot"][0]) > 0.3, f"banked while rocking: {samples[2]}"                      # roll 20 degrees at 5.5 s
    assert abs(samples[3]["rot"][0]) < 0.05, f"level again at 7.4 s: {samples[3]}"
    assert abs(samples[0]["rot"][0]) < 0.05
    assert clearance >= 10, f"the camera or the jet is {clearance:.1f} m above the ground at its lowest"
    assert errors == []


def test_venom_valley_cuts_to_the_cockpit_with_the_hud(server):
    """#2399: the valley pass -- the roadside fly-by, the hard cut into the cockpit with the green HUD over a menu
    ghosted to 15 %, the cut back out to the chase; a race started mid-cockpit-shot leaves no cabin, no HUD and a
    normal menu. Each sampled second is drawn and read inside the one evaluate, so the running frame clock cannot
    flip the shot between the two; only the green pixels need a painted frame, read while the scene's own clock is
    in the shot."""
    with sync_playwright() as p:
        b, page, errors, _ = boot(p, server, full_world=True)
        loaded(page)
        go(page, "venom-valley")

        def shot_at(t):
            return page.evaluate(f"""() => {{
                window.__mm.attractDraw({t});
                const a = window.__mm.attract(), hud = a.hud;
                return {{ cockpit: a.cockpit, drawn: window.__mm.jetHud().drawn, cabin: a.drawnCabin,
                         cls: document.getElementById('overlay').classList.contains('cockpit'),
                         hud: hud ? {{ speed: hud.speed, hdg: hud.hdg, thr: hud.thr, vs: hud.vs }} : null }};
            }}""")

        s15, s4, s6, s85 = (shot_at(t) for t in (1.5, 4, 6, 8.5))
        clearance = page.evaluate("""() => {
            let worstJet = Infinity, worstCam = Infinity;
            for (let t = 0; t <= 10; t += 0.25) {
                const s = window.__mm.attractDraw(t);
                worstJet = Math.min(worstJet, s.pos[1] - window.__mm.terrainAt(s.pos[0], s.pos[2]));
                worstCam = Math.min(worstCam, s.cam[1] - window.__mm.terrainAt(s.cam[0], s.cam[2]));
            }
            return { jet: worstJet, cam: worstCam };
        }""")

        page.wait_for_function("() => window.__mm.attract().cockpit === true", timeout=180000)   # the scene's own clock reaches the cockpit shot
        green = page.evaluate(GREEN_PIXELS)
        page.evaluate("() => { window.__mm.attractDraw(5); document.getElementById('cruisebtn').click(); }")   # a race started mid-cockpit-shot, in the one JS task
        page.wait_for_timeout(500)
        after = page.evaluate("""() => ({ on: window.__mm.attract().on, drawn: window.__mm.jetHud().drawn,
                                          cabin: window.__mm.attract().drawnCabin, vehicles: window.__mm.attract().vehicles,
                                          cls: document.getElementById('overlay').classList.contains('cockpit') })""")
        b.close()

    assert not s15["cockpit"] and not s15["drawn"] and s15["cabin"] is False and not s15["cls"], f"shot 1 is the fly-by, no HUD: {s15}"
    for shot, name in ((s4, "t = 4"), (s6, "t = 6")):
        assert shot["cockpit"] and shot["drawn"] and shot["cls"], f"the cockpit shot at {name}: {shot}"
        assert shot["cabin"] is True, f"the drawn cabin is on at {name}: {shot}"
        assert 190 <= shot["hud"]["speed"] <= 250, f"the HUD reads the tour jet's own speed at {name}: {shot['hud']}"
    assert abs(s4["hud"]["hdg"] - s6["hud"]["hdg"]) > 30, f"the heading tape moves through the bend: {s4['hud']} vs {s6['hud']}"
    assert not s85["cockpit"] and not s85["drawn"] and not s85["cls"], f"the chase after the cut back has no HUD: {s85}"
    assert clearance["jet"] >= 20, f"the jet dips to {clearance['jet']:.1f} m over the terrain"
    assert clearance["cam"] >= 1, f"the camera dips to {clearance['cam']:.1f} m over the terrain"
    assert green > 50, f"the green HUD paints the canvas: {green} sampled pixels"
    assert after == {"on": False, "drawn": False, "cabin": None, "vehicles": 0, "cls": False}, f"the stopped tour leaves no cabin, no HUD and a normal menu: {after}"
    assert errors == []


def test_train_scene_hides_the_parked_loco(server):
    with sync_playwright() as p:
        b, page, errors, _ = boot(p, server, full_world=True)
        loaded(page)
        go(page, "train")
        during = page.evaluate("() => window.__mm.attract()")
        go(page, "postauto-thanks")
        after_scene = page.evaluate("() => window.__mm.attract()")
        go(page, "train")
        page.click("#cruisebtn")                  # the tour stops mid-scene
        page.wait_for_timeout(500)
        after_stop = page.evaluate("() => window.__mm.attract()")
        b.close()
    assert during["locoShown"] is False, "the parked loco is out of the train shot"
    assert after_scene["locoShown"] is True, "and back once another scene plays"
    assert after_stop["locoShown"] is True, "and back when the tour stops mid-scene"


def test_train_scene_loco_wheels_turn(server):
    """#2334: the loco's driving wheels and rods turn in the Intro's train scene, as when driving it yourself.
    The train scene is procedural (no GLTF, no full world needed), so the tour loop runs on the lightweight world
    and the wheel angle advances between two reads about 1 s apart."""
    with sync_playwright() as p:
        b, page, errors, _ = boot(p, server)
        loaded(page)
        go(page, "train")
        first = page.evaluate("() => window.__mm.attract().locoWheel")
        page.wait_for_timeout(1100)
        second = page.evaluate("() => window.__mm.attract().locoWheel")
        b.close()
    assert first is not None and second is not None, f"the tour loco exposes its wheel angle: {first}, {second}"
    assert second != first, f"the driving wheel turns along the track: {first} -> {second}"


def test_tanker_trailer_wheels_turn(server):
    """#2318: the tour tanker's drawbar trailer rolls its trailer wheels, as the player's truck does -- the side-on
    camera would show standing wheels. Needs the full world (the tanker glTF is a vehicle model, the scene's road
    only exists there); the wheel angle advances between two reads about 0.5 s apart (the two stills of the plan)."""
    with sync_playwright() as p:
        b, page, errors, _ = boot(p, server, full_world=True)
        loaded(page)
        go(page, "tanker-suedspange")
        first = page.evaluate("() => window.__mm.attract().trailerWheel")
        page.wait_for_timeout(600)
        second = page.evaluate("() => window.__mm.attract().trailerWheel")
        b.close()
    assert first is not None and second is not None, f"the tour tanker exposes its trailer-wheel angle: {first}, {second}"
    assert second != first, f"the trailer wheels roll along the track: {first} -> {second}"


def test_scene_change_hides_the_last_scenes_vehicles(server):
    """#2253: the Mazda of sisseln-car stayed drawn (visible undefined, not false) and stood on the Ente's road."""
    with sync_playwright() as p:
        b, page, errors, _ = boot(p, server)
        loaded(page)
        go(page, "sisseln-car")
        go(page, "postauto-thanks")
        nodes = page.evaluate("() => window.__mm.attractNodes()")
        b.close()
    assert len(nodes) >= 2, f"the Mazda and the bus are both cached: {nodes}"
    assert nodes.count(True) == 1, f"only the bus is out: {nodes}"
    assert all(v is True or v is False for v in nodes), f"a hidden tour vehicle is visible === false, never undefined: {nodes}"
    assert errors == []


def test_missing_gltf_skips_scene(server):
    with sync_playwright() as p:
        b, page, errors, logs = boot(p, server)
        page.route("**/assets/etype.glb", lambda r: r.fulfill(status=404, body=""))
        loaded(page)
        go(page, "train")                        # the scene before the sports car in the modern group
        page.wait_for_function("() => window.__mm.attract().skipped.includes('sportscar-country')", timeout=60000)
        state = page.evaluate("() => window.__mm.attract()")
        b.close()
    assert state["on"], "the loop goes on after a scene it cannot run"
    assert any("skipping the sportscar-country scene" in t for t in logs), "the skip is logged"
    assert errors == []


# ---------- start, panels and return ----------

@pytest.mark.parametrize("scene", ["cablecar-future", "duck-1952"])
def test_mode_start_leaves_nothing_behind(server, scene):
    with sync_playwright() as p:
        b, page, errors, _ = boot(p, server, full_world=True)
        loaded(page)
        go(page, scene)
        before = page.evaluate("() => ({ car: window.__mm.carsel().id, layer: window.__mm.attract().layer })")
        page.click("#cruisebtn")
        page.wait_for_timeout(500)
        after = page.evaluate("""() => ({ attract: window.__mm.attract(), era: window.__mm.era().on,
          future: window.__mm.future().on, car: window.__mm.carsel().id })""")
        b.close()
    assert before["layer"] == ("future" if scene == "cablecar-future" else "1952"), before
    assert after["attract"]["on"] is False and after["attract"]["vehicles"] == 0, after
    assert after["era"] is False and after["future"] is False, after
    assert after["car"] == before["car"], "the player keeps the car they chose, never the tour's Ente"
    assert errors == []


def test_start_right_after_load(server):
    with sync_playwright() as p:
        b, page, errors, _ = boot(p, server)
        loaded(page)
        page.click("#cruisebtn")                 # before the first scene has had a chance to be placed
        page.wait_for_timeout(500)
        after = page.evaluate("""() => ({ attract: window.__mm.attract(), era: window.__mm.era().on,
          future: window.__mm.future().on })""")
        b.close()
    assert after["attract"]["on"] is False and after["attract"]["vehicles"] == 0, after
    assert after["era"] is False and after["future"] is False, after
    assert errors == []


def test_subpanel_stops_and_restarts_tour(server):
    with sync_playwright() as p:
        b, page, errors, _ = boot(p, server, full_world=True)
        loaded(page)
        go(page, "duck-1952")
        page.wait_for_function("() => window.__mm.gltfVehicle('coupe').state === 'ready'", timeout=120000)   # #2393: the tour now restarts at the coupé scene, whose model has to be in
        page.evaluate("() => window.__mm.openCarSel()")
        page.wait_for_function("() => !window.__mm.attract().on", timeout=20000)
        inside = page.evaluate("""() => ({ attract: window.__mm.attract(), era: window.__mm.era().on,
          future: window.__mm.future().on })""")
        page.click("#csback")
        page.wait_for_function(TOURING, timeout=60000)
        back = page.evaluate("() => window.__mm.attract()")
        b.close()
    assert inside["attract"]["vehicles"] == 0 and inside["era"] is False and inside["future"] is False, inside
    assert back["scene"] == "coupe-drift", f"the tour restarts at scene 1: {back}"
    assert errors == []


def test_dip_stays_behind_the_whole_menu(server):
    """The dip to black between two tour scenes (#2249) darkens the scene, not the menu: the logo and every button
    stay drawn on top of it. It used to cover the menu's plain content while the music switch's position:relative
    track painted over it, so only that switch floated through the black. Hit-testing follows paint order,
    so the dip is made hit-testable and held at full black for the check."""
    with sync_playwright() as p:
        b, page, errors, _ = boot(p, server)
        loaded(page)
        page.wait_for_function(TOURING, timeout=60000)
        on_top = page.evaluate("""() => {
          const dip = document.getElementById('attractdip');
          dip.style.transition = 'none'; dip.style.opacity = '1'; dip.style.pointerEvents = 'auto';
          const top = (sel) => { const el = document.querySelector(sel), r = el.getBoundingClientRect();
            const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
            return hit === el || el.contains(hit) || `${hit?.id || hit?.tagName} at ${[r.left, r.top, r.width, r.height].map(Math.round)}`; };
          return { logo: top('.logo h1'), cruise: top('#cruisebtn'), settings: top('#settingsbtn') };
        }""")
        b.close()
    assert all(v is True for v in on_top.values()), f"drawn under the dip: {on_top}"
    assert errors == []


def test_tour_hides_the_race_markers(server):
    """The yellow checkpoint pillars and the finish gate are built visible and only a run sets them per mode, so the
    tour behind the menu used to show them in its shots. The tour hides them; a run that needs them brings them back."""
    with sync_playwright() as p:
        b, page, errors, _ = boot(p, server)
        loaded(page)
        page.wait_for_function(TOURING, timeout=60000)
        touring = page.evaluate("() => window.__mm.attract().markers")
        page.click("#startbtn")
        page.wait_for_function("() => !window.__mm.attract().on", timeout=60000)
        racing = page.evaluate("() => window.__mm.attract().markers")
        b.close()
    assert touring is False, "no checkpoint pillar or finish gate in the tour"
    assert racing is True, "the time trial shows its checkpoints again"
    assert errors == []


def test_back_to_menu_restarts_tour(server):
    with sync_playwright() as p:
        b, page, errors, _ = boot(p, server)
        loaded(page)
        page.wait_for_function(TOURING, timeout=60000)
        page.wait_for_function("() => window.__mm.gltfVehicle('coupe').state === 'ready'", timeout=120000)   # #2393: the tour now restarts at the coupé scene, whose model has to be in
        page.click("#cruisebtn")
        page.wait_for_timeout(300)
        page.evaluate("() => window.__mm.toMenu()")
        page.wait_for_function(TOURING, timeout=60000)
        state = page.evaluate("""() => ({ attract: window.__mm.attract(),
          stills: document.querySelector('#attractstills').classList.contains('on') })""")
        b.close()
    assert state["attract"]["on"] and state["attract"]["scene"] == "coupe-drift", state
    assert state["stills"] is False, "the world is built, so no stills on the way back"
    assert errors == []


def test_run_started_mid_fade_drops_the_stills(server):
    """#2317: the last loading still already fading when the player starts a run -- the hidden overlay fires no
    transitionend, so the picture must go with the click, not with the 1.5 s fallback."""
    with sync_playwright() as p:
        b, page, errors, _ = boot(p, server)
        loaded(page)
        page.wait_for_function("() => window.__mm.stills().state === 'fading'", timeout=60000)
        page.click("#cruisebtn")
        stills = page.evaluate("() => window.__mm.stills()")
        b.close()
    assert stills["state"] == "off" and stills["on"] is False, stills
    assert errors == []


def test_no_tour_on_the_result_screen(server):
    with sync_playwright() as p:
        b, page, errors, _ = boot(p, server)
        loaded(page)
        page.click("#cruisebtn")
        page.wait_for_timeout(300)
        page.evaluate("() => window.__mm.finishNow()")
        page.wait_for_timeout(500)
        state = page.evaluate("""() => ({ attract: window.__mm.attract(), result: !document.querySelector('#result').hidden,
          overlay: !document.querySelector('#overlay').hidden })""")
        b.close()
    assert state["result"] and state["overlay"], "the result is up over the menu"
    assert state["attract"]["on"] is False, state
    assert errors == []


def test_hidden_tab_pauses_tour(server):
    with sync_playwright() as p:
        b, page, errors, _ = boot(p, server)
        loaded(page)
        go(page, "train")
        page.evaluate("() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); }")
        page.wait_for_timeout(200)
        frozen = page.evaluate("() => window.__mm.attract().t")
        page.wait_for_timeout(1200)
        after = page.evaluate("() => window.__mm.attract()")
        b.close()
    assert abs(after["t"] - frozen) < 0.05, f"the scene clock stands still in a hidden tab: {frozen} -> {after['t']}"
    assert after["scene"] == "train", "and it resumes on the same scene"
    assert errors == []


def test_no_tour_for_other_worlds(server):
    with sync_playwright() as p:
        b, page, errors, _ = boot(p, server, "?region=ehrendingen")
        loaded(page)
        page.wait_for_timeout(2000)
        state = page.evaluate("() => window.__mm.attract()")
        b.close()
    assert state["on"] is False and state["tracks"] is False, state
    assert errors == []


def test_reduced_motion_holds_a_fixed_shot(server):
    with sync_playwright() as p:
        b, page, errors, _ = boot(p, server, motion="reduce")
        loaded(page)
        go(page, "train")
        first = page.evaluate("() => window.__mm.attract().pos")
        page.wait_for_timeout(1500)
        later = page.evaluate("() => window.__mm.attract().pos")
        b.close()
    moved = max(abs(a - bb) for a, bb in zip(first, later))
    assert moved < 0.01, f"the camera holds its shot with prefers-reduced-motion: {first} -> {later}"
    assert errors == []


def test_ctrl_y_on_the_menu_shows_1952_and_the_tour_steps_aside(server):
    """Ctrl+Y on the start screen still shows 1952 behind the menu with the Ente; the tour stops and stays away until
    the next run, so it never switches the layer back under the player."""
    with sync_playwright() as p:
        b, page, errors, _ = boot(p, server, full_world=True)
        loaded(page)
        page.wait_for_function(TOURING, timeout=120000)
        page.keyboard.press("Control+y")
        page.wait_for_function("() => window.__mm.era().on", timeout=60000)
        page.wait_for_timeout(3000)
        held = page.evaluate("() => ({ attract: window.__mm.attract(), era: window.__mm.era().on, car: window.__mm.carsel().id })")
        page.click("#cruisebtn")
        page.wait_for_timeout(300)
        page.evaluate("() => window.__mm.toMenu()")
        page.wait_for_function(TOURING, timeout=120000)
        back = page.evaluate("() => window.__mm.attract()")
        b.close()
    assert held["attract"]["on"] is False and held["attract"]["vehicles"] == 0, held
    assert held["era"] is True and held["car"] == "duck", held
    assert back["on"] is True, f"the tour comes back after the next run: {back}"
    assert errors == []
