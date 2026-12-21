# Tour hint duration Implementation Plan (#2109)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** A future-tour station hint shows as long as its text needs to be read: `clamp(2 + length / 15, 8, 30)` seconds, instead of a fixed 10 s.

**Architecture:** A pure `tourHintSeconds(text)` and its constants in `future.js` (node-tested); `game.js` `arriveAtStation` measures the rendered text and sets the existing `TOUR_RUN.hintIn` countdown.

**Tech Stack:** Vanilla JS ES modules, `node --test`, Playwright (pytest) in the existing `tests/test_future_mode.py`.

**Spec:** `docs/superpowers/specs/2026-12-15-tour-hint-duration-design.md`

## Global Constraints

- `FUTURE_TOUR = { cpRadius: 8, hintCps: 15, hintPadS: 2, hintMinS: 8, hintMaxS: 30 }`; `hintS` is deleted, not kept as an alias.
- `tourLegHint`, `stepTour`'s countdown (sim `dt`) and `stepTourRide` stay unchanged.
- No new strings, no new Playwright file (no `tests/shard_durations.json` change).
- Browser checks run in the foreground, only the affected tests: `python3 -m pytest tests/test_future_mode.py -k "leads_through or goes_after"`.
- Buildless game: no package.json, no framework.

## Review Focus

- Length is counted on the rendered text (`[...text].length`), so umlauts count once.
- No remaining reader of `FUTURE_TOUR.hintS` (grep `hintS` over `*.js`, `tests/`).
- `__mm.tour()` only gains a field; existing assertions on it still hold.

---

### Task 1: Pure rule in `future.js` (TDD)

**Files:** `future.js`, `tests/future.test.mjs`

- [ ] **Step 1: Write the failing tests.** In `tests/future.test.mjs` import `tourHintSeconds`, replace the `hintS` assertions (lines 49 and 52) and add:

```js
test('tourHintSeconds (#2109): reading time follows the text, between 8 and 30 s', () => {
  assert.equal(tourHintSeconds(''), FUTURE_TOUR.hintMinS);
  assert.equal(tourHintSeconds('x'.repeat(40)), FUTURE_TOUR.hintMinS);     // 2 + 2.7 -> minimum
  assert.equal(tourHintSeconds('x'.repeat(1000)), FUTURE_TOUR.hintMaxS);
  assert.ok(Math.abs(tourHintSeconds(STRINGS.en.tourHintSisseln) - 17.73) < 0.05);
  assert.ok(tourHintSeconds(STRINGS.de.tourHintSisseln) > 17.5);
  assert.ok(tourHintSeconds(STRINGS.en.tourHintSuedspange) < 10 && tourHintSeconds(STRINGS.en.tourHintSuedspange) > 9);
});

test('tourHintSeconds: umlauts count once and the time never shrinks with more text', () => {
  assert.equal(tourHintSeconds('ü'.repeat(150)), tourHintSeconds('u'.repeat(150)));
  assert.ok(tourHintSeconds('x'.repeat(300)) >= tourHintSeconds('x'.repeat(200)));
});

test('tourLegHint (#1751): a station\'s hint shows while its time lasts, then the drive-to line', () => {
  assert.equal(tourLegHint(1, 17), 0);   // just arrived at station 1: its hint
  /* keep the other tourLegHint assertions of the old test as they are */
});
```

- [ ] **Step 2: Run, expect FAIL** (`tourHintSeconds` is not exported): `node --test tests/future.test.mjs`.
- [ ] **Step 3: Implement** in `future.js`: replace line 5's object (keep its comment's meaning, mention #2109) and add

```js
// #2109: how long a station's text shows: reading time of the rendered text, clamped.
export function tourHintSeconds(text) {
  const t = FUTURE_TOUR.hintPadS + [...String(text)].length / FUTURE_TOUR.hintCps;
  return Math.min(FUTURE_TOUR.hintMaxS, Math.max(FUTURE_TOUR.hintMinS, t));
}
```

- [ ] **Step 4: Run** `node --test tests/future.test.mjs` and expect PASS.

### Task 2: `game.js` uses the rule; Playwright assertion

**Files:** `game.js`, `tests/test_future_mode.py`

- [ ] **Step 1: Extend the test first.** In `test_the_tour_leads_through_its_stations_and_ends_back_in_today` read `window.__mm.tour().hintIn` right after each `arrive(...)` (extend `arrive` to return it, or evaluate beside it) and assert Südspange `8.5 < hintIn <= 10`, Sisseln `17 < hintIn <= 18.5`. Run it and expect FAIL (`hintIn` undefined).
- [ ] **Step 2: Implement.** In `game.js` import `tourHintSeconds` in the line-10 import; in `arriveAtStation` (≈ line 7157) replace the two lines setting and rendering the hint with

```js
  const text = stationHint(st);   // #2109: the rendered text decides how long it shows
  TOUR_RUN.hintIn = tourHintSeconds(text);
  renderTourHint(text);
```

  and add `hintIn: TOUR_RUN.hintIn` to the object `window.__mm.tour` returns (≈ line 7175). Update the comments that say `FUTURE_TOUR.hintS` (≈ 7152) to name `tourHintSeconds`.
- [ ] **Step 3: Run** `python3 -m pytest tests/test_future_mode.py -k "leads_through or goes_after" -x` and expect PASS (the `goes_after` test sets `tourSetHintIn(0.01)`, unaffected).
- [ ] **Step 4: Grep** `grep -rn "hintS" --include=*.js --include=*.py --include=*.mjs .` must show no `FUTURE_TOUR.hintS` left.

### Task 3: Changelog

**Files:** `CHANGELOG.md`

- [ ] **Step 1:** Under `## [Unreleased]` → `### Changed` (create the section if missing, after `### Added`) add, with the timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `<timestamp>` In **„Sisslerfeld morgen"** bleibt der Text einer Station jetzt so lange stehen, wie man zum **Lesen** braucht: kurze Texte rund 9 Sekunden, der lange Text zur **Rheinbrücke** knapp 18 Sekunden.
  - en: In **„Sisslerfeld morgen"** a station's text now stays up as long as it takes to **read**: short texts about 9 seconds, the long **Rhine bridge** text almost 18 seconds.
```

### Task 4: Verification

**Files:** none (verification only)

- [ ] **Step 1:** `node --test tests/*.test.mjs` all green (also `tests/strings.test.mjs`).
- [ ] **Step 2:** `python3 -m pytest tests/test_future_mode.py tests/test_cablecar.py -x` green, foreground. Check there are no console errors.
