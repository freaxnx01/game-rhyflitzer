# Cable car ride leftovers (#1478) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close the five ride leftovers from #581: phone controls during the ride, J mid-ride, mast 1 in the forest, a test through the real frame body, and the eye height at boarding.

**Architecture:** Three small `game.js` edits (`boardCable`, the J clause of the keydown handler, `stepTouch`), one CSS rule in `index.html`, one moved support plus forest-edge data in the pure `cablecar.js`, and tests in `tests/cablecar.test.mjs` (node) and `tests/test_cablecar.py` (Playwright).

**Tech Stack:** Vanilla JS ES modules, three.js, `node --test`, pytest + Playwright (Chromium, swiftshader).

**Spec:** `docs/superpowers/specs/2026-12-08-cablecar-ride-leftovers-design.md`

## Global Constraints

- Buildless: no new packages, no `package.json` changes, no bundler.
- Game code lives in `game.js`, not `index.html` (`AGENT-NOTES.md`); `index.html` gets only the CSS rule.
- Ride speed (`CABLECAR.speed` 6), mast height (`y: 54.0`), stations and cabins stay unchanged.
- Mast 1 moves to `x: 1046, z: -352`; `clear.forest: 12`; `forest: [[967.6, -403.1], [1015.5, -398.4], [1107.8, -321.3]]`.
- J is ignored only while `CABLE.ride.phase === 'riding'`; after `arrived` it opens the jump dialog as before.
- Touch ride set: `#touch[data-ctx=cable]` hides `#tStick,#tG,#tB,#tH,#tE,#tMenu,#tMenuList`; `#pausebtn` and canvas drag-look stay.
- Playwright runs in the **foreground**; commit and push before starting long verification (stack overlay).
- Comments follow the file's style: `// #1478: …`, explaining why.
- CHANGELOG: one hand-written player-facing entry under `[Unreleased]`, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`, 1–3 bold keywords, keys in `<kbd>`.

## Review Focus

1. **Touch controls come back after the ride** (End tour mid-ride, then cruise): `data-ctx` returns to `car` and `#tG` shows — pinned in Task 3's test.
2. **J after arrival still works** (the walker is not trapped in the arrived cabin) — pinned in Task 2's test.
3. **Language switch while riding** must not bring the on-foot buttons back (the `touchSig` includes `GG_LANG`; the ride flag must be in it too) — pinned in Task 3's test by calling `ggSetLang('de')` mid-ride.
4. **The moved rope still clears the Rhine by 40 m** — the existing node test `the rope hangs high over the water` covers it; Task 1 must run the whole file.
5. **A double tap on the canvas (beam) still ends the ride mid-air on a phone** — out of scope for #1478; note it in the PR body as a discovery, do not fix.

---

### Task 1: Move mast 1 out of the riparian forest

**Files:**
- Modify: `cablecar.js:12-30` (comment block, `SUPPORTS[2]`), `cablecar.js:45-55` (`CABLECAR.forest`, `clear.forest`)
- Test: `tests/cablecar.test.mjs`

