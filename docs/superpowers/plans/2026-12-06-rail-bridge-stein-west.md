# Rail bridge west of Stein-Säckingen station (#1420): implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development or superpowers:executing-plans.

**Goal:** The tracks run flat onto the twin rail decks over the Hauptstrasse (x -195..-230, z 1086..1094); no ridge
on the approach rails, no cliff in the ground east of the decks.

**Architecture:** two pure helpers in `world.js` (`railTieIn`, `keepEmbank`); `game.js` uses `keepEmbank` in
`buildCuts`' `fillCell` so the road fit cannot lower the TLM rail embankment, and `railTieIn` in the approach rail
ribbon's height function so the 5 m strip cannot tilt or be lifted at a deck end.

**Tech Stack:** Vanilla JS ES modules, three.js, `node --test`, Playwright (pytest).

**Spec:** `docs/superpowers/specs/2026-12-06-rail-bridge-stein-west-design.md` (measurements, A1-A4).

## Global Constraints

- TDD per task: failing test first, watch it fail, minimal code, green.
- `game.js` is one module: `grep -n "<name>" game.js` before adding a top-level name (an import that collides with a
  top-level name kills the module).
- Tests: `node --test tests/world.test.mjs`, then in the foreground only the new
  `tests/test_rail_bridge_stein_west.py`, `tests/test_tlm_heights.py`, `tests/test_underpass.py`,
  `tests/test_road_underpass.py`. Never the full suite, never `run_in_background`. Commit and push before the
  browser tests.
- CHANGELOG by hand under `[Unreleased]` (timestamp `TZ=Europe/Zurich date '+%F %H:%M'`); never `git cliff -o`.

## Review Focus

- The Hauptstrasse trough, its walls and the road heights under the decks are unchanged (27.91 / 27.92 m).
- `keepEmbank` acts only where the embankment raised the ground (raise > 0).
- `railTieIn` returns `-Infinity` away from TLM rail deck ends, so tracks elsewhere draw exactly as before.

### Task 1: pure helpers

**Files:** Modify `world.js` (after `embankAt`, ~line 274); Test `tests/world.test.mjs`

- [ ] Step 1: failing tests (append to `tests/world.test.mjs`, add `railTieIn, keepEmbank, EMBANK` to a `../world.js` import):
```js
test('keepEmbank_RaisedPoint_FitCannotLowerIt (#1420)', () => {
  assert.equal(keepEmbank(29.07, 33.98, 1.2), 33.98);
  assert.equal(keepEmbank(34.5, 33.98, 1.2), 34.5);
});
test('keepEmbank_NotRaised_FitWins (#1420)', () => {
  assert.equal(keepEmbank(29.07, 33.98, 0), 29.07);
});
test('railTieIn_PastDeckEnd_DeckSurfaceThenFall (#1420)', () => {
  const deck = { pts: [[0, 0], [30, 0]], len: 30, hw: 2.75, prof: [[0, 34], [30, 33.7]] };
  assert.equal(railTieIn([deck], -3, 0), 34);             // within EMBANK.run past the start
  assert.equal(railTieIn([deck], -3, 2.5), 34);           // a ribbon edge: same as its centre line, no tilt
  assert.ok(Math.abs(railTieIn([deck], -8, 0) - (34 - 2 * EMBANK.fall)) < 1e-9);
  assert.equal(railTieIn([deck], 33, 0), 33.7);           // the other end
});
test('railTieIn_AwayFromEnds_NegativeInfinity (#1420)', () => {
  const deck = { pts: [[0, 0], [30, 0]], len: 30, hw: 2.75, prof: [[0, 34], [30, 33.7]] };
  assert.equal(railTieIn([deck], 15, 0), -Infinity);      // over the deck: the deck rail draws there
  assert.equal(railTieIn([deck], -3, 9), -Infinity);      // beside the track, beyond the reach
  assert.equal(railTieIn([deck], -40, 0), -Infinity);     // far past the end
  assert.equal(railTieIn([], -3, 0), -Infinity);
});
```
- [ ] Step 2: `node --test tests/world.test.mjs` → FAIL (not exported).
- [ ] Step 3: implement in `world.js`:
```js
// #1420: where the TLM rail embankment raised the ground (raise > 0) a road fit may lift it, never lower it
export function keepEmbank(fitted, ground, raise) { return raise > 0 ? Math.max(fitted, ground) : fitted; }
// #1420: the height an approach rail ties into a TLM rail deck end at: the end surface for EMBANK.run past it, then
// falling at EMBANK.fall; it depends only on the distance along the end's axis, so both edges of a ribbon get the same
// value. -Infinity over the deck, beyond RAIL_TIE.lat beside the axis or RAIL_TIE.past along it.
export const RAIL_TIE = { lat: 5, past: 16 };
export function railTieIn(decks, x, z) {
  let best = -Infinity;
  for (const d of decks) for (const k of [0, 1]) {
    const p = d.pts, e = k ? p[p.length - 1] : p[0], q = k ? p[p.length - 2] : p[1], l = Math.hypot(e[0] - q[0], e[1] - q[1]) || 1;
    const ox = (e[0] - q[0]) / l, oz = (e[1] - q[1]) / l, vx = x - e[0], vz = z - e[1], past = vx * ox + vz * oz, lat = Math.abs(vx * oz - vz * ox);
    if (past < 0 || past > RAIL_TIE.past || lat > RAIL_TIE.lat) continue;
    best = Math.max(best, bridgeSurfaceAt(d, k ? d.len : 0) - Math.max(0, past - EMBANK.run) * EMBANK.fall);
  }
  return best;
}
```
- [ ] Step 4: `node --test tests/world.test.mjs` → PASS.
- [ ] Step 5: commit `feat(world): pure rail tie-in and embankment floor helpers (#1420)`.

