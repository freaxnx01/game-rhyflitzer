"""#1686: the two planned Rhine crossings of the future mode „Sisslerfeld morgen" (phase 2 of #582).
They exist only while the future state is on, the car drives both of them on the deck surface, and today's world
is untouched. OSM world with the real terrain. Slow (Playwright): run in the foreground."""
import math
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

WORLD = Path(__file__).parents[1] / "data" / "world_hochrhein.json"
needs_world = pytest.mark.skipif(not WORLD.exists(), reason="run pipeline/osm.py build first")
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
READY = ("() => window.__mm && window.__mm.futureCrossings && window.__mm.sim"
         " && document.querySelector('#worldstatus')?.textContent")
T = 300000
# where the car starts its drive: a point on each crossing's south approach, and how far down the chain it must get
DRIVES = {"sisseln": {"at": (1358.9, -172.0), "past": -705.0, "secs": 45},
          "stein": {"at": (-844.1, -334.0), "past": -800.0, "secs": 45}}


def boot(p, server):
    b = p.chromium.launch(args=ARGS)
    page = b.new_page(viewport={"width": 1280, "height": 720})
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(f"{server}/index.html")
    page.wait_for_function(READY, timeout=T)
    assert page.evaluate("() => window.__mm.layout") == "osm"
    page.click("#startbtn")
    page.wait_for_function("() => document.querySelector('#overlay').hidden", timeout=T)
    return b, page, errors


def decks(page):
    return {d["id"]: d for d in page.evaluate("() => window.__mm.futureCrossings().decks")}


def surface_at(d, t):
    """pontoon.js pontoonSurfaceAt, so the test knows what height the deck owes the car at t."""
    u = max(0.0, min(d["len"], t))
    if u < d["rampNear"]:
        return d["hNear"] + (d["deckH"] - d["hNear"]) * (u / d["rampNear"])
    if u > d["len"] - d["rampFar"]:
        return d["hFar"] + (d["deckH"] - d["hFar"]) * ((d["len"] - u) / d["rampFar"])
    return d["deckH"]


def along(d, x, z):
    return (x - d["a"][0]) * (d["b"][0] - d["a"][0]) / d["len"] + (z - d["a"][1]) * (d["b"][1] - d["a"][1]) / d["len"]


def middle(d):
    return (d["a"][0] + d["b"][0]) / 2, (d["a"][1] + d["b"][1]) / 2


def ground(page, x, z):
    return page.evaluate("([x, z]) => window.__mm.ground(x, z, 1e4)", [x, z])


def drive(page, x, z, th, past, secs, step=0.25):
    """Hold the gas from (x, z) and report every quarter second: the car's spot, its height and its deck.
    The drive stops the moment it is past `past` -- driving on for another kilometre only wrecks the car."""
    return page.evaluate(
        """([x, z, th, past, secs, step]) => { window.__mm.place(x, z, th); const out = [];
            for (let i = 0; i < secs / step; i++) { window.__mm.step(step, ['KeyW']); const c = window.__mm.car();
              out.push([c.x, c.z, c.y, c.bridge]); if (c.z <= past) break; }
            return out; }""",
        [x, z, th, past, secs, step])