**Interfaces:**
- Produces: `CABLECAR.forest: [x, z][]` (the riparian forest's landward edge), `CABLECAR.clear.forest: number` (12).

- [ ] **Step 1: Write the failing test** (append to `tests/cablecar.test.mjs`)

```js
test('every mast keeps CABLECAR.clear.forest from the riparian forest and stands on its landward side', () => {
  const edge = CABLECAR.forest;
  const segDist = (x, z, [x0, z0], [x1, z1]) => {
    const dx = x1 - x0, dz = z1 - z0, k = Math.max(0, Math.min(1, ((x - x0) * dx + (z - z0) * dz) / (dx * dx + dz * dz)));
    return Math.hypot(x - (x0 + dx * k), z - (z0 + dz * k));
  };
  const edgeZ = (x) => bankZ(edge, x);   // the edge runs west to east, like the banks
  for (const t of CABLECAR.towers.filter(t => edgeZ(t.x) !== null && t.z > -500)) {   // the Swiss-bank mast(s)
    let d = Infinity;
    for (let i = 0; i < edge.length - 1; i++) d = Math.min(d, segDist(t.x, t.z, edge[i], edge[i + 1]));
    assert.ok(d >= CABLECAR.clear.forest, `mast ${JSON.stringify(t)} is ${d.toFixed(1)} m from the forest`);
    assert.ok(t.z > edgeZ(t.x), `mast ${JSON.stringify(t)} stands inside the forest (north of its edge)`);
  }
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `node --test tests/cablecar.test.mjs`
Expected: FAIL — `CABLECAR.forest` is undefined (TypeError in `bankZ`).

- [ ] **Step 3: Measure the ground at the new spot**

Run in the foreground (terrain file loaded), e.g. with a throwaway script in `$TMPDIR` reusing `boot(p, server, terrain=True)` from `tests/test_cablecar.py`, or `python3 -m http.server` plus Playwright:
`page.evaluate("() => window.__mm.terrainAt(1046, -352)")` → round to 0.1. Expected roughly 12–20 m (between the bank at 9.3 and the works at 19.8).

- [ ] **Step 4: Implement in `cablecar.js`**

- `SUPPORTS[2]` → `{ x: 1046, z: -352, g: <measured>, y: 54.0 }`, comment `// mast 1, Swiss bank -- #1478: on the meadow south of the riparian forest, not inside it`.
- Add to `CABLECAR`: `forest: [[967.6, -403.1], [1015.5, -398.4], [1107.8, -321.3]],` with a comment: the landward (south) edge of the riparian forest on the Swiss bank, forest ring 138 of `data/world_hochrhein.json`, which reaches from this edge to the river at x = 1046 (z -374..-416).
- `clear: { water: 40, rail: 15, forest: 12 }` (comment: a mast's foot keeps this far from the forest edge, crowns included).
- Update the header comment's `g` sentence ("9.3 / 9.6 at the masts") to the measured value.

- [ ] **Step 5: Run the whole node file**

Run: `node --test tests/cablecar.test.mjs`
Expected: all PASS, including `the rope hangs high over the water` (lowest point ≈ 42.9 m).

- [ ] **Step 6: Commit**

```bash
git add cablecar.js tests/cablecar.test.mjs
git commit -m "fix(cablecar): move mast 1 out of the riparian forest (#1478)"
```

---

### Task 2: Eye reset at boarding, and J ignored mid-ride

**Files:**
- Modify: `game.js:1936` (`boardCable`), `game.js:4571` (keydown, the `KeyJ` clause), `game.js:5767` (`__mm.foot`)
- Test: `tests/test_cablecar.py`

**Interfaces:**
- Consumes: `board(page, c)`, `boot`, `start_tour`, `CABLECAR`, `FRAME`, `T` already in `tests/test_cablecar.py`.
- Produces: `window.__mm.foot().eye` → `null | { y: number, off: number }` (a copy of `FOOT.eye`).

- [ ] **Step 1: Write the failing tests** (append to `tests/test_cablecar.py`)

```python
def test_boarding_resets_the_eye(server):
    with sync_playwright() as p:
        b, page, errors = boot(p, server, "?mode=future")
        c = page.evaluate(CABLECAR)
        start_tour(page)
        tour = page.evaluate(TOUR)
        for k, st in enumerate(tour["stations"]):
            arrive(page, st, k + 1)
        page.keyboard.press("KeyZ")
        page.wait_for_function("() => window.__mm.foot().on", timeout=T)
        walk_to(page, c["valley"]["x"], c["valley"]["z"] + 3)
        page.wait_for_function("() => window.__mm.foot().eye !== null", timeout=T)   # the on-foot camera has eased an eye
        page.evaluate("() => window.__mm.stepped(true)")                              # no frame between E and the read
        page.keyboard.press("e")
        after = page.evaluate("() => ({ eye: window.__mm.foot().eye, phase: window.__mm.cablecar().phase })")
        page.evaluate("() => window.__mm.stepped(false)")
        b.close()
    assert after["phase"] == "riding", after
    assert after["eye"] is None, after
    assert errors == []


def test_j_does_nothing_while_riding_and_works_after_arrival(server):
    with sync_playwright() as p:
        b, page, errors = boot(p, server, "?mode=future")
        c = page.evaluate(CABLECAR)
        start_tour(page)
        board(page, c)
        page.evaluate("() => window.__mm.cableRideSim(20)")
        page.keyboard.press("j")
        page.evaluate(FRAME)
        riding = page.evaluate("() => ({ jump: !document.querySelector('#jump').hidden, cable: window.__mm.cablecar(), foot: window.__mm.foot().on })")
        page.evaluate("() => window.__mm.cableRideSim(120)")
        arrived = page.evaluate("() => window.__mm.cablecar().phase")
        page.keyboard.press("j")
        jump_after = page.evaluate("() => !document.querySelector('#jump').hidden")
        b.close()
    assert riding["jump"] is False, riding                          # no jump dialog mid-air
    assert riding["cable"]["phase"] == "riding" and riding["foot"] is True, riding
    assert arrived == "arrived", arrived
    assert jump_after is True                                        # at the far station J is a way out again
    assert errors == []
```

(If the tour ends with a result overlay at arrival so `$('overlay').hidden` is false and J is blocked by the existing guard, the second half asserts what the game does then: read `#overlay`/`#result` state first and assert J opens the dialog only when the overlay is hidden; do not weaken the mid-ride half.)

- [ ] **Step 2: Run them to verify they fail**

Run: `pytest tests/test_cablecar.py -k "resets_the_eye or j_does_nothing" -v`
Expected: FAIL — `eye` key missing / non-null; `riding["jump"]` True.

- [ ] **Step 3: Implement in `game.js`**

- `boardCable()`: add `FOOT.eye = null;` next to `FOOT.mv = FOOT.view = null` (comment `// #1478: boarding is a teleport, the eased eye starts over (#895)`).
- `__mm.foot`: add `eye: FOOT.eye && { ...FOOT.eye }`.
- Keydown J clause: `if (e.code === 'KeyJ' && $('overlay').hidden && CABLE.ride.phase !== 'riding') { … }` with a trailing comment `/* #1478: a jump mid-air would end the ride; after arrival J is the way out */`.

- [ ] **Step 4: Run them to verify they pass, plus the existing cable tests**

Run: `pytest tests/test_cablecar.py -v` (foreground, generous timeout)
Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add game.js tests/test_cablecar.py
git commit -m "fix(cablecar): reset the eye at boarding, ignore J mid-ride (#1478)"
```

---

### Task 3: Phone ride set — hide the on-foot touch controls aboard

**Files:**
- Modify: `game.js:4600-4607` (`stepTouch`), `index.html:389` (add one rule after it)
- Test: `tests/test_cablecar.py`

**Interfaces:**
- Consumes: `cableAboard()` (`game.js:1933`), `board(page, c)`.
- Produces: `#touch` `data-ctx="cable"` while aboard; `__mm.touch().ctx` reports it.

- [ ] **Step 1: Write the failing test**

```python
SHOWN = "(ids) => Object.fromEntries(ids.map(i => [i, (document.getElementById(i)?.getClientRects().length ?? 0) > 0]))"
TOUCH_IDS = ["tStick", "tG", "tE", "tMenu", "pausebtn"]


def test_phone_shows_only_the_ride_set_aboard(server):
    with sync_playwright() as p:
        b = p.chromium.launch(args=ARGS)
        page = b.new_context(viewport={"width": 1280, "height": 720}, has_touch=True, locale="en-US").new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(f"{server}/index.html?mode=future")
        page.wait_for_function(READY, timeout=T)
        c = page.evaluate(CABLECAR)
        start_tour(page)
        board(page, c)
        page.evaluate(FRAME)
        ride = page.evaluate(SHOWN, TOUCH_IDS)
        ctx = page.evaluate("() => window.__mm.touch().ctx")
        page.evaluate("() => window.ggSetLang('de')")
        page.evaluate(FRAME)
        ride_de = page.evaluate(SHOWN, TOUCH_IDS)
        page.keyboard.press("Escape")
        page.wait_for_function("() => window.__mm.pause().on", timeout=T)
        page.click("#pausetour")
        page.wait_for_function("() => !document.querySelector('#overlay').hidden", timeout=T)
        page.click("#cruisebtn")
        page.wait_for_function("() => document.querySelector('#overlay').hidden", timeout=T)
        page.evaluate(FRAME)
        car = page.evaluate(SHOWN, TOUCH_IDS)
        car_ctx = page.evaluate("() => window.__mm.touch().ctx")
        b.close()
    assert ctx == "cable", ctx
    for r in (ride, ride_de):
        assert not r["tStick"] and not r["tG"] and not r["tE"] and not r["tMenu"], r
        assert r["pausebtn"], r                                      # pause stays, look is the finger drag
    assert car_ctx == "car" and car["tStick"] and car["tG"] and car["tMenu"], car   # the controls come back
    assert errors == []
```

(If `#pausebtn` is not shown on a 1280 px touch layout in the existing car state either, drop that one assertion rather than changing layout — check `car["pausebtn"]` first.)

- [ ] **Step 2: Run it to verify it fails**

Run: `pytest tests/test_cablecar.py -k phone_shows_only -v`
Expected: FAIL — `ctx == "foot"`, `tStick` shown.

- [ ] **Step 3: Implement**

- `stepTouch(ctx, act)`: `const ride = cableAboard();` add `${ride}` to `sig`; `$('touch').dataset.ctx = ride ? 'cable' : ctx;` (comment `// #1478: aboard the cabin, the ride set -- look by dragging, pause on #pausebtn`).
- `index.html` after line 389:
  `#touch[data-ctx=cable] :is(#tStick,#tG,#tB,#tH,#tE,#tMenu,#tMenuList){display:none}   /* #1478: the cabin carries the walker -- look by dragging, pause on #pausebtn */`

- [ ] **Step 4: Run the touch and cable suites**

Run: `pytest tests/test_cablecar.py tests/test_touch_controls.py -v` and `node --test tests/controls.test.mjs`
Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add game.js index.html tests/test_cablecar.py
git commit -m "fix(cablecar): phone shows only look and pause while riding (#1478)"
```

---

### Task 4: Ride through the real frame body, and the changelog

**Files:**
- Test: `tests/test_cablecar.py`
- Modify: `CHANGELOG.md` (`[Unreleased]`)

**Interfaces:**
- Consumes: `window.__mm.stepped(on)`, `window.__mm.tick(dt)` (`game.js:9148-9164`, runs `frame(dt)` unclamped), `board(page, c)`.

- [ ] **Step 1: Write the test**

```python
def test_the_frame_loop_carries_the_cabin_to_the_top_station(server):
    """No cableRideSim: the real frame() body (via the stepped tick) moves the cabin from boarding to arrival."""
    with sync_playwright() as p:
        b, page, errors = boot(p, server, "?mode=future")
        c = page.evaluate(CABLECAR)
        start_tour(page)
        board(page, c)
        page.evaluate("() => window.__mm.stepped(true)")
        run = page.evaluate("""() => { const seen = [];
            for (let i = 0; i < 400 && window.__mm.cablecar().phase !== 'arrived'; i++) {
              window.__mm.tick(0.5); if (i % 40 === 0) seen.push({ t: window.__mm.cablecar().t, y: window.__mm.foot().y }); }
            return { seen, cable: window.__mm.cablecar(), foot: window.__mm.foot(),
                     ride: document.body.classList.contains('cableride') }; }""")
        page.evaluate("() => window.__mm.stepped(false)")
        b.close()
    ts = [s["t"] for s in run["seen"]]
    assert ts == sorted(ts) and ts[-1] > ts[0], ts                  # the cabin only ever moves up the line
    assert max(s["y"] for s in run["seen"]) > 40, run["seen"]        # high over the Rhine on the way
    assert run["cable"]["phase"] == "arrived", run["cable"]
    assert run["foot"]["on"] is True and abs(run["foot"]["z"] - c["top"]["z"]) < 3, run["foot"]
    assert errors == []
```

- [ ] **Step 2: Run it** (it tests existing behaviour, so it should pass on first run; if it fails, that is a real bug in the frame path — debug it, do not change the test to `cableRideSim`)

Run: `pytest tests/test_cablecar.py -k frame_loop -v` (foreground, timeout ≥ 600 s)
Expected: PASS.

- [ ] **Step 3: CHANGELOG entry** under `## [Unreleased]`, newest first, e.g.:

```markdown
- `<TZ=Europe/Zurich date '+%F %H:%M'>` In the **Seilbahn** cabin a phone shows only **look around** and pause, <kbd>J</kbd> no longer drops you mid-air, and the first **mast** now stands on the meadow instead of in the riverside forest.
```

- [ ] **Step 4: Full suites**

Run: `node --test tests/` and `pytest tests/test_cablecar.py tests/test_touch_controls.py tests/test_future_mode.py -v`
Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add tests/test_cablecar.py CHANGELOG.md
git commit -m "test(cablecar): ride through the real frame body to the top station (#1478)"
```
