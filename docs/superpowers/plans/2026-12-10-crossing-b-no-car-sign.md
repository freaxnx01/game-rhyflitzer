# No-car sign at crossing B Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A decorative, future-only Fahrverbot sign with a „Bus, Velo gestattet“ plate at both ends of crossing B (Stein–Bad Säckingen).

**Architecture:** Placement is data plus pure maths in `rheinquerung.js` (`signAt`, `crossingSigns(c)`), unit-tested with `node --test`. `game.js` reuses the Südspange sign pieces (`signTextures`, `signPanel`, `poleTop`) through a small `signGroup` helper extracted from `roadSign`, and adds the groups to `FUTURE.group`.

**Tech Stack:** Vanilla JS ES modules, three.js, `node --test`, pytest + Playwright.

**Spec:** [`docs/superpowers/specs/2026-12-10-crossing-b-no-car-sign-design.md`](../specs/2026-12-10-crossing-b-no-car-sign-design.md)

## Global Constraints

- Future mode only: the signs go into `FUTURE.group`; nothing into `signs`, `ERA.group`, `ROAD_SIGNS` or `FUTURE.present`.
- Decorative: no collider, no `addOBB`/`pushOBB`, no penalty. Cars still drive over the crossing.
- Only crossing B (`stein`, `busOnly: true`); crossing A (`sisseln`) gets no sign.
- Plate text is German in-world signage, exactly `Bus, Velo gestattet`, not translated (`game.js:1838-1839`).
- `signAt: [4, 1.5]` on `stein`: 4 m in from each end, 1.5 m out past the kerb (`hw`).
- `rot` = the direction the face looks, `(cos rot, sin rot)` — `roadSign`'s convention. Right of heading `(vx, vz)` is `(-vz, vx)`.
- `roadSign`'s behaviour for the Südspange signs must not change.
- CHANGELOG entry: hand-written, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`, 1–3 bold keywords.

## Review Focus

- A crossing with `busOnly: true` but no `signAt` → no signs, no crash (`crossingSigns` returns `[]`).
- Future toggled off → signs hidden with `FUTURE.group`; `__mm.future().signsVisible` (present-only Südspange signs) is unaffected.
- Sign standing on the carriageway → each sign is more than `hw` from the crossing chain (tested in Task 1).
- Sign facing away from the driver → face looks back along the incoming direction (tested in Task 1).
- Language switch → plate text stays German; no entry in `FUTURE_SIGNS` needed.

---

### Task 1: Sign placement data and maths

**Files:** `rheinquerung.js`, `tests/rheinquerung.test.mjs`

**Interfaces:**
- Produces: `CROSSINGS` entry `stein` gains `signAt: [4, 1.5]`.
- Produces: `export function crossingSigns(c) -> Array<{ x: number, z: number, rot: number }>` in `rheinquerung.js`; `[]` unless `c.busOnly && c.signAt`; otherwise `[south, north]`.

- [ ] **Step 1: Write the failing tests** in `tests/rheinquerung.test.mjs` (add `crossingSigns` to the import):

```js
test('crossingSigns_roadCrossing_hasNoSign', () => {
  assert.deepEqual(crossingSigns(CROSSINGS.find((c) => c.id === 'sisseln')), []);
  assert.deepEqual(crossingSigns({ ...CROSSINGS[1], signAt: undefined }), []);
});

