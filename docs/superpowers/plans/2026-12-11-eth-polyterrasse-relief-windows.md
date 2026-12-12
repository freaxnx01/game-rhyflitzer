# ETH Polyterrasse relief windows Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The ribbed middle front of the ETH Hauptgebäude towards the Polyterrasse gets storey rows of windows like the rest of the building.

**Architecture:** `wallPanels` gets an optional `reliefDepth`: parallel planes facing the same way within that depth count as one plane, so the 1.2–1.4 m strips of a relief merge into one long panel that the existing ETH `storeys` rule lays out. The depth is a per-landmark style value (`relief`), set only for the ETH.

**Tech Stack:** Vanilla ES modules (no build), `node --test`, pytest + Playwright for the page.

**Spec:** `docs/superpowers/specs/2026-12-11-eth-polyterrasse-relief-windows-design.md`

## Global Constraints

- `wallPanels` without the new argument behaves exactly as today; every existing test in `tests/poc-zuerich-landmarks.test.mjs` stays green unchanged.
- Only `LANDMARK_STYLE['eth-hauptgebaeude']` gets `relief: 1.0`; no other landmark changes.
- No new dependencies, no change to the GLB, the facade shader or `zuerich-landmarks.js`.
- CHANGELOG entry under `[Unreleased]`, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`, 1–3 bold keywords, player-facing.

## Review Focus

- Two parallel walls within `reliefDepth` of each other but far apart along the plane (e.g. two wings) must stay two panels — pinned in Task 1.
- Back-to-back walls facing opposite ways (a thin wall's two sides) must not merge — pinned in Task 1 (facing check).
- The return faces between strips (sides of the pilasters) must not join the front panel — pinned in Task 1 (panel count by facing).
- A real regression to the plain front on the actual model — pinned by the raised `least` floor in Task 2.

---

### Task 1: Merge relief strips into one panel

**Files:** `poc/webgpu-zuerich/js/zuerich-landmark-plan.js`, `tests/poc-zuerich-landmarks.test.mjs`

**Interfaces:**
- Produces: `wallPanels(positions, kind, normal, groundAt, reliefDepth = 0)` — same return shape `{ panels, panelOf, along }`.
- Produces: `LANDMARK_STYLE['eth-hauptgebaeude'].relief === 1.0`; `landmarkGeometry` passes `style.relief ?? 0` as `reliefDepth`.

- [ ] **Step 1: Write the failing tests** (append after `wallPanels_RoofFaces_BelongToNoPanel`, reusing the file's `wallAt`, `panelsOf`, `classifyFaces`, `flatGround`)

```js
/** `wallAt` moved to the plane x = `x` (still facing +x). */
const wallAtX = (x, from, length, bottom, top) => wallAt(from, length, bottom, top).map((value, i) => (i % 3 === 0 ? x : value));
/** The side of a pilaster: a wall at z = `z` from x = 0 to x = `depth`, facing +z, y from `bottom` to `top`. */
const returnAt = (z, depth, bottom, top) => [0, bottom, z, depth, bottom, z, depth, top, z, 0, bottom, z, depth, top, z, 0, top, z];
/** A relief of `count` strips `width` m wide, every second one `depth` m further out, with the sides between them. */
const ribbedWall = (count, width, depth, bottom, top) => Array.from({ length: count }, (_, i) => [
  ...wallAtX(i % 2 ? depth : 0, -i * width, width, bottom, top),
  ...(i > 0 ? returnAt(-i * width, depth, bottom, top) : [])
]).flat();
const facingX = (panels) => panels.filter((wall) => wall.nx > 0.99);
const reliefPanels = (triangles, reliefDepth) => {
  const positions = new Float32Array(triangles);
  const faces = classifyFaces(positions);
  return wallPanels(positions, faces.kind, faces.normal, flatGround, reliefDepth).panels;
};

test('wallPanels_RibbedReliefWithoutDepth_IsAPanelPerStrip', () => {
  assert.equal(facingX(reliefPanels(ribbedWall(10, 1.3, 0.6, -3, 20))).length, 10);
});

test('wallPanels_RibbedReliefWithDepth_IsOneLongPanel', () => {
  const front = facingX(reliefPanels(ribbedWall(10, 1.3, 0.6, -3, 20), 1.0));
  assert.equal(front.length, 1);
  assert.ok(Math.abs(front[0].length - 13) < 0.01, String(front[0].length));
});

test('wallPanels_ParallelWallsFarApartAlong_StayTwoPanelsWithDepth', () => {
  const walls = [...wallAtX(0, 0, 6, -3, 20), ...wallAtX(0.6, -9, 6, -3, 20)];
  assert.equal(facingX(reliefPanels(walls, 1.0)).length, 2);
});

test('wallPanels_BackToBackWalls_DoNotMergeWithDepth', () => {
  const back = wallAtX(-0.5, 0, 6, -3, 20);
  const turned = [];
  for (let at = 0; at < back.length; at += 9) turned.push(...back.slice(at + 3, at + 6), ...back.slice(at, at + 3), ...back.slice(at + 6, at + 9));
  assert.equal(reliefPanels([...wallAtX(0, 0, 6, -3, 20), ...turned], 1.0).length, 2);
});

