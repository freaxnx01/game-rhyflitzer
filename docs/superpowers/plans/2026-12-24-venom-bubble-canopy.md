# Venom Bubble Canopy Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** From the seat, the Venom's cabin reads as the glass bubble canopy seen from outside, not as an attack helicopter's (#2594).

**Architecture:** `jetcockpit.js` (pure) replaces the bow, posts, rails, arch and flat panes with one table of raked arches, `canopy.rings`. `venomcockpit.js` lofts the glass through them; ring 0 is also the windscreen frame. `hudtape.js` gets the new edges and a higher heading tape.

**Tech Stack:** Vanilla ES modules, three.js 0.187, `node --test`, Playwright (pytest). No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-24-venom-bubble-canopy-design.md`

## Global Constraints

- `jetcockpit.js` and `hudtape.js` stay pure: no three.js, no DOM.
- The cockpit view keeps exactly **7 draw calls**: cabin, glass, reticle, four needles.
- `probe` keeps exactly the keys `panelTop`, `topRail`, `sight`, `noseEnd` (`tests/jet.test.mjs` asserts them).
- Do not change `planemesh.js`, `cubshape.js`, `jet.js`, `venommesh.js` or `game.js`. The Super Cub is untouched.
- Panel, dials, reflector glass, reticle, nose deck, wing tops, consoles, seat, headrest and floor keep their numbers.
- Existing assertions change only where this plan says so.
- Do not run browser tests or start Chromium in the pipeline (`AGENT-NOTES.md`, "No SwiftShader"). The PR's `Tests` workflow runs them; say so in the PR body.
- Find code by the quoted names, not by line number.

## Review Focus

- Looking up or sideways: glass nearer than the 0.2 m near plane's reach would show a cut hole. Expected: closed glass (Task 1, `everyGlassPoint` test).
- The headrest poking through the glass behind the pilot (Task 1, `headrest` test).
- The gunsight floating over the lowered glareshield (Task 1, `sightHousing` test).
- The frame's posts running through the heading tape's numbers at 16:9 (Task 2, node test).
- The wind cell touching the raised heading tape on a narrow phone screen (Task 2, browser test).

---

### Task 1: The bubble canopy, its slim windscreen frame and the lower hood

**Files:** `jetcockpit.js`, `venomcockpit.js`, `tests/jetcockpit.test.mjs`, `tests/test_venom_cockpit.py`

- Modify: `jetcockpit.js`, `venomcockpit.js`
- Test: `tests/jetcockpit.test.mjs`, `tests/test_venom_cockpit.py`

**Interfaces:**
- Consumes: `box, bar, slab, deck, disc, merged, painted, gaugeFace, needle` from `planemesh.js`, unchanged.
- Produces: `cockpitAt(eye).canopy.rings`, an array of 13 rings, each an array of 25 `[x, y, z]` points from the port foot (z < 0) over the crown (index 12) to the starboard foot. `rings[0]` is the windscreen frame. `cockpitAt(eye).hood.y1` is the hood's top edge.
- Removed from `cockpitAt`: `bow`, `posts`, `rails`, `arch`, `sills`, `screen`, `quarters`.

- [ ] **Step 1: Write the failing node tests** in `tests/jetcockpit.test.mjs`

In `JET_COCKPIT_panelBowSightAndNose_landWhereTheSpecWantsThem`, rename `Bow` to `Frame` and change the `topRail` range to `> 0.8 && < 0.95`. Correct the comment above `JET_COCKPIT_noOpaqueBox_standsInTheEyesSightLine`, which still speaks of the bow.

In `JET_COCKPIT_everyNumber_isFiniteAndTheRangesRunLowToHigh`, replace the loop over the bars and the `barR` assertion with:

```js
  for (const p of JET_COCKPIT.canopy.rings.flat()) for (const v of p) assert.ok(Number.isFinite(v), `${v} is a number`);
  assert.equal(JET_COCKPIT.barR, 0.0125, 'half of the old frame\'s 0.025');