test('crossingSigns_busCrossing_oneSignAtEachEndBesideTheRoadFacingIncomingTraffic', () => {
  const c = CROSSINGS.find((k) => k.id === 'stein');
  assert.deepEqual(c.signAt, [4, 1.5]);
  const [south, north] = crossingSigns(c);
  const [[sx, sz], [tx, tz]] = c.approaches[0], sl = Math.hypot(tx - sx, tz - sz);
  const u0 = [(tx - sx) / sl, (tz - sz) / sl];
  const len = Math.hypot(c.b[0] - c.a[0], c.b[1] - c.a[1]), u = [(c.b[0] - c.a[0]) / len, (c.b[1] - c.a[1]) / len];
  const side = c.hw + 1.5;
  // south: 4 m up the approach, 1.5 m past the kerb on the right of northbound traffic, face looking back south
  assert.ok(Math.abs(south.x - (sx + u0[0] * 4 - u0[1] * side)) < 1e-9 && Math.abs(south.z - (sz + u0[1] * 4 + u0[0] * side)) < 1e-9);
  assert.ok(Math.cos(south.rot) * -u0[0] + Math.sin(south.rot) * -u0[1] > 0.999);
  // north: 4 m beyond the deck end b, on the right of southbound traffic, face looking north
  assert.ok(Math.abs(north.x - (c.b[0] + u[0] * 4 + u[1] * side)) < 1e-9 && Math.abs(north.z - (c.b[1] + u[1] * 4 - u[0] * side)) < 1e-9);
  assert.ok(Math.cos(north.rot) * u[0] + Math.sin(north.rot) * u[1] > 0.999);
  // never on the carriageway
  for (const s of [south, north]) assert.equal(crossingCorridor(c, s.x, s.z), false);
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `node --test tests/rheinquerung.test.mjs`
Expected: FAIL — `crossingSigns` is not exported.

- [ ] **Step 3: Implement** — add `signAt: [4, 1.5]` to the `stein` entry (with a one-line comment naming #1740) and `crossingSigns(c)` below `crossingBoard`, following the formulas in the spec's Design section.

- [ ] **Step 4: Run to verify they pass**

Run: `node --test tests/*.test.mjs`
Expected: all PASS (including the existing `CROSSINGS_bothCrossings_carryIdSourceAndBusRule`).

- [ ] **Step 5: Commit**

```bash
git add rheinquerung.js tests/rheinquerung.test.mjs
git commit -m "feat(future): place a no-car sign at both ends of crossing B (#1740)"
```

### Task 2: Build the signs in the future world

**Files:** `game.js`, `tests/test_future_rhine_crossings.py`

**Interfaces:**
- Consumes: `crossingSigns(c)` from Task 1.
- Produces: `signGroup(x, z, rot, build, panel) -> THREE.Group` (game.js, not exported) — pole sized by `poleTop(panel)`, `build(g, signTextures())`, positioned at `terrainH(x, z)`, `rotation.y = Math.PI / 2 - rot`, shadows on; it does **not** add the group anywhere.
- Produces: `crossingNoCarSign({ x, z, rot })` — adds one sign to `FUTURE.group` and pushes it to `CROSS.signs`.
- Produces: `__mm.futureCrossings()` gains `signs: CROSS.signs.length`.

- [ ] **Step 1: Write the failing assertion** in `test_crossings_exist_only_in_the_future_and_carry_the_car` (`tests/test_future_rhine_crossings.py`), next to the existing `on[...]` asserts:

```python
    assert on["signs"] == 2, on   # #1740: one no-car sign at each end of crossing B
```

- [ ] **Step 2: Run to verify it fails**

Run: `pytest tests/test_future_rhine_crossings.py -k exist_only -v`
Expected: FAIL with `KeyError: 'signs'`.

- [ ] **Step 3: Implement in `game.js`**
  - Import `crossingSigns` alongside the other `rheinquerung.js` imports (line ~119).
  - `signTextures()` (line ~1856): add `busVelo: plate(['Bus, Velo gestattet'], 512, 128)` to `SIGN_TEX`.
  - Extract `signGroup` from `roadSign` (line ~1866); `roadSign` keeps its parent choice, `FUTURE.present` and `ROAD_SIGNS` bookkeeping unchanged.
  - `const CROSS = { solids: [], signs: [] };` (line ~1987).
  - `crossingNoCarSign(s)`: `signGroup(s.x, s.z, s.rot, (g, T) => { signPanel(g, T.disc, 0.9, 0.9, 2.1); signPanel(g, T.busVelo, 1.2, 0.3, 1.45); }, { shape: 'disc', y: 2.1, d: 0.9 * 248 / 256 })`, add to `FUTURE.group`, push to `CROSS.signs`.
  - At the end of `futureCrossings()`: `for (const c of RHINE_CROSSINGS) for (const s of crossingSigns(c)) crossingNoCarSign(s);` — after `FUTURE_COLLECT = false`, so no solid is collected.
  - `__mm.futureCrossings` (line ~6275): add `signs: CROSS.signs.length`.

- [ ] **Step 4: Run to verify it passes**

Run: `pytest tests/test_future_rhine_crossings.py tests/test_future_mode.py -v`
Expected: all PASS (`after == off` still holds: `signs` is 2 in both).

- [ ] **Step 5: Commit**

```bash
git add game.js tests/test_future_rhine_crossings.py
git commit -m "feat(future): show the no-car sign at crossing B in the future mode (#1740)"
```

### Task 3: Changelog

**Files:** `CHANGELOG.md`

- [ ] **Step 1:** Under `## [Unreleased]` → `### Added`, newest first, add (timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`):

```markdown
- `<timestamp>` Am **Übergang Stein–Bad Säckingen** in „Sisslerfeld morgen“ steht jetzt an beiden Enden ein **Fahrverbot** mit der Zusatztafel „Bus, Velo gestattet“ — drüberfahren geht trotzdem.
```

- [ ] **Step 2: Commit**

```bash
git add CHANGELOG.md
git commit -m "docs(changelog): no-car sign at crossing B (#1740)"
```

### Task 4: Verification

**Files:** none (verification only)

- [ ] **Step 1:** `node --test tests/*.test.mjs` — all PASS.
- [ ] **Step 2:** `pytest tests/test_future_rhine_crossings.py tests/test_future_mode.py tests/test_cablecar.py -v` in the foreground — all PASS.
- [ ] **Step 3:** In a headless browser, with the future on, place the car on crossing B's south approach facing north (`__mm.place(-842, -312, -Math.PI/2)`) and confirm with a screenshot that the red-ring disc and the plate stand on the right verge; with the future off they are gone. Console has no errors.
