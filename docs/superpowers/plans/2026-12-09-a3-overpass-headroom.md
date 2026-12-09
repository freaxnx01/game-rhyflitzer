# A3 headroom under overpasses (#1046) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Pin down with a regression test that the A3 passes under all 20 overpass / footbridge crossings with headroom, without a dip or a hit.

**Architecture:** The bug no longer reproduces on main: swissTLM3D deck heights (#1151/#1196) and the smoothed road profiles (#1152) put 4.88-7.67 m between deck and motorway at every crossing. This plan adds one pytest + Playwright file that finds the crossings from the world file and checks headroom, profile and a 120 km/h pass. **No game code changes.**

**Tech Stack:** Python pytest, Playwright (Chromium, swiftshader), the game's `window.__mm` debug hooks.

**Spec:** `docs/superpowers/specs/2026-12-09-a3-overpass-headroom-design.md`

## Global Constraints

- No change to `game.js`, `world.js`, `index.html`, data or pipeline files.
- Crossing rule: deck = road with `bridge` true; lower road = non-bridge, `cls` in `{motorway, motorway_link}`, `layer` (default 0) lower than the deck's; hit at least `DECK_END_GAP = 1` m along the deck from both deck ends (`world.js:208`).
- Today's set: exactly **20** crossings on these **11** decks: 186923097, 40388838, 171250354, 25459869, 45171814, 26393632, 4988492, 107186947, 112343927, 4988494, 4988504 — note 4988494 and 4988504 each cross only the link w60610916 once, so 9 decks × 2 + 2 × 1 = 20.
- Thresholds: `HEADROOM = 4.5` (deck surface − motorway surface), `UNDERSIDE = 3.9` (drawn ledge − motorway surface; lowest today 3.98 at w171250354 over w136754545), `ON_RIBBON = 0.05`, `MAX_STEP = 0.5` (1 m steps, ±40 m), drive at `33.3` m/s.
- Never loosen a threshold to make the test green. If it is red on main, stop and report (the spec's measurements are wrong or main moved).
- Run Playwright in the foreground with a generous timeout; commit and push the branch before running the browser tests.
- Browser tests on agent-dev run under `systemd-run --user --scope -q -p MemoryMax=3G -p MemorySwapMax=0`.

## Review Focus

- A world rebuild adds or removes a crossing: the data test must fail on the count, not silently skip a deck (covered: Task 1 asserts count and deck ids).
- A footbridge is not drivable, so `__mm.ground(x, z, 1e4)` returns the motorway, not the deck: the deck surface must come from the ray (`roadOsm` / `motorway` roles) too (covered: Task 2 `top` takes the max).
- The terrain mesh pokes up through the ribbon under a deck (the original hump): covered by `low − ribbon ≤ 0.05` at the crossing and along ±40 m (Task 2).
- The car hops onto the deck at speed: covered by `bridge` never true in the drive (Task 2).
- A motorway_link under a motorway deck has half-width 3.5, not 7: the drive starts on the link's own centre line (Task 2 uses the lower road's `pts`).

---

### Task 1: Crossings over the A3 from the world file

**Files:**
- Create: `tests/test_a3_overpass_headroom.py`

**Interfaces:**
- Consumes: `WORLD`, `needs_world`, `run` from `tests/test_road_underpass.py` (import them: `from test_road_underpass import WORLD, needs_world, run`).
- Produces (module-level, used by Task 2):
  - `a3_crossings(world: dict) -> list[dict]` — one dict per crossing: `{"deck": int, "road": int, "x": float, "z": float, "pts": list[[x, z]], "t": float, "hw": float}`; `pts` = the lower road's polyline, `t` = arc length of the hit along it, `hw` = lower road `w / 2`.
  - `point_at(pts, s) -> tuple[list[float], float]` — point at arc length `s` (clamped) and the heading `atan2(dz, dx)` of its segment.
  - `nearest_t(pts, x, z) -> tuple[float, float]` — `(distance, arc length)` of the nearest point on `pts`.
  - Constants `EXPECTED = 20`, `DECKS` (the 11 ids above as a set), `DECK_END_GAP = 1.0`, `HEADROOM`, `UNDERSIDE`, `ON_RIBBON`, `MAX_STEP`, `SPEED = 33.3`.

- [ ] **Step 1: Write the data test**

```python
@needs_world
def test_crossings_over_the_a3_are_known():
    xs = a3_crossings(json.loads(WORLD.read_text(encoding="utf-8")))
    print([(c["deck"], c["road"], round(c["x"], 1), round(c["z"], 1)) for c in xs])
    assert len(xs) == EXPECTED, len(xs)
    assert {c["deck"] for c in xs} == DECKS
    assert any(c["deck"] == 171250354 and abs(c["x"] + 3587.1) < 1 and abs(c["z"] - 687.2) < 1 for c in xs)
```

- [ ] **Step 2: Run it to see it fail**

Run: `python3 -m pytest tests/test_a3_overpass_headroom.py::test_crossings_over_the_a3_are_known -v`
Expected: FAIL / error, `a3_crossings` not defined.

- [ ] **Step 3: Implement `a3_crossings`, `point_at`, `nearest_t` and the constants**

Segment intersection as in `railRoadCrossings` (`world.js`, `segmentHit`); arc length of the hit along the deck → keep only `min(tDeck, deckLen - tDeck) >= DECK_END_GAP`. Roads with the same `id` appear as several pieces in `roads`: iterate pieces, not ids.

- [ ] **Step 4: Run it to see it pass**

Run: same command. Expected: PASS, the printed list has 20 rows matching the spec table.

- [ ] **Step 5: Commit**

```bash
git add tests/test_a3_overpass_headroom.py
git commit -m "test(world): find the decks over the A3 from the world file (#1046)"
```

### Task 2: Headroom, no dip, no hit (browser)

**Files:**
- Modify: `tests/test_a3_overpass_headroom.py`

**Interfaces:**
- Consumes: everything Task 1 produces; the `server` fixture (`tests/conftest.py`); hooks `__mm.ground(x, z, y)`, `__mm.roadSurf(x, z)`, `__mm.rayHits(x, z)` (roles `roadOsm`, `motorway`, `retaining`), `__mm.setDamage(n)`, `__mm.sim(x, z, th, v, secs, hold, y)`, `__mm.step(secs)` → `{x, z, y, speed, bridge}`, `__mm.damage().dmg`.
- Produces: nothing further.

One browser session for all three tests is not required; follow `run(server, script)` per test like `test_road_underpass.py`.

- [ ] **Step 1: Write the three tests**

```python
JS_AT = """(ps) => ps.map(([x, z]) => { const rb = __mm.roadSurf(x, z), ray = __mm.rayHits(x, z);
  return { low: __mm.ground(x, z, rb + 2), rb, top: Math.max(__mm.ground(x, z, 1e4), ray.roadOsm ?? -1e9, ray.motorway ?? -1e9),
           under: ray.retaining }; })"""


@needs_world
def test_a3_has_headroom_under_every_deck(server):
    xs = a3_crossings(json.loads(WORLD.read_text(encoding="utf-8")))
    r = run(server, lambda page: page.evaluate(JS_AT, [[c["x"], c["z"]] for c in xs]))
    for c, h in zip(xs, r):
        print(c["deck"], c["road"], round(h["top"] - h["low"], 2), round(h["under"] - h["low"], 2))
        assert h["top"] - h["low"] >= HEADROOM, (c["deck"], c["road"], h)
        assert h["under"] is not None and h["under"] - h["low"] >= UNDERSIDE, (c["deck"], c["road"], h)
        assert h["low"] - h["rb"] <= ON_RIBBON, (c["deck"], c["road"], h)


@needs_world
def test_a3_has_no_dip_under_any_deck(server):
    xs = a3_crossings(json.loads(WORLD.read_text(encoding="utf-8")))
    lines = [[point_at(c["pts"], c["t"] + o)[0] for o in range(-40, 41)] for c in xs]
    r = run(server, lambda page: [page.evaluate(JS_AT, ps) for ps in lines])
    for c, hs in zip(xs, r):
        lows = [h["low"] for h in hs]
        assert max(h["low"] - h["rb"] for h in hs) <= ON_RIBBON, (c["deck"], c["road"])
        assert max(abs(b - a) for a, b in zip(lows, lows[1:])) <= MAX_STEP, (c["deck"], c["road"], lows)


@needs_world
def test_car_passes_under_every_a3_deck_at_120(server):
    xs = a3_crossings(json.loads(WORLD.read_text(encoding="utf-8")))

    def script(page):
        out = []
        for c in xs:
            (sx, sz), th = point_at(c["pts"], max(0.0, c["t"] - 60))
            y0 = page.evaluate(f"() => __mm.ground({sx}, {sz}, __mm.roadSurf({sx}, {sz}) + 2)")
            page.evaluate(f"() => {{ __mm.setDamage(0); __mm.sim({sx}, {sz}, {th}, {SPEED}, 0.05, ['KeyW'], {y0}); }}")
            steps = [page.evaluate("() => __mm.step(0.1)") for _ in range(40)]
            out.append({"steps": steps, "dmg": page.evaluate("() => __mm.damage().dmg")})
        return out
    r = run(server, script)
    for c, d in zip(xs, r):
        st = d["steps"]
        print(c["deck"], c["road"], "speed", [round(s["speed"], 1) for s in st[::8]], "dmg", d["dmg"])
        assert min(math.hypot(s["x"] - c["x"], s["z"] - c["z"]) for s in st) <= 5, (c["deck"], c["road"])
        assert not any(s["bridge"] for s in st), (c["deck"], c["road"])
        assert d["dmg"] == 0, (c["deck"], c["road"], d["dmg"])
        assert all(b["speed"] >= a["speed"] - 1.0 for a, b in zip(st, st[1:])), (c["deck"], c["road"])
```

- [ ] **Step 2: Commit and push the branch before running the browser**

```bash
git add tests/test_a3_overpass_headroom.py
git commit -m "test(world): the A3 passes under every overpass with headroom (#1046)"
git push -u origin HEAD
```

- [ ] **Step 3: Run the new file (foreground)**

Run: `systemd-run --user --scope -q -p MemoryMax=3G -p MemorySwapMax=0 python3 -m pytest tests/test_a3_overpass_headroom.py -v -s` (timeout ≥ 15 min)
Expected: 4 passed. These are regression tests: they pass on main by design (the spec measured surface 4.88-7.67, underside 3.98-6.63, `low − ribbon` ≤ 0.024, max step 0.375, dmg 0, speed rising). A red result means main moved or a measurement is off: report the printed numbers, do not change thresholds.

- [ ] **Step 4: Run the neighbouring suites**

Run: `systemd-run --user --scope -q -p MemoryMax=3G -p MemorySwapMax=0 python3 -m pytest tests/test_road_underpass.py -v` and `node --test tests/*.test.mjs`
Expected: all pass (nothing in the game changed).

- [ ] **Step 5: Open the PR**

Title `test(world): pin A3 headroom under overpasses and footbridges (#1046)`, body says the bug was fixed by #1151 / #1152 and this PR only locks it in; `Closes #1046`. No CHANGELOG entry: nothing changes in the game.
