# Seilergraben arch at Central (#2635) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The free-standing 10 m cutting at Seilergraben is gone from the bake, and the patrol reports any cutting like it.

**Architecture:** One rule, `standsFree(cutting)`, in `zuerich-cuttings.js`. `buildCuttings` drops what it matches, the patrol's `checkWallFree` reports it. `data/cuttings.json` is re-baked.

**Tech Stack:** Vanilla ES modules, `node --test`. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-24-zuerich-seilergraben-arch-design.md`

## Global Constraints

- `CUTTING.freeRatio` is `0.4`; the rule needs **both** ends free and compares with `>`.
- Drop after `joinCuttings`, before naming and `fadeIn`.
- The re-bake removes exactly one cutting, `576802235:1:0`, and changes no other byte of any cutting. If the diff shows more, stop and say so.
- Do not suppress the new `wallMissing` finding at (138.9, -560.1). Do not edit `version.js`.
- Browser tests do not run in the pipeline; run the node tests only.

## Review Focus

- A short, tall piece that belongs to a longer street chain: it must join first and be kept (Task 1, joined-chain test).
- A short, tall wall that stops against a house or tunnel: it must be kept (Task 1, dead-end test).
- A cutting without `free` (hand-made in tests, old data): `standsFree` answers false and does not throw (Task 1).

---

### Task 1: The rule and the re-bake

**Files:** `poc/webgpu-zuerich/js/zuerich-cuttings.js`, `poc/webgpu-zuerich/data/cuttings.json`, `tests/fixtures/poc-zuerich/seilergraben-cutting-before.json`, `tests/poc-zuerich-cuttings.test.mjs`, `tests/poc-zuerich-cuttings-data.test.mjs`, `tests/poc-zuerich-weinberg-cutting.test.mjs`

- Modify: `poc/webgpu-zuerich/js/zuerich-cuttings.js`
- Modify: `poc/webgpu-zuerich/data/cuttings.json`
- Create: `tests/fixtures/poc-zuerich/seilergraben-cutting-before.json`
- Modify: `tests/poc-zuerich-cuttings.test.mjs`
- Modify: `tests/poc-zuerich-cuttings-data.test.mjs`
- Modify: `tests/poc-zuerich-weinberg-cutting.test.mjs`

**Interfaces:**
- Produces: `CUTTING.freeRatio: number`; `standsFree(cutting: { pts: [x, z, floor, top][], free?: [boolean, boolean] }): boolean`, exported from `zuerich-cuttings.js`; the fixture `{ format: 'CUT1', cuttings: [<576802235:1:0>] }` for Task 2.

- [ ] **Step 1: Save the fixture before anything is re-baked**

```bash
node -e "
const fs = require('fs');
const { format, cuttings } = JSON.parse(fs.readFileSync('poc/webgpu-zuerich/data/cuttings.json', 'utf8'));
const kept = cuttings.filter((c) => c.id === '576802235:1:0');
if (kept.length !== 1) throw new Error('cutting not found');
fs.writeFileSync('tests/fixtures/poc-zuerich/seilergraben-cutting-before.json', JSON.stringify({ format, cuttings: kept }, null, 1) + '\n');"
```

- [ ] **Step 2: Write the failing tests**

In `tests/poc-zuerich-cuttings.test.mjs`, add `standsFree` to the import from `zuerich-cuttings.js` and add after `buildCuttings_shortRun_dropped`:

```js
// #2635: a bank `height` m tall from x 44 to `to`, on side 1 of the 200 m road
const tallBank = (height, to) => (x, z) => (z <= 6 || x < 44 || x > to ? 0 : height);

test('buildCuttings_tallShortRunWithTwoFreeEnds_dropped', () => {
  // 12 m of wall over a 28 m run (0.429) stands free like an arch: the Seilergraben case, 10.5 m over 22 m
  assert.deepEqual(bankOver(tallBank(12, 62)), []);
});

test('buildCuttings_lowerOrLongerRun_kept', () => {
  assert.equal(bankOver(tallBank(9, 62)).length, 1);    // 9 m over 28 m: 0.321
  assert.equal(bankOver(tallBank(12, 90)).length, 1);   // 12 m over 56 m: 0.214
});

test('buildCuttings_tallShortRunWithADeadEnd_kept', () => {
  const stub = { at: (x) => (x >= 62 ? { floor: 0 } : null), portals: [] };
  const cuttings = bankOver(tallBank(12, 60), { tunnels: stub });
  assert.deepEqual(cuttings.map((c) => c.free), [[true, false]]);
});

