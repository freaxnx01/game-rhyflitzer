# Original sun shadows Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Original casts real sun shadows that are clearly visible but soft. Brightness on flat ground stays unchanged, and Smooth is untouched.

**Architecture:**
- The light numbers for Original go into a new module, `sunlight.js`. A node test pins the invariant there.
- `STYLES.original` in `game.js` reads them.
- `applyStyle` sets `sun.shadow.radius` per style.
- A new debug hook, `__mm.sunlight()`, lets the browser test read the live state.

**Tech Stack:** three.js 0.187 (importmap), ES modules, `node --test`, Playwright (pytest).

**Spec:** `docs/superpowers/specs/2026-12-08-original-sun-shadows-design.md`

## Global Constraints

- Original: `hemi 0.76`, `sunI 1.0`, `shadows: true`, `shadowRadius 3`, `carShadow 0.3`, contact strip opacity `0.6`.
- Smooth: unchanged (`hemi 0.55`, `sunI 1.6`, `shadows: true`, `carShadow 0.3`). Its new `shadowRadius` is `1`, the three.js default.
- Sun offset used for the elevation: `(-300, 400, -200)`, as in `camTail` (`game.js`, `sun.position.set(P.x - 300, base + 400, P.z - 200)`).
- Browser tests: run only the affected files (`tests/test_sun_shadows.py`, `tests/test_shadow.py`, `tests/test_hdri_probe.py`, `tests/test_hideout.py`, `tests/test_baked_ao.py`) in the foreground, never the full suite.
- CHANGELOG entry under `[Unreleased]` → Added, timestamped with `TZ=Europe/Zurich date '+%F %H:%M'`.

## Review Focus

- The cave and below-ground switches (`setCave`, `setBelowLook`) restore `St.shadows`. Original now has `true`, and `test_hideout.py::test_cave_mode_toggles_and_restores` requires the program count to be unchanged after the cave (precompile at `renderer.compile` near the end of `game.js`). Run it.
- Under water, the `UW.hemiFactor` test (`test_hdri_probe.py`) scales `ORIGINAL_HEMI`. Update the mirror constant, not the formula.
- The contact strip opacity must stay at 0.6 after a style round trip original → smooth → original. `applyStyle` builds fresh materials through `St.mat`.

---

### Task 1: `sunlight.js` with the Original light numbers

**Files:**
- Create: `sunlight.js`
- Test: `tests/sunlight.test.mjs`

**Interfaces:**
- Produces:
  - `export const SUN_OFFSET = Object.freeze([-300, 400, -200])`
  - `export const ORIGINAL_LIGHT = Object.freeze({ hemi: 0.76, sunI: 1.0, shadowRadius: 3, carShadow: 0.3, stripOpacity: 0.6 })`
  - `export function sunCosUp(offset = SUN_OFFSET): number` (y / length)
  - `export function upIrradiance(hemi, sunI): number` (`hemi + sunI * sunCosUp()`)
  - `export function shadowShare(hemi, sunI): number` (`sunI * sunCosUp() / upIrradiance(hemi, sunI)`)

