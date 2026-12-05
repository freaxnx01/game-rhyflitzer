# Original HDRI Probe Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development or superpowers:executing-plans. Steps use `- [ ]` checkboxes.

**Goal:** Original gets direction-dependent ambient light from a `THREE.LightProbe` (CC0 HDRI, 9 SH coefficients) replacing half the hemisphere light; palette unchanged.

**Architecture:** `pipeline/hdri_probe.py` computes normalised SH offline; `hdriprobe.js` holds numbers and pure maths; `index.html` adds the probe and one `ambient()` helper.

**Tech Stack:** JS + three.js r170, node:test, Python (numpy, requests), pytest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-05-original-hdri-probe-design.md`

## Global Constraints

- Smooth unchanged (probe hidden, intensity 0). No shader hook, no HDRI at run time.
- Mean ambient over {4 horizontal, up} within 3 % of today's; up and horizontal mean within 10 %.
- Coefficients are linear RGB. HDRI: Poly Haven Kloofendal 48d (Pure Sky), CC0.
- Rooms, ring, spokes, underwater: probe weight 0. No CHANGELOG entry unless the gradient is visible.

## Review Focus

- Every `hemi.* =` site in `index.html` (4524-4527, 4554, 4572, 4579, room/ring looks) goes through `ambient()`; no stale probe.
- Cave fade changes probe `intensity` only (`1 - k`); `visible` toggles only in `applyStyle`. `keepBelow` has the probe.

---

### Task 1: Offline tool

**Files:**
- Create: `pipeline/hdri_probe.py`
- Test: `pipeline/tests/test_hdri_probe.py`

**Interfaces:**
- Produces: `read_hdr(path) -> np.ndarray (h, w, 3) float32` (RGBE, RLE and flat); `project_sh(env, ) -> np.ndarray (9, 3)` (equirect, y up, solid-angle weights, three's basis order); `rotate_to_sun(env, sun_xz) -> np.ndarray` (yaw so the brightest pixel's x/z azimuth equals `sun_xz`); `irradiance(sh, n) -> np.ndarray (3,)` (three's `shGetIrradianceAt`); `normalise(sh, sky, ground) -> np.ndarray (9, 3)` (per-channel gain: mean irradiance over {±x, ±z, +y} equals `(3 * sky + 2 * ground) / 5`); `emit(sh) -> str` (`export const PROBE_SH = [...]`); `main(argv) -> int` (`--url`, `--hdr`, `--sun-xz`, `--sky`, `--ground`; prints `emit` plus up, horizontal mean, sun and shade side values).

- [ ] **Step 1: Write the failing tests** (`pipeline/tests/test_hdri_probe.py`, module imported as `import hdri_probe`)

```python
def env(f, h=64, w=128): ...   # equirect radiance f(x, y, z)
def test_project_sh_constantEnv_onlyL0():
    sh = hdri_probe.project_sh(env(lambda x, y, z: 2.0 + 0 * x))
    assert np.allclose(sh[0], 2 * np.sqrt(4 * np.pi), rtol=1e-3) and np.abs(sh[1:]).max() < 2e-3
def test_project_sh_gradient_knownY1():
    sh = hdri_probe.project_sh(env(lambda x, y, z: 1.0 + y))
    assert np.allclose(sh[1], 0.488603 * 4 * np.pi / 3, rtol=2e-2)   # y term
def test_irradiance_constantEnv_isPiTimesRadiance():
    sh = hdri_probe.project_sh(env(lambda x, y, z: 1.0 + 0 * x))
    assert np.allclose(hdri_probe.irradiance(sh, (0, 1, 0)), np.pi, rtol=1e-2)
def test_rotate_to_sun_brightestPixelFacesSunAzimuth(): ...  # atan2(x, z) == atan2(-300, -200) after rotation
def test_normalise_meanEqualsHemisphere():
    out = hdri_probe.normalise(sh, (0.74, 0.8, 1.0), (0.14, 0.1, 0.05))
    assert np.allclose(mean5(out), (3 * sky + 2 * ground) / 5)
