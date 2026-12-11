# Stream End Ground Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Keep every free stream end (in front of a road, culvert or tunnel mouth) on the ground at its centre line instead of hanging up to 2 m above it (#1484).

**Architecture:** Two pure helpers in `world.js`: `freeStreamEnds` tells which stream ends join no other stream, and `clampStreamEnds` clamps a ribbon's edge heights near a free end to within 0.25 m of its centre-line ground, fading out over 4 m. `ribbonGeo` in `game.js` takes an optional `ends` pair and applies the clamp after `ribbonLift`; only the stream loop passes it.

**Tech Stack:** Vanilla ES modules, `node --test` for unit tests, pytest + Playwright for browser probes.

**Spec:** [docs/superpowers/specs/2026-12-11-stream-end-ground-design.md](../specs/2026-12-11-stream-end-ground-design.md)

## Global Constraints

- `STREAM_END = { reach: 8, fade: 4, band: 0.25, join: 1 }`.
- Weight 1 within `reach` m (arc length) of a free end, linear to 0 at `reach + fade`, 0 beyond. Clamped edge `= hc + clamp(h - hc, -band, band)`; result `= h + (clamped - h) * weight`.
- Only the stream ribbons (`game.js` stream loop, currently `game.js:2639`) pass `ends`. Every other `ribbonGeo` call stays byte-for-byte the same in behaviour.
- The end stays where the pipeline cut it: no change to `pipeline/`, `data/`, `resample`, or the stream polylines.
- Browser checks go into the existing module fixture `page` of `tests/test_road_scan.py`. Do not add a new world load.
- Run Playwright in the foreground with a generous timeout. Commit and push before verification.
- CHANGELOG entry under `[Unreleased]`, written for the player, timestamped `TZ=Europe/Zurich date '+%F %H:%M'`, 1-3 bold keywords.

## Review Focus

- A stream shorter than `reach + fade` with both ends free: both weights apply, the larger wins (no double clamp). Test `clampStreamEnds_shortStream_bothEndsClamped`.
- A stream joining another one at its end: that end must not be clamped. Test `freeStreamEnds_endOnOtherStream_notFree`.
- A stream whose end touches its own polyline (a loop): self does not count as a join. Test `freeStreamEnds_ownPolyline_ignored`.
- Ground lower at the edges than the centre (stream on a hump): the clamp also pulls edges up to `hc - band`. Test `clampStreamEnds_edgesBelowCentre_raisedToBand`.
- The surface the game reads (`userData.surf`, used by `streamH` and `__mm.streamEnds`) must carry the clamped heights, not the raw ones: covered by `test_free_stream_ends_lie_on_the_ground`, which reads the surface.

---

### Task 1: `freeStreamEnds` and `clampStreamEnds` in world.js

**Files:** `world.js`, `tests/world.test.mjs`

**Interfaces:**
- Produces:
  - `export const STREAM_END = { reach: 8, fade: 4, band: 0.25, join: 1 }`
  - `export function freeStreamEnds(streams, join = STREAM_END.join) → Array<{ start: boolean, end: boolean }>`; `streams` are `{ pts: [[x, z], ...] }`. Index-aligned with `streams`.
  - `export function clampStreamEnds(hl, hr, hc, dist, ends, end = STREAM_END) → { hl: number[], hr: number[] }`; `hl`, `hr`, `hc`, `dist` are equal-length arrays (`dist[0] = 0`, arc length); `ends` is `{ start, end }`. Inputs are not mutated.

- [ ] **Step 1: Write the failing tests** in `tests/world.test.mjs` (add `STREAM_END, freeStreamEnds, clampStreamEnds` to a `../world.js` import):

