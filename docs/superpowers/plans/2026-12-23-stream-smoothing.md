# Stream Smoothing Implementation Plan (#2415)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Streams are drawn as smooth curves instead of polygons, in the world and on the map.

**Architecture:** A pure `roundedLine` in `world.js` rounds each corner by at most about 1 m. `layoutFromWorld` applies it to every stream, so the ribbon, water queries, map and ground bake share one line. The light ground bake is regenerated.

**Tech Stack:** Vanilla ES modules, `node --test`, pytest + Playwright on the GPU runners.

**Spec:** `docs/superpowers/specs/2026-12-23-stream-smoothing-design.md`

## Global Constraints

- Do not change `data/world_*.json`, `pipeline/world_water.py`, roads or terrain.
- Do not run Playwright in the pipeline (AGENT-NOTES.md, "No SwiftShader").
- Never edit `tests/world_fingerprint/*.json` by hand, add "unstable" keys or loosen the fingerprint tests. They are **expected to be red** on this PR until Task 3 is done.
- Of the bakes, only `data/bake_hochrhein_light_ground.bin` may change.

## Review Focus

- A repeated point in a hosted world (#319) must not give NaN water: pinned in Task 1.
- A sharp bend in a wide river must not fold the ribbon: such corners stay, pinned in Task 1.
- An old cached ground bake must not be accepted: the version bump in Task 2; `tests/groundbake.test.mjs` checks the key.
- A stream's ends must not move, or gaps open at culverts and river mouths: pinned in Tasks 1 and 2.

---

### Task 1: roundedLine

**Files:** `world.js`, `tests/world.test.mjs`

- Modify: `world.js` (directly above `layoutFromWorld`)
- Test: `tests/world.test.mjs` (directly below the test `layoutFromWorld passes streams and defaults to an empty list`)

**Interfaces:**
- Produces: `export function roundedLine(pts, hw)`. `pts` is `[x, z][]`, `hw` the ribbon's half width in metres. Returns `[x, z][]` with the same first and last point; returns `pts` itself when it has fewer than 3 points.

- [ ] **Step 1: Write the failing tests.** Add `roundedLine` to a `../world.js` import.

```js
// #2415: streams are drawn as curves, not as OSM's bare polygon
const turnsDeg = (pts) => pts.slice(1, -1).map((p, i) => { const a = pts[i], b = pts[i + 2], ux = p[0] - a[0], uz = p[1] - a[1], vx = b[0] - p[0], vz = b[1] - p[1]; return Math.abs(Math.atan2(ux * vz - uz * vx, ux * vx + uz * vz)) * 180 / Math.PI; });
const reach = (from, to) => Math.max(...from.map(([x, z]) => nearestOnPolyline(to, x, z).d));

test('roundedLine_RightAngle_BecomesACurveNearTheLine', () => {
  const line = [[0, 0], [100, 0], [100, 100]], out = roundedLine(line, 1.5);
  assert.deepEqual([out[0], out.at(-1)], [[0, 0], [100, 100]]);
  assert.ok(Math.max(...turnsDeg(out)) < 15, turnsDeg(out).join());
  assert.ok(reach(out, line) <= 1.15 && reach(line, out) <= 1.15);
});
test('roundedLine_StraightOrTwoPoints_Unchanged', () => {
  const two = [[0, 0], [10, 0]], straight = [[0, 0], [10, 0], [20, 0]];
  assert.equal(roundedLine(two, 1.5), two);
  assert.deepEqual(roundedLine(straight, 1.5), straight);
});
test('roundedLine_CurveTighterThanTheRibbon_KeepsTheCorner', () => {
  const line = [[0, 0], [100, 0], [100, 100]];
  assert.deepEqual(roundedLine(line, 6), line);
});
test('roundedLine_RepeatedPoint_StaysFinite', () => {   // #319
  const out = roundedLine([[0, 0], [0, 0], [50, 0], [50, 0], [50, 50]], 1.5);
  assert.ok(out.flat().every(Number.isFinite));
  assert.deepEqual([out[0], out.at(-1)], [[0, 0], [50, 50]]);
});
```

- [ ] **Step 2: Run** `node --test tests/world.test.mjs`. Expected: FAIL, `world.js` has no export `roundedLine`.

- [ ] **Step 3: Implement.** Use this body as it is: the numbers asserted in Task 2 were measured with it.

```js
// #2415: a stream's OSM points drawn as a curve. Each corner becomes a quadratic curve that leaves the line by at most
// STREAM_ROUND m: the pipeline cuts fields that far (STREAM_GAP, world_water's ribbon + 1 m) from the water, so it reaches none.
// A corner whose curve would be tighter than the half width hw stays: the ribbon's inner edge would fold over itself
const STREAM_ROUND = 1, ROUND_STEP = Math.PI / 24, ROUND_GAP = 0.25;
const toMm = (v) => Math.round(v * 1000) / 1000 + 0;
function roundedCorner(a, p, b, hw) {
  const la = Math.hypot(p[0] - a[0], p[1] - a[1]), lb = Math.hypot(b[0] - p[0], b[1] - p[1]);
  if (!la || !lb) return [p];
  const ux = (p[0] - a[0]) / la, uz = (p[1] - a[1]) / la, vx = (b[0] - p[0]) / lb, vz = (b[1] - p[1]) / lb;
  const turn = Math.abs(Math.atan2(ux * vz - uz * vx, ux * vx + uz * vz)), s = Math.sin(turn / 2), c = Math.cos(turn / 2);
  if (turn < ROUND_STEP / 2) return [p];
  const t = Math.min(la / 2, lb / 2, 2 * STREAM_ROUND / s);
  if (t * c * c / s < hw) return [p];   // the curve's smallest radius
  const n = Math.ceil(turn / ROUND_STEP) + 1, out = [];
  for (let k = 0; k <= n; k++) { const q = k / n, w0 = (1 - q) * (1 - q) * t, w1 = q * q * t; out.push([toMm(p[0] - ux * w0 + vx * w1), toMm(p[1] - uz * w0 + vz * w1)]); }
  return out;
}
export function roundedLine(pts, hw) {
  if (pts.length < 3) return pts;
  const last = pts[pts.length - 1], out = [pts[0]];
  const far = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]) >= ROUND_GAP;
  for (let i = 1; i < pts.length - 1; i++) for (const q of roundedCorner(pts[i - 1], pts[i], pts[i + 1], hw)) if (far(q, out[out.length - 1]) && far(q, last)) out.push(q);
  out.push(last);
  return out;
}
```

- [ ] **Step 4: Run** `node --test tests/world.test.mjs`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(world): round a polyline's corners within a metre (#2415)`.

### Task 2: every stream is rounded, the ground bake follows

**Files:** `world.js`, `groundbake.js`, `data/bake_hochrhein_light_ground.bin`, `tests/world.test.mjs`, `tests/test_world_fingerprint.py`, `tests/test_world_fingerprint_light.py`, `CHANGELOG.md`

- Modify: `world.js` (`layoutFromWorld`), `groundbake.js:10`, `data/bake_hochrhein_light_ground.bin` (generated), `CHANGELOG.md`
- Modify: `tests/test_world_fingerprint.py`, `tests/test_world_fingerprint_light.py` (docstrings only)
- Test: `tests/world.test.mjs`

**Interfaces:**
- Consumes: `roundedLine(pts, hw)` from Task 1, and its test helpers `turnsDeg` and `reach`.
- Produces: `layoutFromWorld(w).streams[i].pts` is the rounded line; `name`, `w` and the order are unchanged.

- [ ] **Step 1: Write the failing test.** The listed streams keep corners too tight for their width.

```js
for (const [name, sharp] of [['hochrhein', [131, 131, 131, 227, 237]], ['ehrendingen', [0, 50, 59]]]) test(`layoutFromWorld_StreamsOf_${name}_AreCurvesOnTheirRealCourse (#2415)`, () => {
  const w = JSON.parse(readFileSync(new URL(`../data/world_${name}.json`, import.meta.url))), left = [];
  layoutFromWorld(w).streams.forEach(({ pts, ...rest }, i) => {
    const { pts: raw, ...rawRest } = w.streams[i];
    assert.deepEqual(rest, rawRest);
    assert.deepEqual([pts[0], pts.at(-1)], [raw[0], raw.at(-1)]);
    assert.ok(reach(pts, raw) <= 1.15 && reach(raw, pts) <= 1.15, `stream ${i}`);
    for (const t of turnsDeg(pts)) if (t > 20) left.push(i);
  });
  assert.deepEqual(left, sharp);
});
```

- [ ] **Step 2: Run** `node --test tests/world.test.mjs`. Expected: both new tests FAIL on `left`.
- [ ] **Step 3: Implement.** In `layoutFromWorld` replace `streams: w.streams || []` with `streams: (w.streams || []).map((s) => ({ ...s, pts: roundedLine(s.pts, s.w / 2) }))`.
- [ ] **Step 4:** In `groundbake.js` set `GROUND_BAKE_VERSION = 2` and add `roundedLine (world.js)` to the list in its comment.
- [ ] **Step 5: Bake** with `node pipeline/bake_ground.mjs` (about 3 s). It must report `streams=262` and stay inside the 5 MB budget.
- [ ] **Step 6:** `git status --short data` lists only `data/bake_hochrhein_light_ground.bin`. Then run `node --test tests/*.test.mjs`. Expected: PASS, including every `*bake-drift` test.
- [ ] **Step 7: Fingerprint docstrings.** Add this sentence to the docstring of both fingerprint test files: `#2415 rounded the streams: the baselines were re-recorded for it (water mesh, and whatever stands at a stream).` Change nothing else there. The edit makes the PR run these tests; without it the PR merges green and the nightly turns red.
- [ ] **Step 8: Changelog.** Newest first under `[Unreleased]` → `### Fixed`, time from `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `<YYYY-MM-DD HH:MM>` Die **Bäche** fliessen in weichen **Kurven** statt mit harten Ecken, zum Beispiel neben der Lampet-Haarnadel.
  - en: The **streams** flow in smooth **curves** instead of hard corners, for example beside the Lampet hairpin.
```

- [ ] **Step 9: Commit** `fix(world): streams flow in curves instead of hard corners (#2415)`, push, open the PR. Say in the PR body that both fingerprint tests are red by design until Task 3, and that self-fix must leave them alone.

### Task 3: hand-off, record the fingerprint and look at it

**Files:** none (maintainer hand-off, needs the GPU browser)

The pipeline agent skips this task and copies it into the PR body. On the PR branch, in a session with `PW_CDP_ENDPOINT`:

- [ ] **Step 1:** Run `RECORD_WORLD_FINGERPRINT=1 python -m pytest tests/test_world_fingerprint.py tests/test_world_fingerprint_light.py -q`, then again with `=2`, then without the variable (must pass).
- [ ] **Step 2:** Check `git diff --stat tests/world_fingerprint`. `hand.json` must not change. In the others, expect the water mesh, and possibly trees and probe points at a stream. The water mesh gains 22,560 vertices in Hochrhein and 10,734 in Ehrendingen. A changed terrain or road mesh is a bug.
- [ ] **Step 3:** Run `python -m pytest tests/test_bake_ground.py "tests/test_smoke.py::test_sissle_visible_along_its_course" -q`. Expected: PASS.
- [ ] **Step 4:** Look at the stream at (-927, 5157) from above, as in row 3 of `docs/ai-notes/2026-12-21-coupe-drift-scout.webp`: no hard corners.
- [ ] **Step 5: Commit** the baselines: `test(world): re-record the fingerprint for the rounded streams (#2415)`.