```

Replace the whole test `cockpitAt_theJetsEye_putsTheCabinInsideTheExteriorCanopy` and the comment above it with:

```js
// #2594: the canopy is as wide as the exterior's (venom.js), but higher: the exterior's top is 0.2 m over the eye, right on
// the camera's near plane, and the glass would be cut open there
test('cockpitAt_theJetsEye_keepsTheCabinInsideTheJet', () => {
  const c = cockpitAt(JET_EYE);
  for (const [, , z] of c.canopy.rings.flat()) assert.ok(Math.abs(z) < VENOM.canopy.w / 2, `the glass at z ${z} is inside the canopy's half width`);
  assert.ok(c.noseDeck.x1 <= VENOM.pod.x1 + 1e-9, 'the nose deck stops at the pod\'s nose');
  for (const [k, [x, y]] of Object.entries(c.probe)) {
    assert.ok(Number.isFinite(x) && Number.isFinite(y), `probe ${k} is a pair of numbers`);
    assert.ok(x > JET_EYE.x, `probe ${k} is ahead of the eye`);
  }
  assert.ok(c.gauges.every(g => Math.hypot(g.x - JET_EYE.x, g.y - JET_EYE.y) > 0.2), 'every dial is outside the camera\'s near plane');
});

test('JET_COCKPIT_everyGlassPoint_isClearOfTheNearPlaneAllRound', () => {
  // the near plane is flat, so in the picture's corner it reaches 0.33 m out at 16:9
  for (const p of JET_COCKPIT.canopy.rings.flat()) assert.ok(Math.hypot(...p) > 0.35, `glass at ${p} is too close to the eye`);
});

test('JET_COCKPIT_canopy_reachesFromTheHoodToBehindTheHeadrest', () => {
  const { canopy: { rings }, hood, headrest, probe } = JET_COCKPIT;
  assert.equal(rings.length, 13);
  assert.ok(rings.every(r => r.length === 25));
  const [foot, crown] = [rings[0][0], rings[0][12]];
  close(foot[0], hood.x1, 1e-9, 'the windscreen stands on the hood\'s front edge');
  close(foot[1], hood.y1, 1e-9, 'and on its top');
  close(crown[0], probe.topRail[0], 1e-9, 'topRail probes the frame\'s crown, x');
  close(crown[1], probe.topRail[1], 1e-9, 'and y');
  assert.ok(rings.at(-1).every(([x]) => x < headrest.x0 - 0.3), 'the glass closes well behind the seat');
});

test('JET_COCKPIT_headrest_staysUnderTheGlass', () => {
  const { canopy: { rings }, headrest } = JET_COCKPIT;
  const over = rings.flat().filter(([x, , z]) => x > headrest.x0 - 0.05 && x < headrest.x1 + 0.05 && Math.abs(z) <= headrest.w / 2);
  assert.ok(over.length > 0, 'there is glass over the headrest');
  for (const [, y] of over) assert.ok(y > headrest.y1 + 0.02, `glass at ${y} over the headrest's ${headrest.y1}`);
});

test('JET_COCKPIT_hoodAndSightHousing_sitLowerAndStillTouch', () => {
  const { panel, glare, hood, sight, walls } = JET_COCKPIT;
  assert.equal(hood.y1, -0.25);
  assert.equal(glare.y0, panel.y1, 'the glareshield lies on the panel');
  assert.equal(hood.y0, glare.y1, 'the hood stands on the glareshield');
  assert.ok(sight.housing.y0 < glare.y1, 'the gunsight does not float');
  assert.ok(walls.every(w => w.y1 === hood.y1), 'the walls end at the sill, under the glass');
});