@needs_world
def test_crossings_exist_only_in_the_future_and_carry_the_car(server):
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
        try:
            page.evaluate("() => window.__mm.setFuture(false)")
            off = page.evaluate("() => window.__mm.futureCrossings()")
            ds = decks(page)
            bed = {i: ground(page, *middle(d)) for i, d in ds.items()}
            page.evaluate("() => window.__mm.setFuture(true)")
            on = page.evaluate("() => window.__mm.futureCrossings()")
            deck = {i: ground(page, *middle(d)) for i, d in ds.items()}
            runs = {}
            for i, d in ds.items():
                x, z = DRIVES[i]["at"]
                th = math.atan2(d["a"][1] - z, d["a"][0] - x)   # down the approach, towards the deck's near end
                runs[i] = drive(page, x, z, th, DRIVES[i]["past"], DRIVES[i]["secs"])
            page.evaluate("() => window.__mm.setFuture(false)")
            back = {i: ground(page, *middle(d)) for i, d in ds.items()}
            after = page.evaluate("() => window.__mm.futureCrossings()")
        finally:
            b.close()

    assert sorted(ds) == ["sisseln", "stein"], ds
    assert ds["stein"]["busOnly"] is True and ds["sisseln"]["busOnly"] is False, ds   # B is the bus/bike/foot one
    assert off["on"] is False and off["solidsOn"] == 0 and off["solids"] > 0, off
    assert on["on"] is True and on["solidsOn"] == on["solids"], on
    assert on["signs"] == 2, on   # #1740: one no-car sign at each end of crossing B
    assert after == off, (after, off)

    for i, d in ds.items():
        # today the deck middle is the river bed, far below the deck; the future puts the deck there and takes it away again
        assert bed[i] < d["deckH"] - 3, (i, bed[i], d["deckH"])
        assert abs(deck[i] - d["deckH"]) < 0.1, (i, deck[i], d["deckH"])
        assert back[i] == bed[i], (i, back[i], bed[i])

        run = runs[i]
        assert min(z for _, z, _, _ in run) <= DRIVES[i]["past"], (i, min(z for _, z, _, _ in run))
        # everywhere the car was over the span it stood on the deck surface, not in the water
        on_span = [(x, z, y, br) for x, z, y, br in run if 5 <= along(d, x, z) <= d["len"] - 5]
        assert len(on_span) > 20, (i, len(on_span))
        for x, z, y, br in on_span:
            assert br is True, (i, x, z, y, "not on the deck")
            assert abs(y - surface_at(d, along(d, x, z))) < 0.6, (i, x, z, y, surface_at(d, along(d, x, z)))
    assert errors == []


# #2112: the tour's last leg. After the cable-car ride the car stands on the Murger Weg (future.js afterRide); from there it must
# get to the bridge's north approach, over the deck, and down to station 4 on the south approach.
LEG_BACK = """async ([secs]) => {
  const { TOUR_DEFS } = await import('./future.js');
  const [after, st4] = [TOUR_DEFS.hochrhein.stations[2].afterRide, TOUR_DEFS.hochrhein.stations[3]];
  window.__mm.place(after.x, after.z, after.th);
  const out = []; let turned = false, near = Infinity, speed = 0;
  for (let i = 0; i < secs / 0.1; i++) {
    const c = window.__mm.car(), th = window.__mm.foot().th;
    if (c.x > 1342) turned = true;   // the Murger Weg east to the approach, then south over the deck on its axis x = 1352
    const [gx, gz] = turned ? [1352, Math.min(st4.z, c.z + 20)] : [1360, -721];
    let err = Math.atan2(gz - c.z, gx - c.x) - th; err = Math.atan2(Math.sin(err), Math.cos(err));
    const hold = c.x > 1200 && speed > 5 ? [] : ['KeyW'];   // a driver slows for the turn onto the bridge
    if (err > 0.04) hold.push('KeyD'); else if (err < -0.04) hold.push('KeyA');
    const s = window.__mm.step(0.1, hold); speed = s.speed;
    out.push([s.x, s.z, s.y, s.bridge]);
    near = Math.min(near, Math.hypot(st4.x - s.x, st4.z - s.z));
    if (turned && s.z >= st4.z - 6) break;
  }
  return { out, near, car: window.__mm.car() };
}"""


@needs_world
def test_the_car_drives_from_the_murger_weg_over_the_bridge_to_sisseln(server):
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
        try:
            page.evaluate("() => window.__mm.setFuture(true)")
            ds = list(decks(page).values())
            run = page.evaluate(LEG_BACK, [120])
        finally:
            b.close()
    d = next(d for d in ds if d["id"] == "sisseln")
    assert run["near"] < 12, run["car"]   # the car reached the last station's checkpoint (cpRadius is 25)
    # south over the span the car stood on the deck surface, on its axis, not beside it in the water
    span = [(x, z, y, br) for x, z, y, br in run["out"] if 5 <= along(d, x, z) <= d["len"] - 30]   # past the turn onto the approach
    assert len(span) > 20, len(span)
    for x, z, y, br in span:
        assert br is True and abs(x - 1352) < d["hw"], (x, z, y, br)
        assert abs(y - surface_at(d, along(d, x, z))) < 0.6, (x, z, y)
    assert errors == []


