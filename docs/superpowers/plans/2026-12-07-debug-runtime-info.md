# Debug panel runtime info Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The debug panel shows the device (window size, pixel ratios, CPU cores, GPU name), always shows a JS-heap line (`mem n/a` where unsupported), and its `?` legend explains the runtime lines.

**Architecture:** Pure line builders in `debug.js` (unit-tested with `node --test`), wired into the existing #1069 `debugSection` in `game.js`; labels via `LINE_LABELS` + `strings.js`. The GPU name is read once from the WebGL context and cached.

**Tech Stack:** Vanilla JS ES modules, three.js `WebGLRenderer`, `node --test`, pytest + Playwright.

**Spec:** `docs/superpowers/specs/2026-12-07-debug-runtime-info-design.md`

## Global Constraints

- Line text stays language-neutral (it is what Click-to-copy copies); only the `::before` labels and the legend are translated.
- New line prefixes: `screen ` and `device `. Label keys `dbgLabScreen` (`screen` / `Bildschirm`), `dbgLabDevice` (`device` / `Gerät`).
- Panel order: `… fps, gpu, mem, screen, device`.
- Unknown values print `n/a`.
- GPU name max 60 characters: longer names become the first 59 characters + `…`.
- No new dependency, no new key, no new panel markup.

## Review Focus

- `navigator.hardwareConcurrency` undefined or `0` (privacy-hardened browsers) → `n/a cores`, not `undefined cores` / `0 cores`. Tested in Task 1.
- `WEBGL_debug_renderer_info` missing (Firefox masks it, Safari) → fall back to `gl.RENDERER`; a context where `getParameter` throws or returns `''` → `n/a`. Tested in Task 1.
- Fractional ratios (`devicePixelRatio` 2.625 on Android, 1.25 on Windows zoom) → `2.63`, `1.25`, no `2.625000`. Tested in Task 1.
- Two extra lines on a phone with the legend open → panel must still stay on screen (it scrolls). Covered by the existing `test_panel_with_the_legend_open_stays_on_screen`; run it in Task 2.
- Language switch → new labels follow (`Bildschirm`, `Gerät`). Tested in Task 2.

---

### Task 1: Pure line builders in `debug.js`

