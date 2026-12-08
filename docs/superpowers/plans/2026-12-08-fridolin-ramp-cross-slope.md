# Fridolinsbrücke ramp cross-slope Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Fridolinsbrücke approach (abutment) pieces meet the road beside them flush, so the Stein T-junction has no 0.5 m edge step (#1332).

**Architecture:** Pure helpers in `world.js` turn per-station edge drops into a surface offset across the piece (a plane between its two edges). `game.js` samples the road ribbons just outside each approach edge once the ribbons exist, stores `b.cross`, and both the drive surface (`surfaceGroundH`) and the drawn deck (`heroStone` `hs`) read `approachSurfaceAt`.

**Tech Stack:** Vanilla JS ES modules, `node --test` unit tests, Playwright (pytest) world tests.

**Spec:** `docs/superpowers/specs/2026-12-08-fridolin-ramp-cross-slope-design.md`

## Global Constraints

- `APPROACH_TILT = { step: 1, beside: 0.5, maxDrop: 1.0 }` (metres), exported from `world.js`.
- Only lower an edge, never raise it; a road sample more than `maxDrop` below the flat surface, or `-Infinity` (no ribbon), leaves that edge flat.
- A beside-sample point that `onBridge` places on another approach piece counts as no road (`-Infinity`).
- `side` convention matches `surfH`: `side = ((x - ax) * -dz + (z - az) * dx) / L`; the `l` array is the `side = -hw` edge.
- No change to non-approach decks, `seatApproachEnds`, the stone chain's deck line, or road ribbons.
- Playwright tests run in the foreground (never backgrounded); commit and push before running them.
- CHANGELOG entry under `[Unreleased]` → `### Fixed`, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`, 1–3 bold keywords.

## Review Focus

- An approach piece with **no road beside it** (Bad Säckingen bank, bank-edge parapet at (-1218.1, 531.3)) must be bit-identical to today → Task 1 asserts `crossOffsetAt` is 0 without `b.cross`; Task 2 keeps `test_stein_junction_has_no_collider_on_the_carriageway_but_the_bank_edge_keeps_its_parapet`.
- A road **far below** the deck (under the bridge) must not drag an edge down → `edgeDrop` maxDrop test in Task 1.
- **Joints between two ramp pieces** must not open a step → covered by the un-skipped `_steps` grid in Task 2.
- A point **beyond the edge** (`|side| > hw`, inside `inHeroDeck`) takes the edge value, not an extrapolation → clamp test in Task 1.
- **1952 era** (`ERA.on`): approach pieces are modern and skipped by `onBridge`; nothing new to do, but don't read `b.cross` outside `onBridge` hits.

---

### Task 1: Cross-slope helpers in `world.js`

**Files:**
- Modify: `world.js` (next to `bridgeSurfaceAt`, line ~160)
- Test: `tests/approachtilt.test.mjs` (create)

**Interfaces:**
- Produces:
  - `export const APPROACH_TILT = { step: 1, beside: 0.5, maxDrop: 1.0 }`
  - `export function edgeDrop(flat: number, road: number): number` — `0` when `road === -Infinity`, `road >= flat`, or `flat - road > APPROACH_TILT.maxDrop`; else `road - flat`.
  - `export function crossOffsetAt(b: {hw, cross?: {step, l: number[], r: number[]}}, t: number, side: number): number`
  - `export function approachSurfaceAt(b, t: number, side: number): number` = `bridgeSurfaceAt(b, t) + crossOffsetAt(b, t, side)`

- [ ] **Step 1: Write the failing tests**

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { APPROACH_TILT, edgeDrop, crossOffsetAt, approachSurfaceAt, bridgeSurfaceAt } from '../world.js';
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);

test('edgeDrop_roadLowerWithinCap_dropsToRoad', () => { close(edgeDrop(14.95, 14.43), 14.43 - 14.95); });
test('edgeDrop_noRibbon_isZero', () => { close(edgeDrop(14.95, -Infinity), 0); });
test('edgeDrop_roadHigher_isZero', () => { close(edgeDrop(14.95, 15.2), 0); });
test('edgeDrop_roadBeyondMaxDrop_isZero', () => { close(edgeDrop(14.95, 14.95 - APPROACH_TILT.maxDrop - 0.01), 0); });
test('crossOffsetAt_noCross_isZero', () => { close(crossOffsetAt({ hw: 4.2 }, 3, 2), 0); });
test('crossOffsetAt_interpolatesAlongAndAcross', () => {
  const b = { hw: 4, cross: { step: 1, l: [0, -0.4], r: [0, 0] } };
  close(crossOffsetAt(b, 1, -4), -0.4); close(crossOffsetAt(b, 1, 4), 0); close(crossOffsetAt(b, 1, 0), -0.2); close(crossOffsetAt(b, 0.5, -4), -0.2);
});
test('crossOffsetAt_clampsBeyondEdgeAndEnds', () => {
  const b = { hw: 4, cross: { step: 1, l: [0, -0.4], r: [0, 0] } };
  close(crossOffsetAt(b, 1, -6), -0.4); close(crossOffsetAt(b, 5, -4), -0.4); close(crossOffsetAt(b, -1, -4), 0);
});
test('approachSurfaceAt_withoutCross_equalsBridgeSurfaceAt', () => {
  const b = { len: 20, h0: 1, h1: 3, hw: 4.2, fade0: false, fade1: false };
  close(approachSurfaceAt(b, 7, 3), bridgeSurfaceAt(b, 7));
});
test('approachSurfaceAt_withCross_addsOffset', () => {
  const b = { len: 1, h0: 1, h1: 1, hw: 4, fade0: false, fade1: false, cross: { step: 1, l: [-0.3, -0.3], r: [0, 0] } };
  close(approachSurfaceAt(b, 0.5, -4), bridgeSurfaceAt(b, 0.5) - 0.3);
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `node --test tests/approachtilt.test.mjs`
Expected: FAIL — `APPROACH_TILT` / `edgeDrop` not exported.

- [ ] **Step 3: Implement the four exports in `world.js`**

Station index `t / step` clamped to `[0, l.length - 1]`, linear between neighbours; across, `u = (clamp(side, -hw, hw) / hw + 1) / 2`, offset `l + (r - l) * u`. Comment with `#1332`.