#  per 20 m of each deck and each side: is the parapet there solid, and does the deck centre carry the car?
PARAPET_PROBES = """(ds) => { const out = [];
  for (const d of ds) for (const s of [-1, 1]) for (let t = 0; t <= d.len; t += 20) {
    const ux = (d.b[0] - d.a[0]) / d.len, uz = (d.b[1] - d.a[1]) / d.len, o = s * (d.hw + 0.4);
    const cx = d.a[0] + ux * t, cz = d.a[1] + uz * t, x = cx - uz * o, z = cz + ux * o;
    window.__mm.place(x, z);
    out.push([x, z, window.__mm.futureCrossings().inside, !!window.__mm.probe(cx, cz).bridge]);
  }
  return out; }"""


@needs_world
def test_the_crossings_leave_todays_world_alone(server):
    """On every parapet line of both decks: today nothing is solid and nothing is a deck, in the future both are."""
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
        try:
            ds = list(decks(page).values())
            page.evaluate("() => window.__mm.setFuture(false)")
            today = page.evaluate(PARAPET_PROBES, ds)
            visible = page.evaluate("() => window.__mm.future().visible")
            page.evaluate("() => window.__mm.setFuture(true)")
            future = page.evaluate(PARAPET_PROBES, ds)
        finally:
            b.close()
    assert visible is False
    assert len(today) > 40, len(today)
    for x, z, inside, bridge in today:
        assert inside is False, (x, z, "a parapet is solid in today's world")
        assert bridge is False, (x, z, "a deck carries the car in today's world")
    assert all(bridge for *_, bridge in future), future                     # in the future the whole deck carries the car
    assert sum(1 for _, _, inside, _ in future if inside) > len(future) / 2, future   # and the parapets are back
    assert errors == []


ROAD_ROLES = {"road", "roadOsm", "roadPlain"}
# #2111: every 2 m along each approach, five lateral spots across the carriageway (fractions of hw): the topmost drawn
# surface and the highest field/meadow surface of today's merged meshes there
APPROACH_PROBES = """(ds) => { const spots = [];
  for (const d of ds) for (const [[ax, az], [bx, bz]] of d.approaches) {
    const len = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / len, uz = (bz - az) / len;
    for (let s = 0; s <= len; s += 2) for (const f of [-0.9, -0.45, 0, 0.45, 0.9]) {
      const l = f * d.hw;
      spots.push({ id: d.id, ax, s, f, x: ax + ux * s - uz * l, z: az + uz * s + ux * l });
    } }
  // one grid-indexed pass over all spots: a Raycaster tests every triangle of the merged meshes, ~1 s per spot in CI
  const pts = spots.map((q) => [q.x, q.z]), tops = window.__mm.topAtMany(pts), fields = window.__mm.indexTop(['field', 'meadow'], pts);
  return spots.map((q, i) => ({ ...q, role: tops[i] && tops[i].role, y: tops[i] && tops[i].y, field: fields[i] ?? -1e9 })); }"""


@needs_world
def test_the_approaches_lie_on_top_of_the_fields(server):
    """#2111: in the future no field parcel is drawn over an approach road; today and in 1952 the parcels are still there.
    Measured before the fix: 302 of 375 spots on Sisseln's south approach (s 16..148) had the field on top, up to 0.237 m."""
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
        try:
            ds = list(decks(page).values())
            page.evaluate("() => window.__mm.setFuture(true)")
            future = page.evaluate(APPROACH_PROBES, ds)
            page.evaluate("() => window.__mm.setFuture(false)")
            today = page.evaluate(APPROACH_PROBES, ds)
            shown_today = page.evaluate("() => window.__mm.futureCrossings().fieldsShown")
            page.keyboard.press("Control+y")
            era_shown = page.evaluate("() => window.__mm.futureCrossings().fieldsShown")
            page.keyboard.press("Control+y")
        finally:
            b.close()

    south = [q for q in future if q["id"] == "sisseln" and q["ax"] == 1360]
    assert len(south) == 375, len(south)                    # 75 stations x 5 spots, as measured
    for q in future:
        assert q["role"] in ROAD_ROLES, q                   # the road is the topmost surface everywhere
        assert q["field"] <= q["y"] - 0.03, q               # and no parcel left within 3 cm under it
    # today the cereal parcel 2861 still covers the measured stretch (s 24..148 of the south approach, centre line)
    measured = [q for q in today if q["id"] == "sisseln" and q["ax"] == 1360 and 24 <= q["s"] <= 148 and q["f"] == 0]
    assert sum(1 for q in measured if q["role"] == "field") >= 0.9 * len(measured), measured
    assert shown_today is True and era_shown is True        # the cut-off pieces stand today and in 1952
    assert errors == []