test('buildCuttings_tallShortPieceOfAChain_joinsBeforeTheRule', () => {
  // the way changes at x 66: the 22 m piece before it is part of one long wall, so the rule sees the joined 68 m
  const roads = [ROAD(1, [[0, 0], [66, 0]]), ROAD(2, [[66, 0], [200, 0]])];
  const cuttings = buildCuttings({ roads, buildings: [], heightAt: tallBank(12, 110) });
  assert.equal(cuttings.length, 1);
  assert.ok(spanOf(cuttings[0])[0] < 50 && spanOf(cuttings[0])[1] > 100, JSON.stringify(spanOf(cuttings[0])));
});

test('standsFree_withoutFreeEnds_isFalse', () => {
  const pts = [[0, 0, 0, 12], [2, 0, 0, 12]];
  assert.equal(standsFree({ pts, free: [true, true] }), true);
  assert.equal(standsFree({ pts, free: [true, false] }), false);
  assert.equal(standsFree({ pts }), false);
});
```

In `tests/poc-zuerich-cuttings-data.test.mjs`, add:

```js
// #2635: 22 m of Seilergraben, 10.5 m tall with both ends free, stood as an arch at Central (0.479; the next is 0.379)
test('cuttingsData_seilergrabenArch_isGone', () => {
  assert.deepEqual(committed.cuttings.filter((c) => c.road === 576802235), []);
  assert.deepEqual(committed.cuttings.filter(standsFree), []);
});
```

and add `standsFree` to its import from `zuerich-cuttings.js`.

- [ ] **Step 3: Run them red**

Run: `node --test tests/poc-zuerich-cuttings.test.mjs tests/poc-zuerich-cuttings-data.test.mjs`
Expected: FAIL, `standsFree` is not exported.

- [ ] **Step 4: Implement `standsFree` and the drop in `zuerich-cuttings.js`**

Add `freeRatio: 0.4` to `CUTTING` with a one-line comment. `standsFree` compares the highest `top - floor` with `CUTTING.freeRatio` times the summed plan distance between neighbouring `pts`. In `buildCuttings`, filter the result of `joinCuttings` with it, before the second sort, and name the rule and #2635 in the function's doc comment.

- [ ] **Step 5: Re-bake and check the diff**

```bash
node poc/webgpu-zuerich/tools/cuttings.mjs
git show HEAD:poc/webgpu-zuerich/data/cuttings.json > /tmp/cuttings-before.json
node -e "
const read = (f) => new Map(JSON.parse(require('fs').readFileSync(f, 'utf8')).cuttings.map((c) => [c.id, JSON.stringify(c)]));
const [a, b] = [read('/tmp/cuttings-before.json'), read('poc/webgpu-zuerich/data/cuttings.json')];
console.log('gone', [...a.keys()].filter((k) => !b.has(k)), 'new', [...b.keys()].filter((k) => !a.has(k)), 'changed', [...b.keys()].filter((k) => a.has(k) && a.get(k) !== b.get(k)));"
rm /tmp/cuttings-before.json
```

Expected: `666 cuttings, 29025 m of wall`, then `gone [ '576802235:1:0' ] new [] changed []`.

- [ ] **Step 6: Move the two pins whose subject is gone**

These are the only existing assertions that change.

- `cuttingsData_everyCuttingEnd_givesNoFindingExceptTheShortQuarterFades`: `findings.length` is `20` instead of `22` (the arch's two ends). Update the number in the comment above it and add `#2635: the Seilergraben arch and its two ends are gone`.
- `weinberg_theFiveKinds_areQuietOnTheNewBake`: replace the `walls.length >= 2` assertion with

```js
  // the Weinbergstrasse wall alone: #2635 dropped the free-standing Seilergraben arch beside it
  assert.deepEqual(walls.map((w) => w.id), ['4687956:1:0']);
```

- [ ] **Step 7: Run green**

Run: `node --test tests/poc-zuerich-cutting*.test.mjs tests/poc-zuerich-weinberg-cutting.test.mjs tests/poc-zuerich-milchbuck-cutting.test.mjs`
Expected: PASS, 0 fail.

- [ ] **Step 8: Commit and push**

```bash
git add poc/webgpu-zuerich/js/zuerich-cuttings.js poc/webgpu-zuerich/data/cuttings.json tests/
git commit -m "fix(poc): drop the free-standing Seilergraben cutting (#2635)"
git push -u origin HEAD
```

### Task 2: The patrol reports it, docs