```js
test('freeStreamEnds_endOnOtherStream_notFree', () => {
  const main = { pts: [[0, 0], [100, 0]] }, side = { pts: [[50, 40], [50, 0.5]] };
  assert.deepEqual(freeStreamEnds([main, side]), [{ start: true, end: true }, { start: true, end: false }]);
});
test('freeStreamEnds_ownPolyline_ignored', () => {
  const loop = { pts: [[0, 0], [20, 0], [20, 20], [0.5, 0.2]] };
  assert.deepEqual(freeStreamEnds([loop]), [{ start: true, end: true }]);
});
test('freeStreamEnds_beyondJoin_free', () => {
  const a = { pts: [[0, 0], [100, 0]] }, b = { pts: [[50, 40], [50, 1.5]] };
  assert.equal(freeStreamEnds([a, b])[1].end, true);
});
const D = [0, 4, 8, 12, 16, 20, 24, 28, 32];   // 9 vertices, 32 m
const flat = (v) => D.map(() => v);
test('clampStreamEnds_liftedEnd_pulledToBand', () => {
  const { hl, hr } = clampStreamEnds(flat(2), flat(2), flat(0), D, { start: false, end: true });
  assert.equal(hl[8], 0.25); assert.equal(hr[8], 0.25);    // at the end: full clamp
  assert.equal(hl[6], 0.25);                                // dist 24 = 8 m from the end: still full
  assert.equal(hl[5], 2);                                   // dist 20 = 12 m = reach + fade: weight 0
  assert.equal(hl[0], 2);                                   // start not free: unchanged
});
test('clampStreamEnds_fadeMidpoint_halfWay', () => {
  const D2 = [0, 4, 8, 12, 16, 20, 22, 24, 32], { hl } = clampStreamEnds(flat(2), flat(2), flat(0), D2, { start: false, end: true });
  assert.ok(Math.abs(hl[6] - (2 - 1.75 * 0.5)) < 1e-9);    // dist 22 = 10 m from the end: weight 0.5
});
test('clampStreamEnds_edgesBelowCentre_raisedToBand', () => {
  const { hl } = clampStreamEnds(flat(-1), flat(0), flat(0), D, { start: true, end: false });
  assert.equal(hl[0], -0.25);
});
test('clampStreamEnds_shortStream_bothEndsClamped', () => {
  const d = [0, 4, 8], { hl } = clampStreamEnds([3, 3, 3], [3, 3, 3], [0, 0, 0], d, { start: true, end: true });
  assert.deepEqual(hl, [0.25, 0.25, 0.25]);
});
test('clampStreamEnds_noFreeEnd_inputsReturnedEqualAndUnmutated', () => {
  const hl = flat(2), { hl: out } = clampStreamEnds(hl, flat(2), flat(0), D, { start: false, end: false });
  assert.deepEqual(out, flat(2)); assert.deepEqual(hl, flat(2));
});
```

- [ ] **Step 2: Run and see them fail**

Run: `node --test tests/world.test.mjs`
Expected: FAIL, `freeStreamEnds` / `clampStreamEnds` not exported.

