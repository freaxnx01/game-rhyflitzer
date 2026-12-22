# Venom fences and flame Implementation Plan (#2145)

Spec: `docs/superpowers/specs/2026-12-19-venom-fences-flame-design.md`. TDD. Node tests: `node --test tests/venom.test.mjs`. One browser test file: `tests/test_venom.py`, run only the new test. No new dependency. Do not run the full suite.

### Task 1: Flame lengths in VENOM and the node test
**Files:** `venom.js`, `tests/venom.test.mjs`
- Test first, in `tests/venom.test.mjs`: `VENOM_FlameAtMaxFlicker_EndsForwardOfTailplane`: `tip = VENOM.pod.x0 - VENOM.flame.outer.len * 1.2` must be `> -4.0` and `> VENOM.tailplane.x + 0.3`; also `VENOM.flame.core.len < VENOM.flame.outer.len`. Run it, see it fail (no `VENOM.flame`).
- In `venom.js` add to `VENOM`: `flame: { outer: { len: 2.6 }, core: { len: 1.5 } },`. Run the test, see it pass.

### Task 2: Use VENOM.flame in jetFlame, fences in body colour
**Files:** `venommesh.js`, `tests/test_venom.py`
- Test first, in `tests/test_venom.py`, `test_venom_fences_are_airframe_grey_and_stubs_yellow`: same page setup as `test_venom_lettering_sits_on_the_tail_booms`. In the page, build `m.buildVenom(v.VENOM).children[1].geometry`, read `color` and `position`. Select vertices on top of the wing at the fence: `|z|` within 0.1 of `VENOM.fence.z` (3.6) and `y > VENOM.wing.y + VENOM.wing.t / 2 + 0.02`; assert every colour equals `#4b4f47` converted by `new THREE.Color` (compare r,g,b to 1e-3), and at least 8 vertices found. Select vertices of the stubs: `|z|` within 0.1 of 3.0 or 4.2 and `y < VENOM.wing.y - VENOM.wing.t / 2`; assert all equal `#f2c200`. Add a second test `test_venom_flame_tip_ends_before_the_tailplane`: `buildVenomJet(v.VENOM)`, find `jetflame-outer` by `getObjectByName`, read its `geometry.parameters.height` and the group's `position.x`; assert `x - height * 1.2 > -4.0`, and `jetflame-glow` exists. Run both, see them fail (fences yellow, height 5.0).
- `venommesh.js:83`: `C.yellow` -> `C.body`. Leave line 84 and 102.
- In `venommesh.js` replace the `FLAME` constant by one built from `VENOM.flame`: `const FLAME = { outer: { r: 0.40, len: VENOM.flame.outer.len, colour: 0xff8a2a, opacity: 0.8 }, core: { r: 0.22, len: VENOM.flame.core.len, colour: 0x6ab8ff, opacity: 0.95 } };`. Rewrite the comment above it (lines 283-287): the plume ends ahead of the tailplane (x -4.3) even at the top of the flicker, so it no longer seems to strike the tail; from astern it is end-on, which is what the glow is for. Leave `GLOW`, `jetFlame` and `showPlaneFlame` as they are.
- Run `node --test tests/venom.test.mjs` and the two new tests by name (`python3 -m pytest tests/test_venom.py -k "fences or flame_tip"`, the GPU browser via `PW_CDP_ENDPOINT`).

### Task 3: Existing tests and CHANGELOG
**Files:** `CHANGELOG.md`
- Add under `## [Unreleased]` / `### Fixed`, newest first, a German entry with an indented `- en:` line, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`: the **Flügelleisten** of the **Venom** are now grey like the airframe (only the stubs under the wing stay yellow), and its **Flamme** ends before the **Leitwerk** instead of seeming to hit it. Bold 1-3 keywords.
- Run the existing `tests/venom.test.mjs` fully, and `python3 -m pytest tests/test_venom.py` once (it is short). Skip `tests/test_venom_flight.py` unless the changed files touch flight code: they do not, so only run it with `-k flame` if such a test exists. Fix the implementation, never the old tests.