**Files:** `poc/webgpu-zuerich/js/zuerich-patrol-checks.js`, `tests/poc-zuerich-patrol-checks.test.mjs`, `poc/webgpu-zuerich/README.md`, `poc/webgpu-zuerich/CHANGELOG.md`

- Modify: `poc/webgpu-zuerich/js/zuerich-patrol-checks.js`
- Modify: `tests/poc-zuerich-patrol-checks.test.mjs`
- Modify: `poc/webgpu-zuerich/README.md`
- Modify: `poc/webgpu-zuerich/CHANGELOG.md`

**Interfaces:**
- Consumes: `standsFree(cutting)` and `tests/fixtures/poc-zuerich/seilergraben-cutting-before.json` from Task 1.
- Produces: `checkWallFree(cutting)` keeps its signature and finding shape (`kind`, `id`, `x`, `z`, `value`, `text`).

- [ ] **Step 1: Write the failing test**

In `tests/poc-zuerich-patrol-checks.test.mjs`, after `checkWallFree_seilergrabenTriangle_flagsTheSpike`:

```js
test('checkWallFree_seilergrabenArch_flagsTheRatio', () => {
  // #2635: after #2621 the same wall had a plateau, so the spike rule passed it: 10.5 m tall over 22 m, both ends free
  const { cuttings: [arch] } = JSON.parse(fs.readFileSync(new URL('./fixtures/poc-zuerich/seilergraben-cutting-before.json', import.meta.url), 'utf8'));
  const finding = checkWallFree(arch);
  assert.equal(finding?.kind, 'wallFree');
  assert.ok(finding.value > 10 && finding.value < 11, `peak ${finding.value}`);
  assert.match(finding.text, /steht frei: 10[.,]5 m hoch auf 22[.,]0 m Länge/);
  assert.equal(checkWallFree({ ...arch, free: [true, false] }), null, 'a dead end leans on something');
});
```

- [ ] **Step 2: Run it red**

Run: `node --test --test-name-pattern=checkWallFree tests/poc-zuerich-patrol-checks.test.mjs`
Expected: FAIL, `finding` is null.

- [ ] **Step 3: Implement**

Import `standsFree` from `./zuerich-cuttings.js`. `checkWallFree` returns null only when the plateau is `WALL_PLATEAU` or more **and** `standsFree(cutting)` is false. The 6 m peak guard stays first. For a plateau under `WALL_PLATEAU` the text stays as it is; otherwise it is `Mauer steht frei: ${m1(peak)} m hoch auf ${m1(length)} m Länge`, with `length` the plan length of the whole cutting. Extend the function's comment with the ratio rule and #2635.

- [ ] **Step 4: README**

- "Street cuttings", at the end of the paragraph that starts "A road side is a cutting where the **bank**": one sentence saying that a cutting with both ends free whose wall is taller than 0.4 of its length is dropped (`CUTTING.freeRatio`, #2635), because it stands as an arch in front of the bank.
- Kinds table, row "Mauer steht frei": add the ratio case (both ends free and peak over 0.4 of the length, #2635) to the measure and the threshold.
- "Planned kinds" table: delete its "Mauer steht frei" row, which is implemented.
- "Measured over the new frame": `667 cuttings` becomes `666 cuttings`.

- [ ] **Step 5: Changelog**

First entry under `## [Unreleased]` → `### Fixed` in `poc/webgpu-zuerich/CHANGELOG.md`, with the time from `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `<time>` Am **Central** steht beim **Seilergraben** kein grauer **Mauerbogen** mehr frei vor dem Hang: Kurze, sehr hohe Mauerstücke ohne Anschluss fallen weg, und die **Patrouille** meldet sie.
  - en: At **Central** no grey **wall arch** stands free in front of the slope by the **Seilergraben** any more: short, very tall pieces of wall that join nothing are dropped, and the **patrol** reports them.
```

- [ ] **Step 6: Run all Zürich node tests**

Run: `node --test tests/poc-zuerich-*.test.mjs`
Expected: 0 fail.

- [ ] **Step 7: Commit and push**

```bash
git add poc/webgpu-zuerich tests/poc-zuerich-patrol-checks.test.mjs
git commit -m "feat(poc): patrol reports a wall too tall for its length (#2635)"
git push
```

- [ ] **Step 8: Say in the PR body what is left for a person**

The GPU view is not run in the pipeline. Reviewer: open `?webgl=1&at=124.5,-583.2,-1.047`, then `__poc.lookFrom({x:110,y:40,z:-520},{x:137,y:22,z:-552})`. Expected: a plain bank at the corner, no arch and no pit. Also state that "Stützmauer fehlt" now reports (138.9, -560.1) on purpose.