test('JET_COCKPIT_theHelicopterFrame_isGone', () => {
  for (const k of ['bow', 'posts', 'rails', 'arch', 'sills', 'screen', 'quarters']) assert.equal(JET_COCKPIT[k], undefined, k);
});
```

- [ ] **Step 2: Run them and see them fail**

Run: `node --test tests/jetcockpit.test.mjs`
Expected: FAIL, among others `Cannot read properties of undefined (reading 'rings')`.

- [ ] **Step 3: Build the rings in `jetcockpit.js`**

Add above `cockpitAt`. The curve is decided here; these numbers were checked against the near plane and the HUD:

```js
// #2594: the bubble canopy, one glass surface lofted through raked arches. An arch stands with both feet on the sill, leans
// back to its crown and is flat-sided with a slight bulge; the first one is the windscreen frame on the hood's front edge,
// the last closes to a point behind the seat.
const SILL = -0.25, TOP = 0.38;                            // the sill and the highest crown, from the eye line
const FOOT_X = 1.13, CROWN_X = 0.5, TAIL_X = -0.95;        // the windscreen frame's foot and crown, and the tail
const NOSE_LEN = 0.86, HALF_W = 0.34, BULGE = 0.075;       // the crown line's half length ahead of the eye; the half width at the sill
const RINGS = 12, SEGS = 24;
const crownY = (x) => SILL + (TOP - SILL) * Math.sqrt(1 - (x / (x > 0 ? NOSE_LEN : TAIL_X)) ** 2);
const halfW = (x) => (x > 0 ? HALF_W : HALF_W * Math.sqrt(1 - (x / TAIL_X) ** 4));
// arch s of the canopy (0 the windscreen frame, 1 the tail) as SEGS + 1 [dx, dy, z] points, port foot to starboard foot
function canopyRing(s) {
  const foot = FOOT_X + (TAIL_X - FOOT_X) * s, crown = CROWN_X + (TAIL_X - CROWN_X) * s;
  const h = crownY(crown) - SILL, w = halfW(crown);
  return Array.from({ length: SEGS + 1 }, (_, i) => {
    const a = Math.PI * i / SEGS, c = Math.cos(a);
    const up = Math.max(0, Math.sin(a)) ** (2 / 3), out = -Math.sign(c) * Math.abs(c) ** (2 / 3);   // a superellipse, exponent 3
    return [foot + (crown - foot) * up, SILL + h * up, (w + BULGE * up) * out];
  });
}
```

`crownY(TAIL_X)` can fall a rounding error below 0 under the root: guard both roots with `Math.max(0, …)`.

In `cockpitAt`:

- Remove the `foot`, `bowEnd`, `railEnd`, `sillEnd` helpers and the seven keys listed under Interfaces.
- Add `canopy: { rings: Array.from({ length: RINGS + 1 }, (_, k) => canopyRing(k / RINGS).map(p => at(...p))) }`.
- `glare: box(0.70, 1.12, -0.28, -0.265, 0.66)`, `hood: box(1.06, 1.13, -0.265, -0.25, 0.66)`.
- `sight.housing: box(0.71, 0.89, -0.27, -0.15, 0.16)`.
- `walls`: `side(-0.95, 1.12, -0.44, -0.25, s * 0.30, s * 0.34)`.
- `barR: 0.0125`.
- `probe.topRail: flat(CROWN_X, crownY(CROWN_X))`.
- Use `SILL` for the hood's and walls' top so the two cannot drift apart from the glass.
- Bring the comments on `cockpitAt`, `sight` and `probe` up to date: no bow, no rails.

- [ ] **Step 4: Run the node tests**

Run: `node --test tests/jetcockpit.test.mjs tests/jet.test.mjs`
Expected: PASS.

- [ ] **Step 5: Draw it in `venomcockpit.js`**

- `cabin(c, colours)`: destructure `canopy` instead of the removed keys. The frame bars, in `colours.body` with `barR`, are: one `bar` between each two neighbouring points of `canopy.rings[0]`, and on each side one `bar` between the feet of each two neighbouring rings (`ring[0]` and `ring.at(-1)`). Nothing else above the sill.
- `tinted(geo, hex, alpha)`: like `painted`, but writes a 4-component `color` attribute whose fourth value is `alpha`. three.js reads the alpha from it on a transparent material with `vertexColors`. Every part of the glass mesh must go through it, since `mergeGeometries` needs equal item sizes.
- `windscreen(ring)`: a flat fan over `rings[0]` from its first point; the ring lies in one plane.
- `bubble(rings)`: an **indexed** `BufferGeometry` with the rings' points as shared vertices and two triangles per cell, then `computeVertexNormals()`. It must be indexed when the normals are computed, or the bubble shows facets; `merged()` un-indexes it afterwards and keeps the normals.
- `panes(c)`: merge the windscreen and the bubble (`PAINT.glass`, alpha `0.08`) with the reflector (`PAINT.reflector`, alpha `0.22`).
- Glass material: `opacity: 1` (the alpha is in the colours now); keep `transparent`, `depthWrite: false`, `DoubleSide`, `roughness: 0.15`.
- `pane()` stays for the reflector, without its own colour step if `tinted` does it.
- Update the file's header comment: bubble canopy, slim windscreen frame, two opacities in one mesh, still seven draw calls. Point to the new spec.

- [ ] **Step 6: Update the browser test** in `tests/test_venom_cockpit.py`

- Rename `test_the_venom_cockpit_draws_a_panel_a_gunsight_and_a_canopy_bow` to `test_the_venom_cockpit_draws_a_panel_a_gunsight_and_a_bubble_canopy`, and correct "canopy's bow" in the module docstring.
- `topRail` assertion: `assert 0.8 < ndc["topRail"] < 0.95, ndc   # #2594: the slim windscreen frame's top, high in the picture`
- The other assertions stay, `drawCalls == 7` included.

