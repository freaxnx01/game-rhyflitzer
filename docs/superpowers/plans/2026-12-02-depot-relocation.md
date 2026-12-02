# Depot relocation (#1301) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** The vehicle depot stands on a quiet meadow at (400, 170), 229 m from the nearest public road, so driving past never builds it or loads a model.

**Architecture:** `depot.js` (pure) gets the new centre, smaller radii and two helpers (`depotStart`, `inDepot`). `landmarks.js` and `jumpToDepot` use the new point. `index.html` keeps trees out of the strip, lays a concrete slab like `yardGround` and hides it in 1952.

**Tech Stack:** vanilla JS ES modules, three.js (`index.html` only), `node --test`, Python Playwright.

**Spec:** `docs/superpowers/specs/2026-12-02-depot-relocation-design.md` (measurements, candidates, decisions).

## Global Constraints

- Use Test-Driven Development for every task: write a failing test first, watch it fail, implement minimally, verify green.
- Do not change `DEPOT.len` 130, `depth` 30, `near` 100, `nearMax`, `keep`, `keepMax`, `depotLayout`, covers or boarding.
- `depot.js` stays pure (no DOM, no three.js).
- `index.html` is one module: a new top-level `import` name must not collide with an existing top-level name (all browser tests would time out); grep first. Do not use a `const` above its declaration (TDZ): `DEPOT_S` is declared at ~line 8253, after the world build, so the slab uses its own early flag.
- Run only the targeted tests, never the full suite: `node --test tests/depot.test.mjs tests/landmarks.test.mjs` and `tests/test_depot.py`, `tests/test_tanker.py -k depot`, `tests/test_era_toggle.py -k depot`, `tests/test_jump.py`. Playwright needs `PW_CDP_ENDPOINT=http://192.168.1.120:9223`; run pytest as `/home/freax/repos/github/freaxnx01/public/game-rhyflitzer/pipeline/.venv/bin/python -m pytest` in the foreground.
- Never touch the depot's #1032 flicker logic.

## Task 1: depot.js constants and helpers

**Files:** `depot.js`, `tests/depot.test.mjs`

- [ ] **Step 1: failing tests** in `tests/depot.test.mjs`:
  - `DEPOT` centre is `(400, 170)`, `build` 190, `show` 180; invariant `show >= near + len/2` and `build >= show`.
  - `depotStart()` equals `{ x: 337.7, z: 170, th: 0 }` (`x - len/2 + 2.7`).
  - `inDepot(x, z, pad)` is true inside the strip plus `pad`, false outside (edge cases: just in and just out on each side).
  - Site test: read `data/world_hochrhein.json` (`fs.readFileSync`, `JSON.parse`); for every road with `cls` not in `service, footway, path, steps, cycleway, pedestrian` (a `pts` polyline), the distance from the strip centre to the polyline is greater than `DEPOT.build + 20`; no building `ring` vertex lies inside the strip grown by 20 m; no `forests` ring vertex or `parking` ring vertex inside it.
  - Replace the hard-coded old numbers in the existing layout test (`767.3`, `897.3`, `-92.5`, `-122.5`, lines ~29-35) with values derived from `DEPOT` (`x0 = DEPOT.x - DEPOT.len / 2` etc.), same assertions.
- [ ] **Step 2:** run `node --test tests/depot.test.mjs`, expect the new tests to fail.
- [ ] **Step 3:** in `depot.js` set `x: 400, z: 170, build: 190, show: 180`; add and export `depotStart(cfg = DEPOT)` and `inDepot(x, z, pad = 0, cfg = DEPOT)` with a one-line comment each; update the `DEPOT` comment (strip on a meadow, not the car park).
- [ ] **Step 4:** run again, expect green. Commit `feat(depot): new quiet site and smaller radii (#1301)`.

## Task 2: J entry and jumpToDepot

**Files:** `landmarks.js`, `tests/landmarks.test.mjs`, `index.html`

- [ ] **Step 1: failing test** in `tests/landmarks.test.mjs`: the `Fahrzeug-Depot` entry has `at` `[400, 170]`, `jump` deep-equal to `[depotStart().x, depotStart().z]`, gemeinde `Eiken`, and `landmarkEntries(...)` returns `{ n, g: 'Eiken', x: 400, z: 170, modern: true, j: [337.7, 170], depot: true }` (replace the old assertions at lines ~120-125; the title says "the DSM car park": reword to "the depot meadow").
- [ ] **Step 2:** run, expect fail.
- [ ] **Step 3:** `landmarks.js` line 43: `at: [400, 170], jump: [337.7, 170]`, comment updated (meadow west of the DSM site). `index.html` (~line 5389): `jumpToDepot = (name) => { const s = depotStart(); placeOnRoad(s.x, s.z, s.th, name); }`; add `depotStart, inDepot` to the `./depot.js` import (~line 1214) after grepping that both names are free.
- [ ] **Step 4:** run the node tests, expect green. Commit `feat(depot): J lands at the new depot (#1301)`.

