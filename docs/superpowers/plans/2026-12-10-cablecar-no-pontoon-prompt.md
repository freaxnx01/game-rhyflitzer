# No pontoon prompt while riding the cable car (#1683) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans. Steps use checkbox syntax.

**Goal:** No pontoon prompt and no U action while `CABLE.ride.phase === 'riding'`.

**Architecture:** A small helper `pontoonBlocked()` in `game.js`, used by `hud()`, `pressPontoon()` and the `__mm.pontoon` hook.

**Spec:** `docs/superpowers/specs/2026-12-10-cablecar-no-pontoon-prompt-design.md`

## Global Constraints
- Buildless, no new packages. Do not edit `pontoon.js`.
- Targeted tests only: `tests/test_cablecar.py` and `tests/test_pontoon.py`, foreground. Commit and push the branch before the slow run.
- CHANGELOG entry under `[Unreleased]`, timestamp `TZ=Europe/Zurich date '+%F %H:%M'`, 1-3 bold keywords, newest first.

### Task 1: Gate prompt and key

**Files:** Modify `game.js` (near `pressPontoon`, ~5781; `hud` ~9563; `__mm.pontoon` ~5806), `tests/test_cablecar.py`, `CHANGELOG.md`

- [ ] **Step 1: Failing test** in `tests/test_cablecar.py`, following that file's existing ride setup (start the ride, wait until `CABLE.ride.phase === 'riding'`; use the existing `__mm` hooks, e.g. `__mm.cablecar()` and `__mm.pontoon()`). Place the car where `__mm.pontoon().prompt` is non-empty before boarding if the fixture allows, else assert on `#prompt` text. Assert: while riding `#prompt` has no "Ponton"/"pontoon" text, `page.keyboard.press('KeyU')` leaves `__mm.pontoon()` deck state unchanged; after `arrived` the gate is off.

- [ ] **Step 2: Helper** next to `pressPontoon`:

```js
// #1683: no pontoon (prompt or key) mid-air on the cable car
const pontoonBlocked = () => CABLE.ride.phase === 'riding';
```

- [ ] **Step 3:** In `pressPontoon()` change the first guard to `if ($('overlay').hidden === false || FLY.on || pontoonBlocked()) return;`

- [ ] **Step 4:** In `hud()` change `const pp = pontoonPrompt(` ... to `const pp = pontoonBlocked() ? null : pontoonPrompt(...)` (same arguments). In `window.__mm.pontoon` apply the same ternary to its `prompt`.

- [ ] **Step 5: Verify** run `tests/test_cablecar.py` and `tests/test_pontoon.py` in the foreground; both green. Check the console is empty.

- [ ] **Step 6: Changelog + commit**
`fix(cablecar): no pontoon prompt while riding the cable car (#1683)`