- [ ] **Step 4: Run to verify they pass, plus the full unit suite**

Run: `node --test tests/*.test.mjs`
Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add world.js tests/approachtilt.test.mjs
git commit -m "feat(world): cross-slope helpers for approach pieces (#1332)"
```

### Task 2: Tilt the approaches in `game.js` and read the tilt everywhere

**Files:**
- Modify: `game.js` — import line 6 (add `APPROACH_TILT, edgeDrop, approachSurfaceAt`); `onBridge` (~line 507); `seatApproachEnds` neighbour (~line 635, add `tiltApproaches`); `surfaceGroundH` (~line 1126); the ribbons stage call (~line 2489); `heroStone` `hs` (~line 2607)
- Test: `tests/test_fridolinsbruecke.py`

**Interfaces:**
- Consumes: Task 1's `APPROACH_TILT`, `edgeDrop`, `approachSurfaceAt`.
- Produces:
  - `function sideOnPolyline(pts, i, x, z): number` — signed offset against segment `i` (same formula as `surfH`).
  - `function tiltApproaches(): void` — sets `b.cross = { step, l, r }` on approach pieces where any value is non-zero.
  - `onBridge` approach hits carry `side: number`.

- [ ] **Step 1: Tighten the failing Playwright bounds**

In `test_no_dip_where_the_ramp_meets_the_junction`, change the across-edge assert to `<= 0.15` and update its comment (`#1332 tilts the ramp pieces: both edges flush`). In `_steps`, drop the deck-edge filter so every neighbouring pair counts:

```python
def _steps(page, pts):
    """(step, point) between neighbouring samples (#1332: the ramp pieces meet the road flush, no deck-edge skip)"""
    g = profile(page, pts)
    return [(abs(b - a), pts[i]) for i, (a, b) in enumerate(zip(g, g[1:]))]
```

- [ ] **Step 2: Commit and push the branch, then run to verify they fail**

Run (foreground, generous timeout): `pytest tests/test_fridolinsbruecke.py -k "ramp_meets_the_junction or junction_has_no_ridges" -v`
Expected: FAIL — across step ≈ 0.52 at (-1209, 540); junction step > 0.06 next to the deck edge.

- [ ] **Step 3: Implement `sideOnPolyline` and `tiltApproaches`, call it after `seatApproachEnds(roadTopH)`**

For each `b.approach`: stations `t = k * step` for `k = 0..ceil(len / step)` (last clamped to `len`); point and unit normal of the segment at `t` (`cutPolyline`); `flat = bridgeSurfaceAt(b, t)`; sample `roadSurfH` at `p ∓ n * (hw + beside)` for `l` (side −) and `r` (side +), replacing a sample that `onBridge(x, z, 1e4)?.b.approach` with `-Infinity`; push `edgeDrop(flat, sample)`.

- [ ] **Step 4: Read the tilt in the drive surface and the drawn deck**

- `onBridge`: an approach hit returns `{ b, t: n.t, osm: true, side: sideOnPolyline(b.r.pts, n.i, x, z) }`.
- `surfaceGroundH`: `fill = ob ? (ob.b.approach ? approachSurfaceAt(ob.b, ob.t, ob.side) : bridgeSurfaceAt(ob.b, ob.t)) : -Infinity`.
- `heroStone`: `hs` for an approach piece uses `approachSurfaceAt(p, n.t, sideOnPolyline(p.r.pts, n.i, x, z))`.

- [ ] **Step 5: Run the Fridolinsbrücke suite and the unit suite**

Run: `node --test tests/*.test.mjs && pytest tests/test_fridolinsbruecke.py -v` (foreground)
Expected: all PASS, including the drive-through, parapet and dip tests. If a joint step > 0.06 remains, set `APPROACH_TILT.step` to 0.5 and re-run; if still red after 3 attempts, stop and report the worst step and its point.

- [ ] **Step 6: Run the neighbouring world tests that touch bridges/junctions**

Run: `pytest tests/ -k "bridge or junction or fridolin" -v` (foreground)
Expected: PASS.

- [ ] **Step 7: CHANGELOG and commit**

Add under `## [Unreleased]` → `### Fixed` (create the heading if absent):

```markdown
- `<TZ=Europe/Zurich date '+%F %H:%M'>` The **Fridolinsbrücke** ramp at the Stein **T-junction** now slopes down to the road beside it: no more half-metre **step** at its edge.
```

```bash
git add game.js tests/test_fridolinsbruecke.py CHANGELOG.md
git commit -m "fix(world): tilt the Fridolinsbrücke ramp pieces to the junction road (#1332)"
```