- [ ] **Step 1: Write the failing test** `tests/sunlight.test.mjs`
```js
import test from 'node:test'; import assert from 'node:assert/strict';
import { ORIGINAL_LIGHT, SUN_OFFSET, sunCosUp, upIrradiance, shadowShare } from '../sunlight.js';
test('sunCosUp_defaultOffset_is0743', () => assert.ok(Math.abs(sunCosUp() - 400 / Math.hypot(...SUN_OFFSET)) < 1e-12 && Math.abs(sunCosUp() - 0.7428) < 1e-3));
test('upIrradiance_originalLight_matchesOldMixWithin1Percent', () => { const old = upIrradiance(0.95, 0.75), now = upIrradiance(ORIGINAL_LIGHT.hemi, ORIGINAL_LIGHT.sunI); assert.ok(Math.abs(now / old - 1) < 0.01, `${now} vs ${old}`); });
test('shadowShare_originalLight_between045And052', () => { const s = shadowShare(ORIGINAL_LIGHT.hemi, ORIGINAL_LIGHT.sunI); assert.ok(s >= 0.45 && s <= 0.52, s); assert.ok(s > shadowShare(0.95, 0.75)); });
test('originalLight_softEdgeAndContactValues', () => { assert.equal(ORIGINAL_LIGHT.shadowRadius, 3); assert.equal(ORIGINAL_LIGHT.carShadow, 0.3); assert.equal(ORIGINAL_LIGHT.stripOpacity, 0.6); });
```
- [ ] **Step 2:** `node --test tests/sunlight.test.mjs`. Expected: FAIL, module not found.
- [ ] **Step 3:** Create `sunlight.js` with the interfaces above, plus a header comment citing #1435 and the spec numbers.
- [ ] **Step 4:** `node --test tests/sunlight.test.mjs`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(world): sunlight.js light mix for Original shadows (#1435)` and push.

### Task 2: Wire it into `game.js`

**Files:**
- Modify: `game.js`, in four places:
  - the import block near `import { SHADOW, ... } from './shadow.js'`;
  - `STYLES.original` and `STYLES.smooth` (`const STYLES = {`);
  - the Original `mat()` `contactShade` branch;
  - `applyStyle`.
- Modify: `tests/test_shadow.py` (`test_style_sets_the_base_opacity`, Original 0.55 → 0.3, docstring updated: the decal is now contact darkening in both styles).
- Modify: `tests/test_hdri_probe.py` (`ORIGINAL_HEMI = 0.76`).
- Create: `tests/test_sun_shadows.py`.

**Interfaces:**
- Consumes: `ORIGINAL_LIGHT` from Task 1.
- Produces: `window.__mm.sunlight = () => ({ intensity: sun.intensity, radius: sun.shadow.radius, shadows: renderer.shadowMap.enabled, cast: sun.castShadow, strip: MESH.contactShade ? MESH.contactShade.material.opacity : null, stripVisible: MESH.contactShade ? MESH.contactShade.material.visible : null })`, defined next to `window.__mm.ao`.

- [ ] **Step 1: Write the failing test** `tests/test_sun_shadows.py`. Copy the `open_page` / `server` pattern and `needs_world` skip from `tests/test_hdri_probe.py`.
  - `test_original_castsSoftShadows`: default style. `__mm.sunlight()` gives:
    - `shadows is True` and `cast is True`;
    - `intensity == approx(1.0)`;
    - `radius == 3`;
    - `strip == approx(0.6)` and `stripVisible is True`.
  - `test_smooth_unchanged`: after `setStyle('smooth')`:
    - `intensity == approx(1.6)` and `radius == 1`;
    - `shadows is True`;
    - `stripVisible is False`.
  - `test_original_roundTrip_keepsValues`: `original → smooth → original`, then the same assertions as the first test.
- [ ] **Step 2:** `pytest tests/test_sun_shadows.py -x` (foreground). Expected: FAIL (`__mm.sunlight` undefined).
- [ ] **Step 3: Change `game.js`:**
  - `import { ORIGINAL_LIGHT } from './sunlight.js';`
  - `STYLES.original`: `hemi: ORIGINAL_LIGHT.hemi, sunI: ORIGINAL_LIGHT.sunI, shadows: true, shadowRadius: ORIGINAL_LIGHT.shadowRadius, carShadow: ORIGINAL_LIGHT.carShadow`.
  - `STYLES.smooth`: add `shadowRadius: 1`.
  - Original `contactShade` material: add `opacity: ORIGINAL_LIGHT.stripOpacity`.
  - `applyStyle`: `sun.shadow.radius = St.shadowRadius;` next to `sun.castShadow = St.shadows`.
  - Update the `carShadow` comment above `const STYLES` (both styles now have a shadow map, so the decal is contact darkening only).
  - Add the `__mm.sunlight` hook.
- [ ] **Step 4:** In `tests/test_shadow.py`, expect Original `0.3`. In `tests/test_hdri_probe.py`, set `ORIGINAL_HEMI = 0.76`.
- [ ] **Step 5:** Commit and push before verifying.
- [ ] **Step 6:** Run in the foreground: `node --test tests/*.test.mjs`, then `pytest tests/test_sun_shadows.py tests/test_shadow.py tests/test_hdri_probe.py tests/test_baked_ao.py tests/test_hideout.py`. Expected: all PASS. If `test_cave_mode_toggles_and_restores` reports a program-count change, the cave precompile (`setCave(true, 1); renderer.compile(...)` near the end of `game.js`) must run after the style has shadows on. Fix it there, not in the test.
- [ ] **Step 7:** Add a CHANGELOG entry ("**Sun shadows** in the Original look: houses, trees and the car cast soft shadows on roads and meadows."), then commit and push.
