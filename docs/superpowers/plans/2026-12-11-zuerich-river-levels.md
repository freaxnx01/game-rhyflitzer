# Zürich PoC: a falling river keeps its level where it falls — implementation plan (#1865)

**Goal:** the Limmat in the Altstadt is drawn at its own level (~13.7, like the lake), not at the 11.235 median of the whole river down to Werdhölzli, so the bank no longer pokes through at x 30 z 216.

**Architecture:** `levelWaterBodies` in `poc/webgpu-zuerich/js/zuerich-water.js` groups touching same-named pieces only while their level lies within `LEVEL_STEP` (0.75 m) of the group's seed piece. Pure function, node-tested. The live tiles change after a maintainer re-tile (Task 3).

**Spec:** `docs/superpowers/specs/2026-12-11-zuerich-river-levels-design.md` (numbers and cause).

**Global constraints:** dispatch after #1589 (both edit `tests/poc-zuerich-water.test.mjs`); no new packages; do not touch `poc/webgpu-zuerich/data/` (Task 3 regenerates it); the existing #1511 tests (`levelWaterBodies_*`, `realSlice_theLimmatHasOneLevelFromTheLakeToTheEdge`) must stay green unchanged.

### Task 1: Level only pieces within one step of each other
**Files:** `poc/webgpu-zuerich/js/zuerich-water.js`, `tests/poc-zuerich-water.test.mjs`

- [ ] **Step 1: Write the failing tests** after the existing `levelWaterBodies_*` tests (the file's `square` helper):

```js
test('levelWaterBodies_aRiverThatFalls_isLevelledOnlyWithinOneStep', () => {
  // #1865: the live Limmat falls from the lake (13.7) to Werdhölzli; one median for all 22 pieces (11.235) drew the
  // Altstadt reach 2.5 m under its surface and the bank poked through at x 30 z 216
  const bodies = levelWaterBodies([
    { name: 'Limmat', level: 13.7, rings: [square(0, 0, 10, 10)] },
    { name: 'Limmat', level: 13.6, rings: [square(10, 0, 20, 10)] },
    { name: 'Limmat', level: 13.5, rings: [square(20, 0, 30, 10)] },
    { name: 'Limmat', level: 11.0, rings: [square(30, 0, 40, 10)] },
    { name: 'Limmat', level: 10.9, rings: [square(40, 0, 50, 10)] },
    { name: 'Limmat', level: 10.8, rings: [square(50, 0, 60, 10)] }
  ]);
  assert.deepEqual(bodies.map((b) => b.level), [13.6, 13.6, 13.6, 10.9, 10.9, 10.9]);
});

test('levelWaterBodies_aSlowFall_doesNotChainPastOneStep', () => {
  // pieces 0.4 m apart each: linking neighbours alone would chain them all into one level again
  const bodies = levelWaterBodies([0, 1, 2, 3, 4].map((k) => ({ name: 'Sihl', level: 10 - 0.4 * k, rings: [square(10 * k, 0, 10 * k + 10, 10)] })));
  const levels = bodies.map((b) => b.level);
  assert.equal(new Set(levels.slice(0, 2)).size, 1, levels.join(', '));
  assert.ok(Math.max(...levels) - Math.min(...levels) > 0.75, levels.join(', '));
  bodies.forEach((b, k) => assert.ok(Math.abs(b.level - (10 - 0.4 * k)) <= 0.75, `${k}: ${b.level}`));
});
```

- [ ] **Step 2: Run** `node --test tests/poc-zuerich-water.test.mjs` — the two new tests fail (all pieces get one median).
- [ ] **Step 3: Implement** in `zuerich-water.js`:
  - `const LEVEL_STEP = 0.75;   // m: touching pieces of one water further apart than this from the group's first piece keep their own level (#1865)`
  - `touchingGroups(items)` adds piece `j` to the group seeded by `i` only if additionally `Math.abs(items[j].body.level - items[i].body.level) <= LEVEL_STEP`. Seeds stay in input order (deterministic). Keep the function small; no other behaviour change.
  - Update the `levelWaterBodies` doc comment: one level per flat reach, a step where the river falls more than `LEVEL_STEP` (as the game draws each chunk at its own level, `game.js:1127`).
- [ ] **Step 4: Run** `node --test tests/poc-zuerich-water.test.mjs` (green, the #1511 tests unchanged), then `node --test tests/*.test.mjs`. If a tile-cut or patrol test changes because a fixture piece now keeps its own level, read why; update an expectation only when it follows from this rule, with a comment citing #1865; otherwise stop and report.
- [ ] **Step 5: Commit** `fix(poc): Zürich rivers are levelled only where they are flat (#1865)`.

### Task 2: Docs and changelog
**Files:** `poc/webgpu-zuerich/README.md`, `CHANGELOG.md`

- [ ] README `## Water`: replace "touching pieces of one named water share the median level, so the river has no steps" with: touching pieces of one named water within 0.75 m of each other share their median level, so a flat reach has no steps; where a river falls more (the Limmat below the Letten, the Sihl) it steps there instead of lying metres off its banks (#1865).
- [ ] CHANGELOG `[Unreleased]` (timestamp `TZ=Europe/Zurich date '+%F %H:%M'`): `` - `<ts>` Zürich PoC: the **Limmat** in the Altstadt lies at its real **level** again, the bank no longer pokes through (after the next re-tile). ``
- [ ] Commit `docs(poc): river levels per flat reach (#1865)`.

### Task 3: Maintainer re-tile (after merge, outside the pipeline)
**Files:** none (maintainer step on agent-jobs after merge; the pipeline cannot run it)

- [ ] On `agent-jobs`, with `build/world.json` of the frame (rebuilt for #1589 if that is merged first), run the README `tools/tile-world.mjs ...` line under `systemd-run --user --scope -p MemoryMax=2G -p MemorySwapMax=0`; commit `poc/webgpu-zuerich/data/` in a follow-up PR.
- [ ] Verify with the GPU browser: `__poc.waterAt(30, 216).water` is within 0.5 m of the Zürichsee level in `global.json` (13.72) and `ground` lies under it; the patrol (`P`, around x 30 z 216) no longer reports "Gelände im Wasser" there; Limmat pieces in `global.json` show more than one level.
