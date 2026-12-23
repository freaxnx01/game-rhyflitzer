# Ente rear fender tail Implementation Plan (#2362)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Ente's rear fenders end cleanly at the tail: no spike, no hole.

**Architecture:** The defect is in the model file: the simplifier in `tools/prepare-duck.mjs` deletes corners of the painted panels. Paint gets a tighter error and locked borders, the budget grows a little, and `assets/duck.glb` is rebuilt. No game code changes.

**Tech Stack:** Node 20+, `@gltf-transform/*` 4.5.1 and `meshoptimizer` 1.3.0 in a scratch folder, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-23-duck-fender-spike-design.md`

## Global Constraints

- The four npm packages go into a scratch folder only. This is the script's documented procedure and is approved for this issue. Never commit `node_modules`, a `package.json` change or a lock file.
- Never commit the script change without the rebuilt `assets/duck.glb`. If the install or the build fails, stop and report it.
- `duck.glb` stays at or under 40,000 triangles and 1 MiB.
- Do not touch `game.js`, `duck.js` or `assets/src/`.
- Do not start a browser: no Playwright, no local Chromium (AGENT-NOTES, "No SwiftShader").

## Review Focus

- A rebuild with the old settings: the paint count test must fail (pinned in Task 1).
- A rebuild that grows too much: the total count test must fail (pinned in Task 1).
- The script merged but the old GLB left in place: the paint count test must fail (pinned in Task 1).
- Wheels moved or resized by the rebuild: the script's log must show the values in Task 1, Step 4.

### Task 1: Rebuild the model with its paint panels intact

**Files:** `tests/duck.test.mjs`, `tools/prepare-duck.mjs`, `assets/duck.glb`, `assets/duck.LICENSE.md`

- [ ] **Step 1: Write the failing test.** Append to `tests/duck.test.mjs` (`glbJson` is already defined there):

```js
// #2362: the simplifier deleted corners of the single-face paint panels (holes behind the rear fenders, a spike at the tail). A count
// cannot see a hole, but every build that had them kept under 7,000 paint triangles; the clean one keeps 11,192.
test('DUCK_Paint_KeepsItsPanelsThroughSimplification', () => {
  const j = glbJson('assets/duck.glb'), prims = j.meshes.flatMap((m) => m.primitives);
  const count = (list) => list.reduce((n, p) => n + j.accessors[p.indices].count / 3, 0);
  const paint = count(prims.filter((p) => j.materials[p.material].extras?.paint === true));
  assert.ok(paint >= 10000, `paint triangles ${paint}`);
  assert.ok(count(prims) <= 38000, `triangles ${count(prims)}`);
});
```

- [ ] **Step 2: Run it.** `node --test tests/duck.test.mjs`. Expected: only the new test fails, with `paint triangles 6780`.

- [ ] **Step 3: Change `tools/prepare-duck.mjs`** in three places.

`TARGET_TRIS` (keep the comment at the end of the line):

```js
const TARGET_TRIS = { min: 34000, max: 37000, aim: 35500 }, MAX_TRIES = 6;
```

Directly above `const CREASE`:

```js
// #2362: the painted panels are single faces with open edges. At an error of 1 % of the car the simplifier deletes whole corners of them
// (the holes behind the rear fenders, the spike at the tail), so paint gets a ten times tighter error and keeps its edges
const PAINT_ERROR = 0.001, OTHER_ERROR = 0.01;
```

In `simplifyTo`, in place of the line `for (const p of m.listPrimitives()) simplifyPrimitive(...)`:

```js
      for (const p of m.listPrimitives()) {
        const paint = p.getMaterial().getExtras().paint === true;
        simplifyPrimitive(p, { simplifier: MeshoptSimplifier, ratio: r, error: paint ? PAINT_ERROR : OTHER_ERROR, lockBorder: paint });
      }
```

- [ ] **Step 4: Rebuild**, from the repo root. If the sandbox refuses a folder outside the repo, use `.worktrees/duckprep` (git-ignored) as `S` and delete it afterwards.

```bash
R=$PWD; S=$(mktemp -d)
npm i --no-audit --no-fund --prefix "$S" @gltf-transform/core@4.5.1 @gltf-transform/extensions@4.5.1 @gltf-transform/functions@4.5.1 meshoptimizer@1.3.0
cp tools/prepare-duck.mjs "$S/"
(cd "$S" && node prepare-duck.mjs "$R/assets/src/citroen_2cv.glb" "$S/out.glb") && cp "$S/out.glb" assets/duck.glb
sha256sum assets/duck.glb; rm -rf "$S"; git status --short
```

Expected in the log:

- `wrote ... triangles 36062 materials 13 body bounds [ -2.014, 0.09, -0.746 ] [ 1.828, 1.578, 0.746 ]`
- the four wheels at x ±1.2, y 0.316, z ±0.635 (front) and ±0.634 (rear), `r 0.316`

Expected sha256: `444a30bdc30b47a667b5f9099029df338f8408fabe1add7f4aa85a0a87180348`. If only the hash differs, the log values and the test decide. If the log values differ, stop and report. `git status` must list only this task's files.

- [ ] **Step 5: Update `assets/duck.LICENSE.md`.** The "Simplified" bullet becomes:

```markdown
- Simplified from 207,307 to 36,062 triangles with meshoptimizer; the wheels keep a larger share so they stay round, and the painted panels keep their open edges and a tighter tolerance so no corner is lost. Normals rebuilt, smooth below a 40° crease angle.
```

- [ ] **Step 6: Run the pure tests.** `node --test tests/*.test.mjs`. Expected: `tests/duck.test.mjs` all green, and no failure that `main` does not have.

- [ ] **Step 7: Commit** the four files: `fix(duck): the rear fenders end cleanly at the tail (#2362)`.

### Task 2: Changelog

**Files:** `CHANGELOG.md`

- [ ] **Step 1: Add the entry** at the top of the `### Fixed` list under `## [Unreleased]` (create that heading if it is missing). The time comes from `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `YYYY-MM-DD HH:MM` Die **Ente** ist hinten sauber: Die hinteren **Kotflügel** enden ohne Zacken und ohne Loch, auch aus der Nähe.
  - en: The **Tin Snail** is tidy at the back: its rear **fenders** end without a spike or a hole, even close up.
```

- [ ] **Step 2: Run** `node --test tests/*.test.mjs`. Expected: the same result as in Task 1, Step 6.

- [ ] **Step 3: Commit:** `docs(changelog): the Ente's rear fenders (#2362)`.