## Task 3: trees keep out, slab, 1952

**Files:** `index.html`, `tests/test_depot.py`

- [ ] **Step 1: failing Playwright test** in `tests/test_depot.py` (one test, foreground): after start, `window.__mm.counts.depotGround` is an object with `x0 === 400 - 65 - 3`, `length === 136`, `width === 36`; `window.__mm.free(400, 170, 1)` is `false` (trees and props keep out of the strip); with the era switched to 1952 (`Control+y`, as `test_1952_hides_the_depot`) `window.__mm.counts.depotGround.visible === false`.
- [ ] **Step 2:** run `tests/test_depot.py -k ground`, expect fail.
- [ ] **Step 3:** in `index.html`: next to `YARD` (~line 2282) add `const DEPOT_ON = REGION.id === 'hochrhein' && !REGION.generated;` and make `DEPOT_S.on` use it; in `free()` add `if (DEPOT_ON && inDepot(x, z, rad + 3)) return false;`; add `depotGround()` modelled on `yardGround` (~line 2868): rectangle `x - len/2 - 3 … x + len/2 + 3`, `z - depth/2 - 3 … z + depth/2 + 3`, 5 m grid, 4 cm over `terrainH`, `TEX.concrete`, same polygon offset (-3), into `decals`, keep the mesh in a `let DEPOT_GROUND`, set `window.__mm.counts.depotGround = { x0, z0, length, width, lift: 0.04, visible: true }`; call it beside `yardGround(YARD)` (~line 3414) when `DEPOT_ON`. In `eraHideDepot()` and the `stepDepot` era branch set `DEPOT_GROUND.visible = !ERA.on` and update `counts.depotGround.visible`; make sure the way back from 1952 shows it again.
- [ ] **Step 4:** run the test, expect green. Commit `feat(depot): concrete slab, no trees, hidden in 1952 (#1301)`.

## Task 4: move the Playwright coordinates, add the pass-by test

**Files:** `tests/test_depot.py`, `tests/test_tanker.py`, `tests/test_era_toggle.py`

- [ ] **Step 1:** in `tests/test_depot.py` replace `832.3, -107.5` with module constants `DEPOT_X, DEPOT_Z = 400.0, 170.0` (also the `- 600`, `- 350` offsets: keep them relative to `DEPOT_X`; "350 m west" stays far); in `tests/test_tanker.py` set `DEPOT_X, DEPOT_Z = 400.0, 170.0`; in `tests/test_era_toggle.py` ~line 363 `sim(780, -107.5, ...)` becomes `sim(345, 170, ...)`.
- [ ] **Step 2: new failing test** in `tests/test_depot.py`: `sim(DEPOT_X, DEPOT_Z + 195, 0, 0, 0.1, [])` then a few frames: `depot().slots` is empty (not built: 195 m > build 190); then `sim(DEPOT_X, DEPOT_Z + 150, ...)` builds it (`slots.length > 0`). It pins the new `build` radius.
- [ ] **Step 3:** run `tests/test_depot.py`, `tests/test_tanker.py -k depot`, `tests/test_era_toggle.py -k depot`, `tests/test_jump.py` in the foreground; all green (fix only coordinates, never assertions, if one is red; after 3 failed attempts stop and report).
- [ ] **Step 4:** commit `test(depot): follow the depot to its new site (#1301)`.

## Task 5: CHANGELOG

**Files:** `CHANGELOG.md`

- [ ] **Step 1:** get the time: `TZ=Europe/Zurich date '+%F %H:%M'`.
- [ ] **Step 2:** under `## [Unreleased]` → `### Changed` (add that heading if it is missing, after `### Added`), newest first, German, 1-3 bold keywords, `Du`: `- \`<timestamp>\` Das **Fahrzeug-Depot** steht jetzt auf einer **ruhigen Wiese** westlich des DSM-Areals, weit weg von der Strasse: Wer vorbeifährt, ruckelt nicht mehr. Mit <kbd>J</kbd> kommst Du trotzdem direkt hin.`
- [ ] **Step 3:** commit `docs(changelog): depot relocation (#1301)`.

## Review Focus

- Pass-by safety: the data test in Task 1 and the 195 m / 150 m test in Task 4.
- TDZ and import-name collisions in `index.html`.
- The slab does not leak into 1952 and leaves no z-fighting with the field under it (offset -3 beats the field's -1).