test('landmarkGeometry_EthRibbedFront_GetsWindows', () => {
  assert.equal(LANDMARK_STYLE['eth-hauptgebaeude'].relief, 1.0);
  const built = landmarkGeometry(new Float32Array(ribbedWall(10, 1.3, 0.6, -3, 20)), 'eth-hauptgebaeude', flatGround);
  assert.ok(built.openings > 0, String(built.openings));
});
```

- [ ] **Step 2: Run to verify the new ones fail**

Run: `node --test tests/poc-zuerich-landmarks.test.mjs`
Expected: `wallPanels_RibbedReliefWithDepth_IsOneLongPanel` FAILS (10 panels) and `landmarkGeometry_EthRibbedFront_GetsWindows` FAILS (`relief` undefined). The other three already pass today (they guard against over-merging) and must keep passing.

- [ ] **Step 3: Implement**

In `wallPanels`: add parameter `reliefDepth = 0`; the plane lookup's offset tolerance becomes `const samePlane = Math.max(SAME_PLANE, reliefDepth);` (computed once, used in place of `SAME_PLANE` in the `planes.find`). Update the JSDoc: "`reliefDepth`: parallel planes this close count as one (a relief of strips is one wall)". In `LANDMARK_STYLE['eth-hauptgebaeude']` add `relief: 1.0` with a comment: the middle block to the Polyterrasse is a relief of 1.2–1.4 m strips in the model (#1636). In `landmarkGeometry` call `wallPanels(positions, faces.kind, faces.normal, groundAt, style.relief ?? 0)`. Document `relief` in the `LANDMARK_STYLE` JSDoc.

- [ ] **Step 4: Run the whole file**

Run: `node --test tests/poc-zuerich-landmarks.test.mjs`
Expected: all tests pass, including every pre-existing one.

- [ ] **Step 5: Commit**

```bash
git add poc/webgpu-zuerich/js/zuerich-landmark-plan.js tests/poc-zuerich-landmarks.test.mjs
git commit -m "fix(poc): lay out the ETH relief front to the Polyterrasse as one wall (#1636)"
```

### Task 2: Pin the real model, docs, changelog

**Files:** `tests/test_poc_webgpu_zuerich.py`, `poc/webgpu-zuerich/README.md`, `CHANGELOG.md`

**Interfaces:**
- Consumes: Task 1's `relief` on the ETH style; `window.__poc.landmarks.state()['eth-hauptgebaeude'].openings` (existing).

- [ ] **Step 1: Measure the ETH openings before and after**

Serve the repo (`python3 -m http.server 8000`) and, with Playwright, open the PoC page as `open_rendered_page` does in `tests/test_poc_webgpu_zuerich.py`, wait for `LANDMARKS_SETTLED`, read `window.__poc.landmarks.state()['eth-hauptgebaeude'].openings`. Do it once on `git stash`-ed / `main` code (old) and once with Task 1 (new). Expected: new > old. If new − old is small (under ~40, i.e. the middle block did not merge), the strips lie deeper than 1.0 m apart: print the facing-+Polyterrasse panels' `d` values from the browser and raise `relief` to just over the measured strip depth (keep it under 2 m), re-run Task 1's tests.

- [ ] **Step 2: Raise the floor in the browser test**

In `test_landmark_models_stand_in_the_world_and_their_osm_buildings_are_not_drawn`, add to the `least` dict `"eth-hauptgebaeude": (500, 11, <floor>)` where `<floor>` = old + (new − old) // 2, with a comment `# #1636: the relief front to the Polyterrasse has windows (measured old -> new)` carrying the two measured numbers.

- [ ] **Step 3: Run the landmark browser tests**

Run: `pytest tests/test_poc_webgpu_zuerich.py -k landmark -v` (foreground, generous timeout)
Expected: PASS. On `main` code the same test would fail on the new floor.

- [ ] **Step 4: Look at it**

Screenshot the ETH from the Polyterrasse (jump via <kbd>J</kbd> → "ETH Hauptgebäude" or position the camera west of the building looking east) and confirm the middle block shows rows of arched windows. Attach the screenshot path in the PR body.

- [ ] **Step 5: Docs and changelog**

`poc/webgpu-zuerich/README.md` "Known gaps": replace "The middle block of the ETH towards the Polyterrasse is a relief of 1.2 m strips in the model and stays plain." with "The middle block of the ETH towards the Polyterrasse is a relief of 1.2 m strips in the model; it is laid out as one wall, so a window can fall on a pilaster." `CHANGELOG.md` under `## [Unreleased]` → `### Fixed` (create the subsection if missing), newest first:
`- \`<TZ=Europe/Zurich date '+%F %H:%M'>\` **Zürich PoC**: the **ETH main building** now has **windows** on its middle front towards the Polyterrasse too.`

- [ ] **Step 6: Commit**

```bash
git add tests/test_poc_webgpu_zuerich.py poc/webgpu-zuerich/README.md CHANGELOG.md
git commit -m "test(poc): pin the ETH Polyterrasse windows; docs and changelog (#1636)"
```