### Task 2: failing browser test

**Files:** Create `tests/test_rail_bridge_stein_west.py`

- [ ] Step 1: one module-scoped page load, modelled on `load()` in `tests/test_tlm_heights.py:24-42` (swiftshader
  ARGS, `#mmhstatus.real`, `#startbtn`, `needs_world` skip, `pageerror` list asserted empty). Sample in one
  `page.evaluate` every 2 m along the four track lines
  - south: `[-156.2,1098.3],[-176.9,1093.6],[-198.0,1090.1],[-212.2,1088.3],[-230.1,1086.6],[-251.1,1085.4],[-266.5,1085.3]`
  - north: `[-157.3,1102.0],[-177.3,1097.6],[-195.4,1094.2],[-210.8,1092.2],[-227.0,1090.7],[-252.0,1089.3],[-266.1,1089.3]`

  each sample `{rail: __mm.rayHits(x,z).rail, terr: __mm.terrainAt(x,z)}`, plus `__mm.tlmDecks()` filtered to the
  two rail decks within 30 m of (-212, 1090), plus `terrainAt` every 1 m on the mid line
  `z = 1095.6 + (x + 177.1) * 0.179` for x = -178..-200, plus `__mm.crossings()` within 20 m of (-212, 1090).
- [ ] Step 2: tests (names per the repo's `test_<what>` style):
  - `test_approach_rails_have_no_ridge`: every sample with a rail hit: `rail - max(deckSurfaceUnder, terr) <= 0.3`
    (deck surface under = the deck's linear `prof` at the sample's station when it lies within 3 m of the deck
    polyline, else −inf). Today: +2.7 m at (-194.7, 1090.7), +3.4 m at (-232.1, 1086.5).
  - `test_rails_meet_the_deck_ends`: rail hit at each of the four deck ends within 0.15 m of `h0`/`h1`
    (today rail[109] end 35.04 vs 34.05).
  - `test_no_ground_cliff_east_of_the_decks`: consecutive mid-line `terrainAt` differ by ≤ 1.0 m
    (today 30.65 → 34.05 between x -192 and -193).
  - `test_hauptstrasse_underpass_unchanged`: both crossings `tlmRoad` 27.91 / 27.92 within 0.05, clearance ≥ 4.5.
- [ ] Step 3: run it in the foreground: the first three FAIL, the last PASSES. Commit
  `test(world): rail bridge west of Stein-Säckingen station (#1420)`, push.

### Task 3: the road fit keeps the rail embankment

**Files:** Modify `game.js:786` (`patchGround`), `game.js:1011-1012` (`buildCuts` → `fillCell`), the `world.js` import (line 6: add `keepEmbank, railTieIn`)

- [ ] Step 1: split `patchGround` without changing its value:
```js
function patchParts(x, z) { const g = gradedH(x, z); if (!FINE_BANKS.length) return [g, 0]; const { w, best } = fineAt(x, z); if (!w) return [g, 0];
  const f = g + w * (best.ground(x, z) - meshH(x, z)); return [f, w * Math.max(0, embankFill(x, z, f) - f)]; }   // #1202: the fine ground and the TLM rail embankment's raise
function patchGround(x, z) { const [f, raise] = patchParts(x, z); return f + raise; }
```
- [ ] Step 2: in `fillCell` read `const [f0, raise] = patchParts(x, z), g = f0 + raise;` instead of `g = patchGround(x, z)`,
  and change the fitted branch to
  `p[v] = Math.max(Math.min(keepEmbank(g + d, g, raise), floor, pad), carriage);` (base/lowered logic unchanged).
- [ ] Step 3: run `test_rail_bridge_stein_west.py`: `test_no_ground_cliff_east_of_the_decks` PASSES.
- [ ] Step 4: commit `fix(world): road fit never lowers the TLM rail embankment (#1420)`.

### Task 4: approach rails tie into the deck

**Files:** Modify `game.js:2653` (approach rail ribbons)

- [ ] Step 1: before the loop: `const RAIL_TIE_DECKS = EMBANK_DECKS.map(({ b }) => b);` (grep the name first). Height
  function: `(p) => Math.max(terrainH(p[0], p[1]), roadSurfH(p[0], p[1]), railTieIn(RAIL_TIE_DECKS, p[0], p[1]))`;
  update the comment above (`level crossings ... else on the terrain`) to mention the deck tie-in.
- [ ] Step 2: run `test_rail_bridge_stein_west.py` → all PASS.
- [ ] Step 3: commit `fix(world): approach rails run flat onto TLM rail decks (#1420)`.

### Task 5: regressions and changelog

- [ ] Step 1: in the foreground, one at a time: `tests/test_tlm_heights.py`, `tests/test_underpass.py`,
  `tests/test_road_underpass.py` → PASS (compare any red against `main` before touching code).
- [ ] Step 2: `CHANGELOG.md` `[Unreleased]`, newest first:
  `` - `<timestamp>` West of **Stein-Säckingen station** the tracks run **flat onto the rail bridges** over the Hauptstrasse: no more pointed ridge, no cliff beside the road. ``
- [ ] Step 3: commit `docs(changelog): rail bridge west of Stein-Säckingen station (#1420)`, push, open the PR
  (`fix(world): ...`, `Closes #1420`).
