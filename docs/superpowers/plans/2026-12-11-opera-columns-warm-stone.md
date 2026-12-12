# Opera columns and warm landmark stone Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Zürich PoC's Opernhaus gets painted columns (between its front arches, and as a colonnade on its narrow tall faces), and every stone landmark's wall and frame colour is pulled towards warm sandstone and capped in brightness.

**Architecture:** Pure layout and colour work in `poc/webgpu-zuerich/js/zuerich-landmark-plan.js` (node-testable): a `warmStone` transform and two new layout values, `columns` and `loggia`, carried to the GPU in the free attribute slots `dShape.w` and `dFrame.w`. The facade shader in `zuerich-facades.js` paints the shaft from those two values, only for the landmark material.

**Tech Stack:** vanilla ES modules, three.js TSL node materials (WebGPU), `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-11-opera-columns-warm-stone-design.md`

## Global Constraints

- No new geometry, no new mesh, no new attribute buffer: `WALL_BUFFERS.landmark` in `zuerich-building-plan.js` stays as it is.
- `STONE_MAX_LUMINANCE = 0.40` (walls), `FRAME_MAX_LUMINANCE = 0.50` (frames), linear Rec. 709 luminance (`0.2126 r + 0.7152 g + 0.0722 b`).
- Chromaticity blend towards `SANDSTONE` (`0xb0957a`): 35 %.
- Glass landmarks (`LANDMARK_STYLE[id].glass`: `prime-tower`, `mobimo-tower`) and every roof/spire colour stay unchanged.
- `LANDMARK_LOOK` hex values stay the authored ones; the tone lives only in `warmStone`.
- The ordinary houses' facade materials (`createFacadeMaterial`) must not change: the column term runs only when the look passes `columns`.
- Opera values: front `storeys` rule `columns: 0.7`; new rule `{ kind: 'column', when: { minLength: 0.7, maxLength: 2.2, minHeight: 8 }, width: 0.62 }` between the front rule and the all-walls rule.
- Tests follow `MethodName_StateUnderTest_ExpectedBehavior`; run `node --test tests/poc-zuerich-landmarks.test.mjs`.
- CHANGELOG entry under `[Unreleased]`, timestamp via `TZ=Europe/Zurich date '+%F %H:%M'`, 1–3 bold keywords, written for the player.

## Review Focus

- A panel shorter than 0.7 m (turret rings, slivers) must stay plain — no column noise. Test in Task 2.
- A narrow panel that is short in height (< 8 m clear) must not become a column. Test in Task 2.
- A dark wall already under the cap (e.g. `landesmuseum 0x94836f`) keeps its luminance; only its hue warms. Test in Task 1.
- Glass towers keep their exact spandrel colour. Test in Task 1.
- Landmarks other than the opera get `columns: 0` and `loggia: 0` on every vertex (no stray shafts). Test in Task 2.

---

### Task 1: `warmStone` and the warm stone in `landmarkGeometry`

**Files:** `poc/webgpu-zuerich/js/zuerich-landmark-plan.js`, `tests/poc-zuerich-landmarks.test.mjs`

**Interfaces:**
- Produces: `export function warmStone(hex: number, maxLuminance: number): number` (sRGB hex in, sRGB hex out); `export const STONE_MAX_LUMINANCE = 0.40`, `export const FRAME_MAX_LUMINANCE = 0.50`; a test helper `luminanceOf(hex)` local to the test file (Rec. 709 on `hexToLinearRgb`).

- [ ] **Step 1: Write the failing tests** (add `warmStone`, `STONE_MAX_LUMINANCE`, `FRAME_MAX_LUMINANCE`, `hexToLinearRgb` to the import)

