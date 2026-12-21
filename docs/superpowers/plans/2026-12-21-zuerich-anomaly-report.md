# Zürich anomaly report key — Implementation Plan (#2419)

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development or superpowers:executing-plans. Steps use checkbox syntax.

**Goal:** Key `X` in `poc/webgpu-zuerich/` downloads a canvas PNG and a JSON fact sheet with a repro link; `?at=` restores the pose.

**Architecture:** A pure module builds stem, report and link and parses `?at=`; a small DOM module downloads; `main.js` raises a flag on `X` and reads it right after `renderPipeline.render()` (the canvas is only readable in that task, as the game's photo does, `game.js:8880`).

**Tech Stack:** vanilla ES modules, `node --test`, pytest + Playwright.

**Spec:** [`docs/superpowers/specs/2026-12-21-zuerich-anomaly-report-design.md`](../specs/2026-12-21-zuerich-anomaly-report-design.md)

## Part A — pipeline tasks (the game)

### Task 1: Pure anomaly module with node tests

**Files:** `poc/webgpu-zuerich/js/zuerich-anomaly.js`, `tests/poc-zuerich-anomaly.test.mjs`

- [ ] **Step 1: Write the failing tests** in `tests/poc-zuerich-anomaly.test.mjs` (`node:test`, `assert/strict`):
  - `reportStem_localDate_isSortableStamp`: `reportStem(new Date(2026, 11, 21, 19, 30, 5))` is `anomalie-zuerich-20261221-193005`.
  - `poseFromSearch_validAt_returnsPoseAndLook`: `?at=120.4,-88.1,1.57&time=midday&wet=1` gives `{ x: 120.4, z: -88.1, th: 1.57, time: 'midday', wet: true }`.
  - `poseFromSearch_brokenAt_isNull`: `?at=1,2`, `?at=a,b,c`, `?at=1,2,Infinity` and no `at` give `null`.
  - `poseFromSearch_unknownTime_dropsTimeKeepsPose`: `time=nope` gives `time: null`.
  - `reproLink_roundTrips`: `poseFromSearch(new URL(reproLink(base, pose, look)).search)` equals the pose (x, z to 1 decimal, th to 2) and look.
  - `buildReport_fillsFacts`: with `origin {E:2683375, N:1247375}`, pose `{x:10, z:-5, y:400, th:0}`: `position.E === 2683385`, `position.N === 1247380`, `heading.bearingDeg === 90`, `schema === 1`, `kind === 'zuerich-anomaly'`, `repro` contains `at=10,-5,0`.
- [ ] **Step 2: Run** `node --test tests/poc-zuerich-anomaly.test.mjs`, expect FAIL (module missing).
- [ ] **Step 3: Implement** `zuerich-anomaly.js`. Imports: `debugPosition` from `../../../debug.js`, `bearingDeg` from `./zuerich-map-math.js`, `TIME_ORDER` from `./poc-look.js`. Exports:

```js
const pad = (n, width = 2) => String(n).padStart(width, '0');
export const reportStem = (d) =>
  `anomalie-zuerich-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;

export function poseFromSearch(search) {
  const params = new URLSearchParams(search);
  const parts = (params.get('at') ?? '').split(',');
  if (parts.length !== 3) return null;
  const [x, z, th] = parts.map((part) => (part.trim() === '' ? NaN : Number(part)));
  if (![x, z, th].every(Number.isFinite)) return null;
  const time = TIME_ORDER.includes(params.get('time')) ? params.get('time') : null;
  return { x, z, th, time, wet: params.get('wet') === '1' };
}

export function reproLink(base, { x, z, th }, look) {
  const query = [`at=${x.toFixed(1)},${z.toFixed(1)},${th.toFixed(2)}`, `time=${look.time}`];
  if (look.wet) query.push('wet=1');
  return `${base}?${query.join('&')}`;
}
```

  `buildReport({ date, origin, pose, camera, look, tile, build, base })` returns the JSON of the spec: `position` from `debugPosition(origin, pose.x, pose.z)` plus `y`, `heading { th, bearingDeg: Math.round(bearingDeg(pose.th)) }`, `camera`, `look`, `tile`, `build`, `repro: reproLink(base, pose, look)`, `savedAt: date.toISOString()`. When `origin` is missing, `E/N/lat/lon` are `null` (as `debugPosition` returns).
- [ ] **Step 4: Run** the new test file, expect PASS; then `node --test tests/poc-zuerich-*.test.mjs`, expect all PASS.
- [ ] **Step 5: Commit** `feat(poc): Zürich anomaly report builds facts and repro link (#2419)`.

### Task 2: Restore the pose from the URL

**Files:** `poc/webgpu-zuerich/js/main.js`, `tests/test_poc_webgpu_zuerich.py`

- [ ] **Step 1: Write the failing page test** `test_at_link_restores_pose_and_look`: open `poc_url + "?webgl=1&at=100,200,1.5&time=midnight&wet=1"`, wait for `READY`, read `window.__poc.state()`, assert `position.x` is within 2 m of 100, `position.z` within 2 m of 200, `time == "midnight"`, `wet is True`. (Settled pose may move slightly; the car stands still without input.)
- [ ] **Step 2: Run only this test:** `pytest tests/test_poc_webgpu_zuerich.py -k at_link`, expect FAIL.
- [ ] **Step 3: Implement** in `main.js`: import `poseFromSearch`; directly after `applyLook` is defined and `look` exists (near `main.js:206`), add

```js
  // #2419: a repro link (?at=x,z,th&time=..&wet=1) puts the car and the look back where the report was saved
  const linked = poseFromSearch(location.search);
  if (linked) {
    car.setPose(linked);
    if (linked.time) look.time = linked.time;
    look.wet = linked.wet;
    applyLook();
  }
```

  Place it where `car` is already created; if `car` is created later than line 206, put the block right after the `car` creation and call `applyLook()` there.
- [ ] **Step 4: Run** the test, expect PASS; also run `-k "look_keys or spot_keys"`, expect PASS.
- [ ] **Step 5: Commit** `feat(poc): Zürich restores the pose from ?at= (#2419)`.

### Task 3: Key X saves PNG and JSON

**Files:** `poc/webgpu-zuerich/js/zuerich-anomaly-save.js`, `poc/webgpu-zuerich/js/main.js`, `poc/webgpu-zuerich/index.html`, `poc/webgpu-zuerich/README.md`, `tests/test_poc_webgpu_zuerich.py`

- [ ] **Step 1: Write the failing page test** `test_anomaly_key_downloads_png_and_json`: open the rendered page (`open_rendered_page`), `with page.expect_download()` twice around `page.keyboard.press("KeyX")` (collect both via `page.on("download", ...)`), wait until two downloads exist. Assert: names are `<stem>.png` and `<stem>.json` with one shared stem matching `anomalie-zuerich-\d{8}-\d{6}`; the JSON parses with `kind == "zuerich-anomaly"`, `position.x` a number, `repro` containing `?at=`, `build.backend` in `("webgpu", "webgl2")`; the PNG starts with the PNG magic bytes, is over 2 KB and decodes to more than one distinct colour (PIL `Image.open(...).getcolors(maxcolors=2)` is `None`). Also assert `#spot-label` contains `Anomalie gespeichert`.
- [ ] **Step 2: Run only this test**, expect FAIL.
- [ ] **Step 3: Implement** `zuerich-anomaly-save.js`:

```js
// #2419: downloads for the anomaly report. DOM only; the facts come from zuerich-anomaly.js.
function download(name, blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/** Must run in the task that drew the frame: toBlob snapshots the canvas bitmap at the call. */
export function saveAnomaly(canvas, stem, report) {
  canvas.toBlob((png) => {
    if (png) download(`${stem}.png`, png);
  }, 'image/png');
  download(`${stem}.json`, new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }));
}
```

  In `main.js`: import `reportStem, buildReport` and `saveAnomaly`; add `let anomalyPending = false;`; in the look-key handler add `else if (event.code === 'KeyX') { anomalyPending = true; return; }` before the final `else return;`; add `function fileAnomaly()` that builds the report (`date = new Date()`, `pose = { x, z, y, th }` from `car.root.position` and `car.heading`, `camera = { label: car.cameraLabel, position: camera.position.toArray(), direction: camera.getWorldDirection(new THREE.Vector3()).toArray() }`, `look`, `tile = { id: meta.id, pipelineVersion: meta.pipelineVersion, built: meta.built }`, `build = { gameVersion: window.GAME_VERSION ?? null, poc: 'webgpu-zuerich', backend: renderer.backend?.isWebGPUBackend ? 'webgpu' : 'webgl2', userAgent: navigator.userAgent }`, `base = location.origin + location.pathname`), calls `saveAnomaly(renderer.domElement, stem, report)` and `showSpotLabel('Anomalie gespeichert: ' + stem)`. In the animation loop, right after `renderPipeline.render();`: `if (anomalyPending) { anomalyPending = false; fileAnomaly(); }`.
  In `index.html` add `<script src="../../version.js"></script>` before the module script, and a hint `<span class="hint"><kbd>X</kbd> Anomalie melden</span>` after the `H` hint. In `README.md` document the key, the two files, the `?at=` link, and that the browser asks once to allow multiple downloads.
- [ ] **Step 4: Run** `-k anomaly`, expect PASS. If the PNG is a single colour (blank canvas), call `renderPipeline.render()` once more immediately before `saveAnomaly` inside `fileAnomaly` and re-run. Then run `pytest tests/test_poc_webgpu_zuerich.py -k "look_keys or hud_key or debug_key"`, expect PASS. Page tests go to the GPU browser via `PW_CDP_ENDPOINT` when set; SwiftShader only as fallback.
- [ ] **Step 5: Commit** `feat(poc): Zürich key X saves an anomaly screenshot and facts (#2419)`.

## Part B — in-session tooling (NOT for the pipeline)

The pipeline cannot edit `~/.claude` or the NAS. These are manual steps, not `### Task` headings, so the plan-coverage check ignores them. The implementing agent must skip Part B.

- **B1** (in-session) Add a section "Anomaly drop folder (game-rhyflitzer)" to `~/.claude/skills/processing-test-feedback/SKILL.md` following the spec's seven steps; keep the skill's approval gate, update its description and its closing self-improvement line.
- **B2** (in-session, after maintainer confirms A5) `mkdir -p /mnt/v/_ToNAS/rhyflitzer-feedback/done`; point the browser's download folder at `\\TRUENAS\video\_ToNAS\rhyflitzer-feedback`.
- **B3** (in-session, first processing run) create the pre-release if missing: `gh release view evidence || gh release create evidence --prerelease --latest=false --title "Evidence" --notes "Screenshots and videos attached to issues"` (via `direnv exec`).
- **B4** (in-session) End-to-end check after Part A is merged: press `X`, run the skill on the drop folder, confirm issue or comment with inline image and a working repro link.