- [ ] **Step 7: Run all node tests, check the syntax of the mesh file, commit**

Run: `node --test tests/*.test.mjs && node --check venomcockpit.js && python3 -m py_compile tests/test_venom_cockpit.py`
Expected: PASS, no output from the two checks.

```bash
git add jetcockpit.js venomcockpit.js tests/jetcockpit.test.mjs tests/test_venom_cockpit.py
git commit -m "fix(venom): bubble canopy with a slim windscreen frame in the cockpit"
```

### Task 2: The HUD band on the new edges, and the changelog

**Files:** `hudtape.js`, `tests/hudtape.test.mjs`, `tests/test_venom_hud.py`, `CHANGELOG.md`

- Modify: `hudtape.js`, `CHANGELOG.md`
- Test: `tests/hudtape.test.mjs`, `tests/test_venom_hud.py`

**Interfaces:**
- Consumes: `JET_COCKPIT.canopy.rings`, `JET_COCKPIT.hood`, `JET_COCKPIT.probe`, `ndcY(dx, dy)` and `CAM_FOV` from `jetcockpit.js` (Task 1).
- Produces: `hudLayout(w, h)` with the same seven keys; only `heading` changes.

- [ ] **Step 1: Write the failing node tests** in `tests/hudtape.test.mjs`

In the existing `hudLayout` test, change the band to `0.24` (title, assertion and message; the lower limit stays 64 %). Add, importing `JET_COCKPIT, CAM_FOV, ndcY` from `../jetcockpit.js`:

```js
test('hudLayout: between the windscreen frame and the hood, the heading tape clear of the frame at 16:9', () => {
  const L = hudLayout(1600, 900), y = (px) => 1 - 2 * px / 900;
  const { probe, hood, canopy } = JET_COCKPIT;
  for (const [k, r] of Object.entries(L)) {
    assert.ok(y(r.y) < ndcY(...probe.topRail), `${k} is under the frame's top`);
    assert.ok(y(r.y + r.h) > ndcY(hood.x0, hood.y1), `${k} is over the hood`);
  }
  close(L.heading.y, 0.24 * 900, 1e-9, 'the heading tape uses the sky the bow has left');
  const edge = 2 * (L.heading.x + L.heading.w) / 1600 - 1, tan = Math.tan(CAM_FOV / 2 * Math.PI / 180);
  const beside = canopy.rings[0].filter(([dx, dy, z]) => z > 0 && ndcY(dx, dy) < y(L.heading.y) + 0.1 && ndcY(dx, dy) > y(L.heading.y + L.heading.h) - 0.1);
  assert.ok(beside.length >= 2, 'the frame has points beside the tape');
  for (const [dx, , z] of beside) assert.ok(z / dx / tan / (16 / 9) > edge + 0.03, 'the post passes outside the tape');
});
```

- [ ] **Step 2: Run them and see them fail**

Run: `node --test tests/hudtape.test.mjs`
Expected: FAIL at `the heading tape uses the sky the bow has left` (243 vs 216).

- [ ] **Step 3: Update `hudtape.js`**

- `heading: rect(0.30, 0.70, 0.24, 0.335)`. No other rectangle changes.
- Header comment: the windscreen frame's top is at NDC 0.87 = 6 % of the height, the hood's edge at NDC -0.39 = 70 % (`jetcockpit.js`, #2594); the band is y 24 %..64 %, its top held down by the wind cell (`#fl-nav`). Correct the "27 %..64 %" in the comment on `hudLayout` too.

- [ ] **Step 4: Run the node tests**

Run: `node --test tests/hudtape.test.mjs`
Expected: PASS.

- [ ] **Step 5: Extend the browser test** `test_the_venoms_cockpit_view_draws_the_green_hud_and_no_value_twice` in `tests/test_venom_hud.py`

Before the `Control+h` press, measure the wind cell against the heading tape on a desktop and a narrow phone screen. The cell is shown and measured in one call, because the test page has no wind data and the next frame may hide it again:

```python
        wind = []
        for size in ({"width": 390, "height": 844}, {"width": 1280, "height": 720}):
            page.set_viewport_size(size)
            page.evaluate(FRAMES)
            wind.append(page.evaluate("""() => { const e = document.getElementById('fl-wind'); e.hidden = false; e.textContent = '270° 12 km/h';
              const r = e.getBoundingClientRect(); return { h: r.height, bottom: r.bottom, tape: window.__mm.jetHud().layout.heading.y }; }"""))
```

With the other assertions:

```python
    for w in wind:   # #2594: the heading tape moved up, still clear of the wind cell
        assert w["h"] > 0 and w["bottom"] < w["tape"], wind
```

In the same test's docstring and assertion message, "canopy bow" becomes "windscreen frame".

- [ ] **Step 6: Add the changelog entry**

Newest first under `## [Unreleased]`, in its `### Changed` section (create the section if it is missing). Timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `<timestamp>` Im Cockpit der **Venom** sitzt Du jetzt unter einer **Glaskuppel** wie von aussen gesehen: kein Bügel mehr über dem Kopf, nur ein schmaler Rahmen um die Frontscheibe, und mehr Himmel ringsum.
  - en: In the **Venom's** cockpit you now sit under a **bubble canopy**, as seen from outside: no more bar over your head, just a slim frame round the windscreen, and more sky all round.
```

- [ ] **Step 7: Run everything that needs no browser, commit**

Run: `node --test tests/*.test.mjs && python3 -m py_compile tests/test_venom_hud.py`
Expected: PASS.

```bash
git add hudtape.js tests/hudtape.test.mjs tests/test_venom_hud.py CHANGELOG.md
git commit -m "fix(hud): the Venom's heading tape uses the freed sky"
```

In the PR body, state that the browser tests ran only in the PR's `Tests` workflow, and list this open look check for the maintainer: Venom cockpit in level flight, looking up, and looking to the side. Check that the glass shows no facets, holes or strong glare.