- [ ] **Step 3: Implement** `STREAM_END`, `freeStreamEnds`, `clampStreamEnds` in `world.js`, next to `ribbonLift`. `freeStreamEnds` builds a `makeGrid(32)` of every segment (`gridAddSegment(..., join, { s, i })`) and, per end point, queries it at radius `join`, skipping segments of the same stream, using the point-segment distance. Guard zero-length segments (repeated points, #319). Small helpers, guard clauses, no flag arguments; give each a `// #1484:` comment in the file's style.

- [ ] **Step 4: Run and see them pass, plus the whole node suite**

Run: `node --test tests/`
Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add world.js tests/world.test.mjs
git commit -m "feat(world): add freeStreamEnds and clampStreamEnds (#1484)"
```

### Task 2: Clamp the stream ribbons in the game, probes, changelog

**Files:** `game.js`, `tests/test_road_scan.py`, `CHANGELOG.md`

**Interfaces:**
- Consumes: `STREAM_END`, `freeStreamEnds`, `clampStreamEnds` from Task 1 (add them to the `./world.js` import on `game.js:6`).
- Produces:
  - `ribbonGeo(src, hw, y, tileLen = 8, onTerrain = false, hFn = null, clip = null, ends = null)`; `ends` is `{ start, end }` or `null`.
  - `window.__mm.streamEnds() → Array<{ i: number, name: string, end: 'start' | 'end', x: number, z: number, ribbon: number, terrain: number }>`: one row per free end of `L.streams[i]`; `ribbon` is `surfTriAt(surf, x, z)` on that stream's `userData.surf`, `terrain` is `terrainH(x, z)`.

- [ ] **Step 1: Write the failing browser tests** in `tests/test_road_scan.py`, using the existing `page` fixture:

```python
# #1484: the 30 worst free ends from the issue, plus #1416's Mumpf culvert mouth (stream 43)
STREAM_ENDS = [(3320, 5123), (3944, 3863), (-3139, -1235), (498, -1252), (3632, 3137), (3930, 3835), (3928, 3832),
    (3942, 3860), (-832, -1906), (-3378, 688), (2580, -1015), (2584, -1075), (-431, -122), (3660, 3092), (4382, -1258),
    (3563, -929), (-2719, 1927), (3232, -705), (3620, 3431), (4323, 3879), (501, -1261), (-277, -2121), (2914, 5592),
    (3226, -650), (2830, 3074), (1416, -1775), (4090, -760), (810, -1994), (4436, 3827), (-1080, 3215)]


def test_free_stream_ends_lie_on_the_ground(page):
    ends = page.evaluate("() => window.__mm.streamEnds()")
    bad = [(e["i"], e["end"], round(e["x"]), round(e["z"]), round(e["ribbon"] - e["terrain"], 2))
           for e in ends if abs(e["ribbon"] - e["terrain"]) > 0.3]
    assert bad == [], bad


def test_listed_stream_ends_are_free_and_found(page):
    ends = page.evaluate("() => window.__mm.streamEnds()")
    missing = [p for p in STREAM_ENDS if not any(abs(e["x"] - p[0]) < 2 and abs(e["z"] - p[1]) < 2 for e in ends)]
    assert missing == [], missing
```

- [ ] **Step 2: Implement in `game.js`**
  - `ribbonGeo`: new last parameter `ends = null`. When `ends` is set and `onTerrain`, after the `ribbonLift` line compute `hc = pts.map((p, i) => hAt(p, dist[i]))` and replace `hl`/`hr` with `clampStreamEnds(hl, hr, hc, dist, ends)`, before `shl`/`shr`, `pos` and `userData.surf` are built.
  - Stream loop (`game.js:2639`): `const FREE = freeStreamEnds(L.streams)` once, pass `FREE[k]` as `ends` to the stream's `ribbonGeo`, and keep each stream's `surf` in an array (e.g. `STREAM_SURFS[k]`) for the hook.
  - `window.__mm.streamEnds`: next to `window.__mm.probe` (`game.js:6388`). It reads the first/last point of `L.streams[k].pts` for every free end, `surfTriAt(STREAM_SURFS[k], x, z)` and `terrainH(x, z)`. Log once on load how many ends are free (`console.info`, plain sentence, per the logging rule).

- [ ] **Step 3: Commit and push the branch** before any browser run.

```bash
git add game.js tests/test_road_scan.py
git commit -m "fix(world): keep free stream ends on the ground (#1484)"
git push -u origin HEAD
```

- [ ] **Step 4: Run the checks in the foreground**

Run: `node --test tests/ && python3 -m pytest tests/test_road_scan.py -v` (timeout ≥ 600000 ms)
Expected: all PASS. If `test_listed_stream_ends_are_free_and_found` misses a point, check whether the issue's x/z is rounded more than 2 m off the polyline end, or whether `join` marks it joined; adjust only the test tolerance with a comment, never the clamp.

- [ ] **Step 5: CHANGELOG entry and commit**

Under `[Unreleased]`, newest first, e.g.:
`- \`<TZ=Europe/Zurich date '+%F %H:%M'>\` **Streams** now end on the ground in front of a **culvert** or road instead of hanging in the air.`

```bash
git add CHANGELOG.md
git commit -m "docs(changelog): stream ends on the ground (#1484)"
git push
```
