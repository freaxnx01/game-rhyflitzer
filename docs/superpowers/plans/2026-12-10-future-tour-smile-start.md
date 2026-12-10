# Future tour starts at the Smile-Kreisel — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Future mode „Sisslerfeld morgen" starts its guided tour on the Smile-Kreisel's south exit instead of the Südspange's K295 leg (#1750).

**Architecture:** One data change to `TOUR_DEFS.hochrhein.start` in the pure module `future.js`; `game.js` already reads it via `startPose('future')`. Stations, hints, strings and tour logic stay untouched.

**Tech Stack:** Vanilla JS ES modules, `node --test`, pytest + Playwright.

**Spec:** `docs/superpowers/specs/2026-12-10-future-tour-smile-start-design.md`

## Global Constraints

- New start pose, exactly: `{ x: 1265.4, z: -121.2, th: 1.246 }` (Laufenburgerstrasse way 1382560057, outbound south exit of the roundabout; x east, z south, forward = (cos th, sin th)).
- `TOUR_DEFS.hochrhein.stations` stays byte-identical (ids `suedspange`, `bachem`, `seilbahn`).
- No new strings, no new stations, no `game.js` logic change.
- CHANGELOG entry hand-written, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`.

## Review Focus

- The car spawns on the road, not on the roundabout island or verge — checked in the browser (Task 3).
- The car faces south down Laufenburgerstrasse, away from the ring — pinned by the heading assertion in Task 1.
- The Playwright tour test still begins within 3 m of `start` — it is data-driven and must still pass (Task 3).

---

### Task 1: Move the tour start to the Smile-Kreisel

**Files:** `future.js`, `tests/future.test.mjs`, `game.js`

**Interfaces:**
- Consumes: `HOCHRHEIN_COURSES` from `courses.js` (its checkpoints are `{ n, x, z }`; the one with `n === 'Smile-Kreisel'` is at 1270.0 / −148.0).
- Produces: `TOUR_DEFS.hochrhein.start = { x: 1265.4, z: -121.2, th: 1.246 }`.

- [ ] **Step 1: Write the failing test.** In `tests/future.test.mjs`, add `import { HOCHRHEIN_COURSES } from '../courses.js';` and replace the test `'the tour starts within a short drive of station 1'` (it pinned the old K295 start, which this issue retires) with:

```js
test('the tour starts at the Smile-Kreisel, facing south towards the Südspange (#1750)', () => {
  const { start, stations } = TOUR_DEFS.hochrhein;
  const smile = HOCHRHEIN_COURSES.flatMap(c => c.cps).find(c => c.n === 'Smile-Kreisel');
  assert.ok(smile, 'the Smile-Kreisel checkpoint exists');
  assert.ok(Math.hypot(start.x - smile.x, start.z - smile.z) < 35, start);
  assert.ok(Math.sin(start.th) > 0.9, start.th);                    // forward points south (z grows southwards)
  assert.ok(Math.hypot(start.x - stations[0].x, start.z - stations[0].z) < 1000);
});
```

- [ ] **Step 2: Run it, expect FAIL** — `node --test tests/future.test.mjs` → the new test fails on the 35 m check (old start is ≈ 620 m away).

- [ ] **Step 3: Implement.** In `future.js` set `start: { x: 1265.4, z: -121.2, th: 1.246 }` with a trailing comment `// #1750: on the Smile-Kreisel's south exit (Laufenburgerstrasse), facing south towards the Südspange`. Reword the block comment above `TOUR_DEFS` (lines 7–10): the tour now starts at the Smile-Kreisel, drives ≈ 615 m south on the Laufenburgerstrasse to the Südspange's K295 end (1528.2 / 409.2), then west along the Südspange; keep the polyline/anchor provenance sentence. In `game.js` (`startPose`, ≈ line 6773) change only the trailing comment `#582: the tour on the Südspange's K295 leg` to `#582/#1750: the tour at the Smile-Kreisel`.

- [ ] **Step 4: Run, expect PASS** — `node --test tests/*.test.mjs` → all pass.

- [ ] **Step 5: Commit** — `git commit -am "feat(future): the tour starts at the Smile-Kreisel (#1750)"`.

### Task 2: Changelog

**Files:** `CHANGELOG.md`

- [ ] **Step 1:** Under `## [Unreleased]` → `### Changed` (newest first) add:

```markdown
- `<TZ=Europe/Zurich date '+%F %H:%M'>` **Sisslerfeld tomorrow** now starts at the Sissler **Smile-Kreisel**: drive south on the Laufenburgerstrasse onto the **Südspange**.
```

- [ ] **Step 2: Commit** — `git commit -am "docs(changelog): tour starts at the Smile-Kreisel (#1750)"`, then push the branch before Task 3.

### Task 3: Verification

**Files:** none (verification only)

- [ ] **Step 1:** `node --test tests/*.test.mjs` — all PASS.
- [ ] **Step 2:** `pytest tests/test_future_mode.py -v` in the foreground (never backgrounded) — all PASS; `test_the_tour_leads_through_its_stations_and_ends_back_in_today` checks the car begins within 3 m of the new `start`.
- [ ] **Step 3:** In the same Playwright session (or a short script) start the tour (`?mode=future`), read `window.__mm.car()` and confirm `y` is at road level (no fall, no island) and the car sits on the exit leg.
