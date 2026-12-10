# Rhine bridge Sisseln as a tour station — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The future-mode tour gains a station on the planned Rhine bridge Sisseln, before the cable car (#1752).

**Architecture:** One data entry in `TOUR_DEFS.hochrhein.stations` (pure module `future.js`) plus one string key in
`strings.js`. `game.js` iterates the stations array and needs no logic change.

**Tech Stack:** Vanilla JS ES modules, `node --test`, pytest + Playwright.

**Spec:** `docs/superpowers/specs/2026-12-10-future-tour-crossing-station-design.md`

## Global Constraints

- New station, exactly: `{ id: 'sisseln', x: 1356.0, z: -226.0, hint: 'tourHintSisseln' }`, inserted between `bachem` and `seilbahn`. Order: `['suedspange', 'bachem', 'sisseln', 'seilbahn']`.
- `seilbahn` stays last and keeps `endsOnArrival: true`; `start` is not touched (#1750 owns it).
- EN `tourHintSisseln`: `A road bridge over the Rhine to Germany is planned here, reserved in the cantonal structure plan. Further west, a crossing between Stein and Bad Säckingen is planned for buses, bikes and pedestrians only. Both positions are approximate.`
- DE `tourHintSisseln`: `Hier ist eine Strassenbrücke über den Rhein nach Deutschland geplant, gesichert im kantonalen Richtplan. Weiter westlich ist zwischen Stein und Bad Säckingen eine Querung nur für Bus, Velo und Fussgänger geplant. Beide Lagen sind geschätzt.`
- No `game.js` logic change. No change to `rheinquerung.js`.
- CHANGELOG entry hand-written, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`.

## Review Focus

- The station lies on crossing A's south approach, so the marker stands on the drawn road — pinned in Task 1.
- The cable car is still the last station and still ends the tour on arrival — pinned in Task 1 (unit) and Task 2 (browser).
- The hint after the Sisseln station is the crossing text, not the Bachem text — pinned in Task 2.
- The DE hint has real umlauts and Swiss `ss` — checked by reading Task 1's diff.

---

### Task 1: The Sisseln station in the tour data and its hint

**Files:** `future.js`, `strings.js`, `tests/future.test.mjs`

**Interfaces:**
- Consumes: `CROSSINGS` from `rheinquerung.js` (entry `id: 'sisseln'`, `approaches[0] = [[1360, -152], [1352, -300]]`, `hw: 4.5`).
- Produces: `TOUR_DEFS.hochrhein.stations[2] = { id: 'sisseln', x: 1356.0, z: -226.0, hint: 'tourHintSisseln' }`; string key `tourHintSisseln` (EN + DE, plain string).

- [ ] **Step 1: Write the failing tests.** In `tests/future.test.mjs`, add `import { CROSSINGS } from '../rheinquerung.js';` and `import { STRINGS } from '../strings.js';`. Change the first test's expectations and add two tests:

```js
test('the Hochrhein tour leads to the Südspange, Bachem, the Rhine bridge Sisseln, the cable car last (#581, #1752)', () => {
  const def = tourFor({ id: 'hochrhein' });
  assert.equal(def, TOUR_DEFS.hochrhein);
  assert.deepEqual(def.stations.map(s => s.id), ['suedspange', 'bachem', 'sisseln', 'seilbahn']);
  assert.deepEqual(def.stations.map(s => s.hint), ['tourHintSuedspange', 'tourHintBachem', 'tourHintSisseln', 'tourHintSeilbahn']);
});

test('the Sisseln station stands on the bridge\'s south approach, short of the deck (#1752)', () => {
  const st = TOUR_DEFS.hochrhein.stations.find(s => s.id === 'sisseln');
  const c = CROSSINGS.find(c => c.id === 'sisseln');
  const [[ax, az], [bx, bz]] = c.approaches[0];
  const dx = bx - ax, dz = bz - az, t = ((st.x - ax) * dx + (st.z - az) * dz) / (dx * dx + dz * dz);
  assert.ok(t > 0.2 && t < 0.8, t);                                              // on the approach, not on the deck
  assert.ok(Math.hypot(st.x - ax - dx * t, st.z - az - dz * t) <= c.hw, st);    // on the road surface
});

test('the Sisseln hint exists in EN and DE and names both crossings (#1752)', () => {
  for (const lang of ['en', 'de']) {
    const s = STRINGS[lang].tourHintSisseln;
    assert.equal(typeof s, 'string', lang);
    assert.ok(s.includes('Stein') && s.includes('Bad Säckingen'), s);
  }
});
```

In `'tourDone (#581): …'` change the indices so the last station is 3: `tourDone(def, 1, false) === false`, `tourDone(def, 3, false) === false`, `tourDone(def, 3, true) === true`, `tourDone(def, 2, true) === false`. In `'the cable-car station lies on the road …'` read the station as `TOUR_DEFS.hochrhein.stations.at(-1)` and also assert `st.id === 'seilbahn'`.

- [ ] **Step 2: Run, expect FAIL** — `node --test tests/future.test.mjs` → order, approach and hint tests fail.

- [ ] **Step 3: Implement.** In `future.js` insert the station (Global Constraints) between `bachem` and `seilbahn` with a comment `// #1752: on the south approach of the planned Rhine bridge Sisseln (rheinquerung.js CROSSINGS[0]), past its board, the deck ahead`. In the comment above the `seilbahn` entry nothing changes. In `strings.js` add `tourHintSisseln` right after `tourHintBachem` in the EN block (≈ line 254) and the DE block (≈ line 1333), text verbatim from Global Constraints, trailing comment `// #1752`.

- [ ] **Step 4: Run, expect PASS** — `node --test tests/*.test.mjs` → all pass (also any strings key-parity test).

- [ ] **Step 5: Commit** — `git commit -am "feat(future): the Rhine bridge Sisseln as a tour station (#1752)"`.

### Task 2: The browser tour walks four stations

**Files:** `tests/test_future_mode.py`

**Interfaces:**
- Consumes: Task 1's station order; the existing helpers `start_tour`, `arrive(page, station, k)`, `ride(page)`.

- [ ] **Step 1: Update the test.** In `test_the_tour_leads_through_its_stations_and_ends_back_in_today`: after the Bachem arrival add `hints.append(arrive(page, tour["stations"][2], 3))` and make the cable-car arrival `arrive(page, tour["stations"][3], 4)` (keep its `#581` comment). Change `begin["tour"]["of"] == 3` → `4`, `begin["pips"] == 3` → `4`, `toast1 == "Station 1/3"` → `"Station 1/4"`. Add after the Bachem hint assertion:

```python
    assert "road bridge over the Rhine" in hints[2] and "Bad Säckingen" in hints[2] and "approximate" in hints[2], hints   # tourHintSisseln (#1752)
```

- [ ] **Step 2: Commit and push the branch before running** — `git commit -am "test(future): the tour walks the Sisseln station (#1752)" && git push`.

- [ ] **Step 3: Run in the foreground** — `pytest tests/test_future_mode.py -v` (timeout ≥ 10 min, never backgrounded) → all pass. If the Sisseln arrival times out, check with `__mm.future().on` that the future is on and that `__mm.place(1356, -226, 0)` puts the car within 8 m of the station.

### Task 3: Docs and changelog

**Files:** `CHANGELOG.md`, `docs/superpowers/specs/2026-12-10-future-rhine-crossings-design.md`

- [ ] **Step 1: Changelog.** Under `## [Unreleased]` → `### Added`, newest first:
  ``- `<TZ=Europe/Zurich date '+%F %H:%M'>` The **Sisslerfeld tomorrow** tour now stops at the planned **Rhine bridge Sisseln** before the cable car, and tells you about the second crossing between Stein and Bad Säckingen.``
- [ ] **Step 2: Crossings spec.** In `2026-12-10-future-rhine-crossings-design.md`, append to the `**Tour:** no new station …` bullet: ` Superseded by #1752 (spec 2026-12-10-future-tour-crossing-station-design.md): crossing A is now a station before the cable car.`
- [ ] **Step 3: Commit** — `git commit -am "docs(future): changelog and crossings spec for the Sisseln station (#1752)"`.