**Files:**
- Modify: `debug.js:63-70` (#1069 block) and `debug.js:89` (`LINE_LABELS`)
- Test: `tests/debug.test.mjs`

**Interfaces:**
- Produces:
  - `screenLine(width: number, height: number, dpr: number, renderRatio: number) -> string`
  - `deviceLine(cores: number|undefined, gpuName: string|null) -> string`
  - `glRendererName(gl: {getExtension, getParameter, RENDERER}|null) -> string|null`
  - `memLine(mem)` now returns `['mem n/a']` for a missing `mem`
  - `lineLabelKey('screen …') === 'dbgLabScreen'`, `lineLabelKey('device …') === 'dbgLabDevice'`

- [ ] **Step 1: Write the failing tests** (add the new names to the import at `tests/debug.test.mjs:3`)

```js
test('screenLine: window size, device and render pixel ratio, trailing zeros dropped', () => {
  assert.equal(screenLine(1280, 720, 2, 1.5), 'screen 1280 × 720 · ratio 2 · render 1.5');
  assert.equal(screenLine(412, 915, 2.625, 2.625), 'screen 412 × 915 · ratio 2.63 · render 2.63');
  assert.equal(screenLine(1536, 864, 1.25, 1), 'screen 1536 × 864 · ratio 1.25 · render 1');
});
test('deviceLine: CPU cores and GPU name, n/a when unknown, long names cut', () => {
  assert.equal(deviceLine(8, 'Apple GPU'), 'device 8 cores · Apple GPU');
  assert.equal(deviceLine(undefined, null), 'device n/a cores · n/a');
  assert.equal(deviceLine(0, ''), 'device n/a cores · n/a');
  const long = 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 (0x00002503) Direct3D11 vs_5_0 ps_5_0, D3D11)';
  const line = deviceLine(4, long);
  assert.equal(line, `device 4 cores · ${long.slice(0, 59)}…`);
});
test('glRendererName: unmasked name first, then RENDERER, null when nothing usable', () => {
  const ext = { UNMASKED_RENDERER_WEBGL: 0x9246 };
  const gl = (extension, values) => ({ RENDERER: 0x1F01, getExtension: n => n === 'WEBGL_debug_renderer_info' ? extension : null, getParameter: p => values[p] });
  assert.equal(glRendererName(gl(ext, { 0x9246: 'Mali-G78', 0x1F01: 'WebKit WebGL' })), 'Mali-G78');
  assert.equal(glRendererName(gl(null, { 0x1F01: 'WebKit WebGL' })), 'WebKit WebGL');
  assert.equal(glRendererName(gl(null, { 0x1F01: '' })), null);
  assert.equal(glRendererName({ RENDERER: 1, getExtension: () => { throw new Error('lost'); }, getParameter: () => 'x' }), null);
  assert.equal(glRendererName(null), null);
});
```

Change the existing `memLine` test (`tests/debug.test.mjs:172-175`) — the spec changes this behaviour, the test follows the spec:

```js
test('memLine: MB of used / limit; n/a without performance.memory', () => {
  assert.deepEqual(memLine({ usedJSHeapSize: 894 * 2 ** 20, jsHeapSizeLimit: 4096 * 2 ** 20 }), ['mem 894 / 4096 MB']);
  assert.deepEqual(memLine(undefined), ['mem n/a']);
});
```

Extend `lineLabelKey` test (`tests/debug.test.mjs:101-108`): append `screenLine(1280, 720, 2, 1.5), deviceLine(8, 'Apple GPU')` to `lines` and `'dbgLabScreen', 'dbgLabDevice'` to the expected list.

- [ ] **Step 2: Run to verify they fail**

Run: `node --test tests/debug.test.mjs`
Expected: FAIL — `screenLine` / `deviceLine` / `glRendererName` not exported; `memLine(undefined)` returns `[]`.

- [ ] **Step 3: Implement in `debug.js`** (in the #1069 block, comment tag `#655`)

- Ratio format: `+r.toFixed(2)` then `String` (drops trailing zeros).
- `glRendererName`: whole body in `try { … } catch { return null; }`; return `null` for an empty string.
- `memLine`: `if (!mem) return ['mem n/a'];`
- `LINE_LABELS`: append `['screen ', 'dbgLabScreen'], ['device ', 'dbgLabDevice']`.

- [ ] **Step 4: Run to verify they pass**

Run: `node --test tests/*.test.mjs`
Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add debug.js tests/debug.test.mjs
git commit -m "feat(debug): screen and device lines, mem n/a (#655)"
```

---

### Task 2: Wire into the panel, labels, legend

**Files:**
- Modify: `game.js:7` (import), `game.js:8748` (the #1069 `debugSection`)
- Modify: `strings.js` en block (~`:346-395`) and de block (~`:1309-1358`): `dbgLabScreen`, `dbgLabDevice`, `dbgLegend`
- Modify: `tests/test_debug.py:232-262, 314-330`
- Modify: `CHANGELOG.md` (`[Unreleased]` → `### Added`)

**Interfaces:**
- Consumes: `screenLine`, `deviceLine`, `glRendererName`, `memLine` from Task 1.

- [ ] **Step 1: Update the Playwright tests first**

- `HAND_LABELS = ["car", "Swiss", "nearest", "car body", "world", "frame", "GPU", "memory", "screen", "device"]`; delete the `if "memory" not in …` filter in `test_every_panel_line_has_a_label` (memory is now always present).
- `test_world_layout_labels_every_line`: `perf = ["frame", "GPU", "memory", "screen", "device"]` (no conditional).
- `test_labels_and_legend_follow_the_language`: `perf = ["Bild", "GPU", "Speicher", "Bildschirm", "Gerät"]`; additionally assert `"Bildschirm" in legend and "Gerät" in legend`.
- New test:

```python
def test_panel_shows_screen_and_device_lines(server):
    """#655: screen size + pixel ratios, CPU cores + GPU name."""
    with sync_playwright() as p:
        br, page = open_page(p, server, block_world=True, query="?debug")
        page.wait_for_function("() => window.__mm.debug().lines.some(l => l.startsWith('device '))", timeout=60000)
        lines = page.evaluate("() => window.__mm.debug().lines")
        size = page.evaluate("() => [innerWidth, innerHeight]")
        br.close()
    assert any(l.startswith(f"screen {size[0]} × {size[1]} · ratio ") and " · render " in l for l in lines), lines
    dev = next(l for l in lines if l.startswith("device "))
    assert " cores · " in dev and not dev.endswith("· n/a"), dev   # swiftshader exposes a RENDERER string
```

- [ ] **Step 2: Run to verify they fail**

Run: `python3 -m pytest tests/test_debug.py -k "label or screen_and_device" -q`
Expected: FAIL (no `screen`/`device` lines, no labels).

- [ ] **Step 3: Wire it up**

- `game.js`: add the three names to the `./debug.js` import; next to the section define `const DEBUG_GPU_NAME = glRendererName(renderer.getContext());` — read once at module load (the renderer exists by line 8748), never per tick.
- Extend the #1069 section: `…memLine(performance.memory), screenLine(innerWidth, innerHeight, devicePixelRatio, renderer.getPixelRatio()), deviceLine(navigator.hardwareConcurrency, DEBUG_GPU_NAME)`.
- `strings.js`: `dbgLabScreen: 'screen'` / `'Bildschirm'`, `dbgLabDevice: 'device'` / `'Gerät'`; append to each `dbgLegend` before the closing "Click the panel…" sentence, one `<br><b>label</b> …` per line, e.g. en: `<b>frame</b> frames per second and mean frame time over the last second`, `<b>GPU</b> draw calls and triangles in the last frame, geometries and textures held on the GPU`, `<b>memory</b> JavaScript heap used / limit in MB (Chrome, Edge only; n/a elsewhere)`, `<b>screen</b> window size in CSS pixels, the device pixel ratio and the ratio the game renders at`, `<b>device</b> CPU cores and the graphics chip as the browser reports it`; de with the same content.

- [ ] **Step 4: Run all tests**

Run: `node --test tests/*.test.mjs && python3 -m pytest tests/test_debug.py -q`
Expected: all PASS (including `test_panel_with_the_legend_open_stays_on_screen` where the world is available; `@needs_world` tests may skip without it).

- [ ] **Step 5: Changelog + commit**

Add under `## [Unreleased]` → `### Added` (timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`):

```markdown
- `<timestamp>` The **debug panel** (<kbd>Ctrl</kbd>+<kbd>D</kbd>) now also shows your **screen** (window size, pixel ratio) and **device** (CPU cores, graphics chip), and says **n/a** for memory where the browser does not report it. The <kbd>?</kbd> legend explains all of these lines.
```

```bash
git add game.js strings.js tests/test_debug.py CHANGELOG.md
git commit -m "feat(debug): show screen and device info in the debug panel (#655)"
```
