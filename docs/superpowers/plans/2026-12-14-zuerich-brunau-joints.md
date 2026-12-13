# Zürich Brunau deck joints Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** At every joint between Brunau bridge decks the ends lie within 1.0 m, so the car drives over the joint without an edge (#2055).

**Architecture:** `bridgePieces` pins an unmeasured end of a tlm piece to the measured height of the piece it joins; the committed tiles are re-baked with the existing `rebridge-tiles.mjs`.

**Tech Stack:** Node ES modules (`node --test`), `poc/webgpu-zuerich/js/zuerich-bridges.js`.

**Spec:** `docs/superpowers/specs/2026-12-14-zuerich-brunau-joints-design.md`

## Global Constraints

- No change to `pipeline/` or to `data/world_*.json`; `tests/test_world_fingerprint.py` baselines are not re-recorded.
- Only tiles holding a changed deck, and `data/index.json`, change.
- Heavy jobs on agent-dev run under `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0`.
- CHANGELOG entry under `[Unreleased]`, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`, 1-3 bold keywords.
- Run verification in the foreground, never `run_in_background`.

## Review Focus

- A pin must not create a slope over 1 m per m: the unpinned fallback is covered by `test_unmeasuredEnd_tooSteep_isNotPinned`.
- A piece whose end is measured must stay byte-identical: the rebake report lists every changed piece id.

---

### Task 1: Joint test on the committed tiles

**Files:** `tests/poc-zuerich-brunau-joints.test.mjs`

- [ ] **Step 1: Write the failing test.** Reuse the box and tile reading of `tests/poc-zuerich-brunau-decks.test.mjs`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const BOX = { x0: -2000, x1: -1500, z0: 2780, z1: 3360 };
const JOINT = 4;     // m: two piece ends this close are one joint
const MAX_DY = 1.0;  // m of height between the two ends

const dir = new URL('../poc/webgpu-zuerich/data/tiles/', import.meta.url);
const inBox = ([x, z]) => x >= BOX.x0 && x <= BOX.x1 && z >= BOX.z0 && z <= BOX.z1;

function endsInBox() {
  const ends = [];
  for (const name of fs.readdirSync(dir).filter((n) => n.endsWith('.json'))) {
    for (const p of JSON.parse(fs.readFileSync(new URL(name, dir))).bridges.pieces) {
      if (p.road.cls === 'service' || p.foot) continue;
      for (const [pt, [, y]] of [[p.pts[0], p.prof[0]], [p.pts.at(-1), p.prof.at(-1)]]) {
        if (inBox(pt)) ends.push({ id: p.road.id, pt, y });
      }
    }
  }
  return ends;
}

test('brunauDeckJoints_inTheCommittedTiles_meetWithinOneMetre', () => {
  const ends = endsInBox();
  const bad = [];
  let joints = 0;
  for (let i = 0; i < ends.length; i++) for (let j = i + 1; j < ends.length; j++) {
    const a = ends[i], b = ends[j];
    if (a.id === b.id || Math.hypot(a.pt[0] - b.pt[0], a.pt[1] - b.pt[1]) > JOINT) continue;
    joints++;
    if (Math.abs(a.y - b.y) > MAX_DY) bad.push(`${a.id} / ${b.id} at ${a.pt.map((v) => v.toFixed(1))}: ${a.y} vs ${b.y}`);
  }
  assert.ok(joints >= 8, `${joints} joints measured`);
  assert.deepEqual(bad, []);
});
```

- [ ] **Step 2: Run** `node --test tests/poc-zuerich-brunau-joints.test.mjs`. Expected: FAIL naming `137881933 / 78508613` (and `438296341`) at -1907.8,3142.7: 42.12 vs 44.33.

### Task 2: Pin an unmeasured end to the measured neighbour

**Files:** `poc/webgpu-zuerich/js/zuerich-bridges.js`, `tests/poc-zuerich-bridges.test.mjs`

**Interfaces:**
- Produces: `bridgePieces` pins a tlm piece's end whose first/last sample is more than `UNMEASURED_END = 4` m from the end, when it joins a piece measured at that end.

- [ ] **Step 1: Write the failing tests** in `tests/poc-zuerich-bridges.test.mjs`, in the style of the file's existing `bridgePieces_noProfileNextToAProfiledPiece_takesTheJointHeight` (read it first, reuse its road helper):

```js
test('bridgePieces_unmeasuredEnd_atAMeasuredJoint_takesTheNeighboursHeight', () => {
  // A: x 0..100, measured 20 m at both ends. B: x 100..300 joined at x=100, its tlm starts at t=60 (unmeasured first 60 m) at 18 m.
  const a = road({ pts: [[0, 0], [100, 0]], tlm: [[0, 20], [100, 20]] });
  const b = road({ pts: [[100, 0], [300, 0]], tlm: [[60, 18], [200, 24]] });
  const [, pb] = bridgePieces([a, b], () => 0);
  assert.equal(profileAlong(pb, 0), 20);
  assert.ok(Math.abs(profileAlong(pb, 30) - 19) < 0.01, 'ramps linearly to the first measured sample');
  assert.equal(profileAlong(pb, 60), 18);
});

test('bridgePieces_unmeasuredEnd_tooSteep_isNotPinned', () => {
  // the neighbour is 80 m higher than a 60 m stretch could climb: keeps the measured height
  const a = road({ pts: [[0, 0], [100, 0]], tlm: [[0, 100], [100, 100]] });
  const b = road({ pts: [[100, 0], [300, 0]], tlm: [[60, 18], [200, 24]] });
  const [, pb] = bridgePieces([a, b], () => 0);
  assert.equal(profileAlong(pb, 0), 18);
});

test('bridgePieces_measuredEnd_isUnchanged', () => {
  const a = road({ pts: [[0, 0], [100, 0]], tlm: [[0, 20], [100, 20]] });
  const b = road({ pts: [[100, 0], [300, 0]], tlm: [[0, 19], [200, 24]] });
  const [, pb] = bridgePieces([a, b], () => 0);
  assert.equal(profileAlong(pb, 0), 19);
});
```