```js
const luminanceOf = (hex) => { const [r, g, b] = hexToLinearRgb(hex); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };

test('warmStone_PaleOperaStone_IsCappedAndWarm', () => {
  const out = warmStone(0xc2b59c, STONE_MAX_LUMINANCE);
  assert.ok(luminanceOf(out) <= STONE_MAX_LUMINANCE + 0.005, luminanceOf(out).toFixed(3));
  assert.ok(luminanceOf(out) >= 0.36, 'not darkened past the cap');
  const [r, g, b] = hexToLinearRgb(out);
  assert.ok(r > g && g > b, out.toString(16));
  assert.ok(b / r < hexToLinearRgb(0xc2b59c)[2] / hexToLinearRgb(0xc2b59c)[0], 'warmer than before');
});

test('warmStone_DarkStoneUnderTheCap_KeepsItsLuminance', () => {
  const out = warmStone(0x94836f, STONE_MAX_LUMINANCE);
  assert.ok(Math.abs(luminanceOf(out) - luminanceOf(0x94836f)) < 0.01);
});

test('warmStone_Sandstone_StaysSandstone', () => {
  const out = warmStone(0xb0957a, STONE_MAX_LUMINANCE);
  for (const shift of [16, 8, 0]) assert.ok(Math.abs(((out >> shift) & 255) - ((0xb0957a >> shift) & 255)) <= 2);
});

test('landmarkGeometry_EveryStoneLandmark_HasWarmCappedWallsAndFrames', () => {
  for (const id of Object.keys(LANDMARK_LOOK)) {
    if (LANDMARK_STYLE[id]?.glass) continue;
    const built = landmarkGeometry(new Float32Array(wallAt(0, 12, -3, 20)), id, flatGround);
    const [r, g, b] = built.walls.dPlaster.array.slice(0, 3);
    assert.ok(0.2126 * r + 0.7152 * g + 0.0722 * b <= STONE_MAX_LUMINANCE + 0.005, id);
    assert.ok(r >= g && g >= b, id);
    const [fr, fg, fb] = built.walls.dFrame.array.slice(0, 3);
    assert.ok(0.2126 * fr + 0.7152 * fg + 0.0722 * fb <= FRAME_MAX_LUMINANCE + 0.005, id);
  }
});

test('landmarkGeometry_GlassTower_KeepsItsSpandrelColour', () => {
  const built = landmarkGeometry(new Float32Array(wallAt(0, 30, -3, 120)), 'prime-tower', flatGround);
  assert.deepEqual([...built.walls.dPlaster.array.slice(0, 3)].map((v) => v.toFixed(5)), hexToLinearRgb(LANDMARK_LOOK['prime-tower'].wall).map((v) => v.toFixed(5)));
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `node --test tests/poc-zuerich-landmarks.test.mjs`
Expected: FAIL — `warmStone` is not exported.

- [ ] **Step 3: Implement `warmStone(hex, maxLuminance)`**

In linear RGB: luminance `L` of the input; chromaticity = rgb / L (guard L = 0 → return hex); blend 35 % towards `SANDSTONE`'s chromaticity; rescale to `min(L, maxLuminance)`; clamp channels to [0, 1]; back to sRGB hex (add the inverse of the file's `toLinear`). In `landmarkGeometry`, unless `style.glass`, colour the walls with `warmStone(look.wall, STONE_MAX_LUMINANCE)` and the frame with `warmStone(style.frame ?? look.wall, FRAME_MAX_LUMINANCE)`; roofs and spires untouched.

- [ ] **Step 4: Run to verify they pass**

Run: `node --test tests/poc-zuerich-landmarks.test.mjs`
Expected: PASS, all tests in the file.

- [ ] **Step 5: Commit** — `feat(poc): warm sandstone tone for the Zürich landmarks (#1653)`

### Task 2: Column layout — `columns` on storeys rules, the `column` rule kind, the opera rules

**Files:** `poc/webgpu-zuerich/js/zuerich-landmark-plan.js`, `tests/poc-zuerich-landmarks.test.mjs`

**Interfaces:**
- Consumes: `panelOpenings(panel, style, datum)`, `landmarkGeometry(raw, id, groundAt)` (existing).
- Produces: every layout returned by `panelOpenings` has `columns: number` (m, 0 = none) and `loggia: 0 | 1`; `landmarkGeometry` writes `dShape.w = columns`, `dFrame.w = loggia` per wall vertex. Task 3 reads these attribute slots.

- [ ] **Step 1: Write the failing tests** (the opera style is `notched`, so test panels carry `usualTop`/`usualBottom`)

```js
const operaPanel = (length, top, extra = {}) => panel(length, top, { usualTop: top, usualBottom: -5, ...extra });

test('panelOpenings_OperaFront_PutsColumnsBetweenTheArches', () => {
  const layout = panelOpenings(operaPanel(18.6, 31, { nx: -0.46, nz: -0.89 }), LANDMARK_STYLE.opernhaus, 0);
  assert.equal(layout.columns, 0.7);
  assert.equal(layout.loggia, 0);
  assert.equal(layout.shape, OPENING.arch);
  assert.ok(layout.openings > 0);
});

test('panelOpenings_OperaNarrowTallPanel_IsOneColumnInALoggia', () => {
  const layout = panelOpenings(operaPanel(1.42, 31), LANDMARK_STYLE.opernhaus, 0);
  assert.equal(layout.loggia, 1);
  assert.ok(Math.abs(layout.columns - 0.62 * 1.42) < 1e-6);
  assert.ok(Math.abs(layout.bayWidth - 1.42) < 1e-6);
  assert.equal(layout.openings, 0);
});

test('panelOpenings_OperaSliverOrLowNarrowPanel_StaysPlain', () => {
  for (const p of [operaPanel(0.2, 31), operaPanel(1.2, 6)]) {
    const layout = panelOpenings(p, LANDMARK_STYLE.opernhaus, 0);
    assert.equal(layout.columns, 0, JSON.stringify(p));
    assert.equal(layout.loggia, 0);
  }
});

test('landmarkGeometry_OperaAndOtherLandmark_CarryColumnsInTheFreeSlots', () => {
  const opera = landmarkGeometry(new Float32Array(wallAt(0, 1.4, -3, 20)), 'opernhaus', flatGround);
  assert.ok(opera.walls.dShape.array[3] > 0);
  assert.equal(opera.walls.dFrame.array[3], 1);
  const eth = landmarkGeometry(new Float32Array(wallAt(0, 12, -3, 20)), 'eth-hauptgebaeude', flatGround);
  assert.ok([...eth.walls.dShape.array].every((v, i) => i % 4 !== 3 || v === 0));
  assert.ok([...eth.walls.dFrame.array].every((v, i) => i % 4 !== 3 || v === 0));
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `node --test tests/poc-zuerich-landmarks.test.mjs`
Expected: FAIL — `layout.columns` is undefined.

- [ ] **Step 3: Implement**

`NO_OPENINGS` gains `columns: 0, loggia: 0`. A `storeys` rule's `columns` (default 0) goes into its layout (both the arcade and the normal return). New kind `column` in `panelOpenings`, handled right after the rule is found (before `bayWidthFor`): returns `{ ...plain, bayWidth: panel.length, columns: rule.width * panel.length, loggia: 1, openings: 0 }` (origin `panel.ground`, `wallTop` as `plain`). Update the opera's `LANDMARK_STYLE` rules per Global Constraints and its comment; extend the `LANDMARK_STYLE` doc comment with `columns` and `column { width }`. In `landmarkGeometry` write `layout.columns` into `dShape`'s 4th and `layout.loggia` into `dFrame`'s 4th component.

- [ ] **Step 4: Run to verify they pass**

Run: `node --test tests/poc-zuerich-landmarks.test.mjs`
Expected: PASS, all tests in the file.

- [ ] **Step 5: Commit** — `feat(poc): column layout for the opera's front and narrow faces (#1653)`

### Task 3: Paint the columns in the landmark facade shader

**Files:** `poc/webgpu-zuerich/js/zuerich-facades.js`, `tests/poc-zuerich-landmarks.test.mjs`, `CHANGELOG.md`

**Interfaces:**
- Consumes: `dShape.w` = shaft width (m), `dFrame.w` = loggia flag (Task 2).
- Produces: `facadeNodes(look)` accepts optional `look.columns` / `look.loggia` (nodes); `createLandmarkFacadeMaterial` passes `columns: shape.w, loggia: frame.w`.

- [ ] **Step 1: Write the failing wiring test** (source check; the shader needs three.js/WebGPU and is not loaded under node)

```js
test('landmarkFacadeMaterial_Source_PassesColumnsAndLoggiaFromTheFreeSlots', () => {
  const source = readFileSync(new URL('js/zuerich-facades.js', POC), 'utf8');
  const material = source.slice(source.indexOf('export function createLandmarkFacadeMaterial'));
  assert.match(material.slice(0, material.indexOf('\n}\n')), /columns:\s*shape\.w/);
  assert.match(material.slice(0, material.indexOf('\n}\n')), /loggia:\s*frame\.w/);
  const houses = source.slice(source.indexOf('export function createFacadeMaterial'), source.indexOf('export function createLandmarkFacadeMaterial'));
  assert.doesNotMatch(houses, /columns:/, 'the houses draw no columns');
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `node --test tests/poc-zuerich-landmarks.test.mjs`
Expected: FAIL on the `columns: shape.w` match.

- [ ] **Step 3: Implement `columnShaft(f, look, s, upper)` in `zuerich-facades.js` and apply it in `facadeNodes` after the eaves band, only when `look.columns` is given (JS-level `if`, so the house shaders compile unchanged)**

Distance from the shaft axis: `loggia` 0 → from the bay edge (`(fract(bayAt) − 0.5 → edge)`, use `abs(abs(fromAxis) − bayWidth/2)`); `loggia` 1 → `abs(fromAxis)`. Shaft mask `span(dist, -1, columns/2, fw.x)` × `step(0.01, columns)`. Vertical extent from `max(rowStart, 0)` to `min(rowsTop, wallTop − EAVES_BAND)` in wall-y. Shaft colour `s.stone` × cylinder shade (`mix(0.72, 1.08, cos(dist/(columns/2) · π/2))`, plus up to +0.12 on the sun side by `f.sunAlong` × sign of the offset); 0.4 m base band and 0.5 m capital band at the extent's ends in `s.stone × 1.1`. With `loggia` 1, the rest of that extent is `s.stone × 0.35` (the recess). Mix the result over `wall`; the shaft and recess also clear `glass`/`lamp` where they cover.

- [ ] **Step 4: Run the tests**

Run: `node --test tests/poc-zuerich-landmarks.test.mjs tests/poc-zuerich-facade-params.test.mjs tests/poc-zuerich-shopfront.test.mjs`
Expected: PASS.

- [ ] **Step 5: Add the CHANGELOG entry** under `[Unreleased]` → `### Changed`, e.g. ``- `<TZ=Europe/Zurich date '+%F %H:%M'>` **Zürich PoC**: the **Opernhaus** shows **columns** between its arches and along its narrow faces, and the landmarks' stone is a warmer **sandstone** that no longer glares white at noon.``

- [ ] **Step 6: Commit** — `feat(poc): paint the opera's columns in the landmark facade shader (#1653)`

### Task 4: Visual check in the browser

**Files:** none (verification only)

- [ ] **Step 1:** Commit and push the branch first. Then serve the repo (`python3 -m http.server 8000`) and open `/poc/webgpu-zuerich/`, jump to the Opernhaus (<kbd>J</kbd> directory), midday. With Playwright (foreground, generous timeout), take a screenshot looking at the front from Sechseläutenplatz.
- [ ] **Step 2:** Expected: columns visible between the front arches and on the chamfered corners, no shaft on other landmarks, stone reads beige-sandstone, console free of shader compile errors. Attach the screenshot to the PR.
- [ ] **Step 3:** Run the full node suite: `node --test tests/` — expected all PASS.