def test_read_hdr_tinyFile_roundTrip(tmp_path): ...  # 4x2 RGBE file, values within 1 %
def test_emit_nineRowsOfThree(): ...
```

- [ ] **Step 2: Run** `pytest tests/test_hdri_probe.py -q (in pipeline/)`. Expected: FAIL.
- [ ] **Step 3: Implement.** `main` downloads with `requests` into a temp dir it removes; warn (do not fail) if up or horizontal mean is off by more than 10 %.
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** `feat(pipeline): offline SH probe tool (#1374)`

### Task 2: Probe module with the real numbers

**Files:**
- Create: `hdriprobe.js`
- Test: `tests/hdriprobe.test.mjs`

**Interfaces:**
- Produces: `PROBE_SH` (9 rows of 3), `PROBE_SHARE = 0.5`, `HEMI_DAY = { sky: '#dfe8ff', ground: '#6a5a40' }`, `shIrradiance(sh, n) -> [r, g, b]`, `hemiIrradiance(n, sky, ground)`, `lightSplit(styleHemi, probeWeight, share = PROBE_SHARE) -> { hemi, probe }` (`hemi = styleHemi * (1 - share * w)`, `probe = styleHemi * share * w`).

- [ ] **Step 1: Run the tool:** `--url https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/1k/kloofendal_48d_partly_cloudy_puresky_1k.hdr --sun-xz -300 -200`; keep the output.
- [ ] **Step 2: Write the failing tests** (SKY/GROUND: `HEMI_DAY` in linear)

```js
const total = (n) => hemiIrradiance(n, SKY, GROUND).map((h, i) => (1 - PROBE_SHARE) * h + PROBE_SHARE * shIrradiance(PROBE_SH, n)[i]);   // today = hemiIrradiance
test('shIrradiance_l0Only_sameForEveryNormal', () => {});   // all five normals equal
test('total_meanOfFiveNormals_within3PercentOfToday', () => {});   // per channel
test('total_upAndHorizontalMean_within10PercentOfToday', () => {});
test('total_sunSideWarmerThanShade', () => {   // SUN = (-300, 0, -200) normalised, SHADE = -SUN
  assert.ok(s[0] / s[2] > d[0] / d[2]); const r = lum(s) / lum(d); assert.ok(r > 1.03 && r < 1.35); });
test('total_skyFacingCoolerThanSunSide', () => assert.ok(up[2] / up[0] > s[2] / s[0]));
test('lightSplit_weightOne_sumsToStyleHemi', () => { const r = lightSplit(0.95, 1); assert.ok(Math.abs(r.hemi + r.probe - 0.95) < 1e-9); });
test('lightSplit_weightZero_plainHemisphere', () => assert.deepEqual(lightSplit(0.95, 0), { hemi: 0.95, probe: 0 }));
test('indexHtml_hemiConstantsAndImport_stillPresent', () => { /* reads index.html: '#dfe8ff', 0x6a5a40, './hdriprobe.js' */ });
```

- [ ] **Step 3: Implement `hdriprobe.js`** with the pasted `PROBE_SH`. Copy the `shGetIrradianceAt` constants from three r170 `lights_pars_begin.glsl.js` (compare once via jsdelivr); do not import three.
- [ ] **Step 4: Run** `node --test tests/hdriprobe.test.mjs`. Expected: PASS (a failing bound: adjust `PROBE_SHARE`, not the test).
- [ ] **Step 5: Commit** `feat(world): LightProbe coefficients and maths (#1374)`

### Task 3: Wire the probe into the game

**Files:**
- Modify: `index.html` (import, probe at 3658, `keepBelow` 4597, `applyStyle` 4507, `hemi.* =` sites, `__mm.probe`), `CREDITS.md`
- Test: `tests/test_hdri_probe.py` (Playwright, foreground, never `run_in_background`)

**Interfaces:**
- Produces: `const probe = new THREE.LightProbe()`; `ambient(sky, ground, intensity, probeWeight)`; `window.__mm.probe() -> { visible, intensity, hemi, sh }`.

- [ ] **Step 1: Write the failing Playwright test** (pattern `tests/test_house_facades.py`)

```python
def test_original_probeLive(server):  # p = __mm.probe()
    assert p["visible"] and any(abs(v) > 1e-6 for v in p["sh"]) and abs(p["hemi"] + p["intensity"] - 0.95) < 1e-6
def test_smooth_probeOff_thenRestored():
    # smooth: intensity 0, hidden; back to original: as above
```

- [ ] **Step 2: Run** `python -m pytest tests/test_hdri_probe.py -q`. Expected: FAIL.
- [ ] **Step 3: Implement.** `ambient()` replaces every `hemi.color/groundColor/intensity` write and calls `lightSplit` only when `styleKey === 'original'`. Weights: surface 1, cave fade `1 - k`, others 0. `applyStyle` sets `probe.visible = k === 'original'` and re-applies the current look. CREDITS.md: `- Ambient light probe from the HDRI "Kloofendal 48d Partly Cloudy (Pure Sky)" by Greg Zaal and Jarod Guest, Poly Haven, CC0 (https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky)`.
- [ ] **Step 4: Run** `node --test tests/hdriprobe.test.mjs`, then `python -m pytest tests/test_hdri_probe.py tests/test_house_facades.py -q`. Expected: PASS.
- [ ] **Step 5: Commit and push** `feat(world): HDRI light probe in Original (#1374)`

### Task 4: Screenshots (manual)

- [ ] **Step 1:** On `main` and the branch, Original, `__mm.place(x, z, th)` at the three `DOOR_IDS` houses and one flat-roof block, 1280 x 720. Attach pairs to the PR. Expect a gentle gradient, same overall brightness and hue.
- [ ] **Step 2:** Gradient too weak or strong: change `PROBE_SHARE`, re-run Task 2 Step 4.