If the file's helper is not named `road`, use whatever it names. Run `node --test tests/poc-zuerich-bridges.test.mjs`; expected: the first test FAILS (0 m reads 18), the other two pass.

- [ ] **Step 2: Implement** in `js/zuerich-bridges.js`: add `const UNMEASURED_END = 4;`. Add `pinUnmeasuredEnds(pieces)` called in `bridgePieces` right after the `pieces` list is built and before the `ctx` loop. For each tlm, non-foot piece and each end index: `gap` = first sample t (start) or `core - last sample t` (end). If `gap <= UNMEASURED_END`, skip. Neighbours = other tlm pieces having an end within `JOINT_GAP` of this end (use `sameEnd` and `endsOf`) whose own gap at that end is `<= UNMEASURED_END`; none, skip. `y` = mean of their `measuredEnd`. If `Math.abs(y - firstMeasuredY) > MAX_RISE * gap` (`MAX_RISE = 1.0` const), skip. Otherwise replace `piece.tlm` with a copy that has `[0, y]` prepended (or `[piece.core, y]` appended). Read all neighbour heights from the original tlm before writing any pin, so the order of pieces does not matter. Keep the function under 20 lines by extracting `unmeasuredGap(piece, endIndex)` and `measuredNeighbours(piece, end, pieces)`.

- [ ] **Step 3: Run** `node --test tests/poc-zuerich-bridges.test.mjs tests/poc-zuerich-bridge-drive.test.mjs tests/poc-zuerich-bridge-steps.test.mjs` — all pass.

- [ ] **Step 4: Commit** `fix(poc): Zürich deck end without TLM joins its measured neighbour's height (#2055)`

### Task 3: Re-bake the committed tiles

**Files:** `poc/webgpu-zuerich/data/index.json`, `poc/webgpu-zuerich/data/tiles/5_11.json`

(Other `data/tiles/*.json` the tool reports as changed belong to this task too.)

- [ ] **Step 1:** Keep the old resolver for the tool: `git show HEAD:poc/webgpu-zuerich/js/zuerich-bridges.js > poc/webgpu-zuerich/js/zuerich-bridges.before.js` (delete it after Step 2; do not commit it). First read the header of `tools/rebridge-tiles.mjs` for the exact `--before-bridges` use.
- [ ] **Step 2:** Run under the memory cap, in the foreground:

```bash
systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 \
  node poc/webgpu-zuerich/tools/rebridge-tiles.mjs --data poc/webgpu-zuerich/data \
  --before-bridges poc/webgpu-zuerich/js/zuerich-bridges.before.js
git diff --stat -- poc/webgpu-zuerich/data
```

Expected: 137881933 among the changed pieces; only tiles holding changed decks plus `index.json` in the diff. If the tool needs `--tlm`, pass no changed-roads file, since no `tlm` changed. Any piece id outside the Brunau box that changes is the same defect elsewhere: list it in the README note (Task 4). Then `rm poc/webgpu-zuerich/js/zuerich-bridges.before.js`.

- [ ] **Step 3: Run** `node --test tests/poc-zuerich-brunau-joints.test.mjs tests/poc-zuerich-brunau-decks.test.mjs tests/poc-zuerich-bridges.test.mjs tests/poc-zuerich-bridge-drive.test.mjs tests/poc-zuerich-tile-cut.test.mjs` — all pass, including the Task 1 test.

- [ ] **Step 4: Commit** `fix(poc): Zürich Brunau deck joints meet at one height (#2055)`

### Task 4: Docs and changelog

**Files:** `poc/webgpu-zuerich/README.md`, `CHANGELOG.md`

- [ ] **Step 1:** In the README `## Bridges` section add two sentences: a measured deck whose first or last 4 m or more have no swissTLM3D axis takes the measured height of the deck it joins and ramps to its first measured sample (#2055); the Brunau joints are tested in `tests/poc-zuerich-brunau-joints.test.mjs`. Name any pieces outside the Brunau box the rebake changed.
- [ ] **Step 2:** CHANGELOG `[Unreleased]`, newest first: `` `<timestamp>` Zürich: the **Brunau ramps** meet the motorway decks at one height, no more **2 m edge** at the joint. ``
- [ ] **Step 3:** Run the full `node --test tests/` suite from the repo root in the foreground (generous timeout); all pass.
- [ ] **Step 4: Commit** `docs(poc): Brunau deck joints in README and changelog (#2055)`
