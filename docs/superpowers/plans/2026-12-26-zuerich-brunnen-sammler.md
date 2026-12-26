# Zürich Brunnen-Sammler (#2686) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Driving up to one of Zürich's 975 fountains discovers it; the minimap, a counter and a list per Kreis show the progress.

**Architecture:** An offline tool bakes one small index of all drawn fountains with their city number and Kreis. A pure module holds finds, counts and storage; a UI module with injected DOM elements owns chip, panel and toast; `main.js` only wires them to the car, the keys and the minimap.

**Tech Stack:** Vanilla ES modules, 2D canvas (existing minimap), `node --test`, pytest + Playwright.

**Spec:** `docs/superpowers/specs/2026-12-26-zuerich-brunnen-sammler-design.md`; UI: `docs/design/zuerich-brunnen-sammler/wireframe.md` and `flow.md`.

## Global Constraints

- **Prerequisite:** the owner approved wireframe and flow in #2686, and #2685 (trams) is closed. If not, stop and say so.
- `main.js` moves under #2685: find the places by the symbols named here, not by line number.
- No new packages. `const`/`let` only. Pure modules import neither three.js nor the DOM.
- Reach 5 m. Storage keys `zh-fountains` and `zh-fountains-on`, never written at page load. Key `KeyC` (`KeyN` is nitro).
- Tile files and the return values of `placeFountains` and `fountainsForTiles` do not change.
- Player text in `de` and `en`, exactly as in the wireframe.
- The runner has no GPU browser: write the page tests, do not run them, never launch a local Chromium.
- Do not bump `version.js`.

## Review Focus

- `zh-fountains` holds broken JSON or something that is no array: empty progress, no exception (Task 2).
- A saved number that a new bake dropped: kept in storage, not counted (Task 2).
- The mode is switched off again while the index is still loading: it stays off (Task 4).
- The index fails to load once: a toast, and the next press works (Task 4).
- A focused chip and Space or Enter: the key must not switch the mode while driving (Task 4).

---

### Task 1: Fountain index

**Files:** `poc/webgpu-zuerich/js/zuerich-fountains.js`, `poc/webgpu-zuerich/tools/fountains.mjs`, `poc/webgpu-zuerich/data/fountain-index.json`, `tests/poc-zuerich-fountain-index.test.mjs`

**Interfaces:**
- Consumes: `placeFountains`, `neighbourhood`, `tileOfPoint`, `inGrid` (same module); `districtsOfPoints(points, prepared)` from `zuerich-districts.js`; `jump.json`'s `districts` is already prepared.
- Produces: `fountainIndex(list, tilesById, grid, kreisOf) -> [[number, x, z, kind, mat, water, kreis], ...]` with `kreisOf(x, z) -> number` (0 for none); CLI command `index --fountains F --data D --out O`.

- [ ] **Step 1: Write the failing test**

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fountainIndex } from '../poc/webgpu-zuerich/js/zuerich-fountains.js';

const DATA = new URL('../poc/webgpu-zuerich/data/', import.meta.url);
const read = (name) => JSON.parse(fs.readFileSync(new URL(name, DATA), 'utf8'));
const grid = { x0: 0, z0: 0, size: 500, cols: 1, rows: 1 };
const square = { ring: [[90, 90], [110, 90], [110, 110], [90, 110]] };

test('fountainIndex_KeepsNumberPlacesAndDropsInBuilding', () => {
  const tiles = new Map([['0_0', { roads: [], buildings: [square] }]]);
  const rows = fountainIndex([[10, 20, 1, 4, 0, '880.1'], [100, 100, 0, 0, 1, '7']], tiles, grid, () => 3);
  assert.deepEqual(rows, [['880.1', 10, 20, 1, 4, 0, 3]]);
});

test('fountainIndex_CommittedFile_MatchesTheTiles', () => {
  const doc = read('fountain-index.json');
  assert.equal(doc.format, 'FTI1');
  const drawn = fs.readdirSync(new URL('tiles/', DATA)).filter((name) => name.endsWith('.json'))
    .flatMap((name) => read(`tiles/${name}`).fountains ?? []).map(([x, z, , kind, mat, water]) => [x, z, kind, mat, water].join());
  assert.deepEqual(doc.fountains.map((row) => row.slice(1, 6).join()).sort(), drawn.sort());
  assert.equal(new Set(doc.fountains.map((row) => row[0])).size, doc.fountains.length);
  assert.ok(doc.fountains.every((row) => Number.isInteger(row[6]) && row[6] >= 0 && row[6] <= 12));
});
```

- [ ] **Step 2: Run it.** `node --test tests/poc-zuerich-fountain-index.test.mjs`. Expected: FAIL, no export `fountainIndex`.
- [ ] **Step 3: Implement `fountainIndex`.** Place each row alone (`placeFountains([row], roads, buildings)` against its own 3 x 3 neighbourhood), so its number stays known. Skip a row that places nothing or lands outside the grid.
- [ ] **Step 4: Add the `index` command** (`runIndex(args)`, also in `run` and the header comment). It reads `fountains.json`, all tiles, `index.json`'s `tile` and `jump.json`'s `districts`, and writes `{ format: 'FTI1', fountains }`. `kreisOf` takes the first Kreis `districtsOfPoints` gives, else 0. Then create the file:

```bash
node poc/webgpu-zuerich/tools/fountains.mjs index --fountains poc/webgpu-zuerich/data/fountains.json --data poc/webgpu-zuerich/data --out poc/webgpu-zuerich/data/fountain-index.json
```

Expected: 975 fountains, 147 of kind 2, 6 with Kreis 0; `git status` shows no changed tile.
- [ ] **Step 5: Run** `node --test tests/poc-zuerich-fountain-index.test.mjs tests/poc-zuerich-fountains.test.mjs`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(poc): bake an index of Zürich's fountains (#2686)`

### Task 2: Finds, counts and storage

**Files:** `poc/webgpu-zuerich/js/zuerich-fountain-hunt.js`, `tests/poc-zuerich-fountain-hunt.test.mjs`

**Interfaces:**
- Consumes: index rows of Task 1.
- Produces: `FOUND_REACH = 5`; `newFinds(rows, found, x, z) -> rows`; `countFinds(rows, found) -> { found, total, figures: { found, total }, kreise: [{ kreis, found, total }] }` (Kreise ascending, 0 last, only those with fountains); `loadFound(storage) -> Set<string>`; `saveFound(storage, found)`; `loadHuntOn(storage) -> boolean`; `saveHuntOn(storage, on)`; `miniDots(rows, found, box, pixels) -> [{ x, y, kind, found }]`; `huntStrings(lang)`; `findText(finds, lang) -> string`.

- [ ] **Step 1: Write the failing test**

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newFinds, countFinds, loadFound, saveFound, loadHuntOn, saveHuntOn, miniDots, findText } from '../poc/webgpu-zuerich/js/zuerich-fountain-hunt.js';

const rows = [['a', 0, 0, 0, 2, 1, 1], ['b', 20, 0, 2, 3, 1, 1], ['c', 40, 0, 1, 1, 0, 0]];
const storage = (start = {}) => {
  const data = { ...start };
  return { data, getItem: (key) => data[key] ?? null, setItem: (key, value) => { data[key] = value; } };
};
const blocked = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };

test('newFinds_WithinReachAndNotFoundYet', () => {
  assert.deepEqual(newFinds(rows, new Set(), 5, 0).map((row) => row[0]), ['a']);
  assert.deepEqual(newFinds(rows, new Set(), 5.1, 0), []);
  assert.deepEqual(newFinds(rows, new Set(['a']), 0, 0), []);
});

test('countFinds_TotalFiguresAndKreise_IgnoresUnknownNumbers', () => {
  assert.deepEqual(countFinds(rows, new Set(['b', 'gone'])), {
    found: 1, total: 3, figures: { found: 1, total: 1 },
    kreise: [{ kreis: 1, found: 1, total: 2 }, { kreis: 0, found: 0, total: 1 }]
  });
});

test('storage_RoundTripBrokenAndBlocked', () => {
  const store = storage();
  saveFound(store, new Set(['880.1', '7']));
  assert.deepEqual([...loadFound(store)].sort(), ['7', '880.1']);
  for (const bad of ['{', '{"a":1}', 'null', '5']) assert.equal(loadFound(storage({ 'zh-fountains': bad })).size, 0, bad);
  saveHuntOn(store, true);
  assert.equal(store.data['zh-fountains-on'], '1');
  assert.equal(loadHuntOn(store), true);
  assert.equal(loadHuntOn(storage()), false);
  assert.doesNotThrow(() => { saveFound(blocked, new Set()); saveHuntOn(blocked, true); });
  assert.equal(loadFound(blocked).size, 0);
  assert.equal(loadHuntOn(blocked), false);
});

test('miniDots_OnlyInsideTheBox_InPixels', () => {
  const box = { x0: -10, x1: 30, z0: -20, z1: 20 };
  assert.deepEqual(miniDots(rows, new Set(['b']), box, 200), [
    { x: 50, y: 100, kind: 0, found: false }, { x: 150, y: 100, kind: 2, found: true }
  ]);
});

test('findText_KindMaterialWater', () => {
  assert.equal(findText([rows[0]], 'de'), '⛲ Trogbrunnen · Beton · Wasser an');
  assert.equal(findText([rows[1]], 'en'), '★ Figure fountain · metal · water on');
  assert.equal(findText([rows[2], rows[0]], 'de'), '⛲ Säulenbrunnen · Naturstein · Wasser aus · +1');
  assert.equal(findText([['d', 0, 0, 0, 0, 1, 1]], 'en'), '⛲ Trough fountain · water on');
});
```

- [ ] **Step 2: Run it.** `node --test tests/poc-zuerich-fountain-hunt.test.mjs`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement the module.** Use `worldToMap` from `zuerich-map-math.js` for the dots. `huntStrings` returns:

| key | de | en |
|---|---|---|
| `title` | Brunnen | Fountains |
| `figures` | ★ Figuren | ★ Figures |
| `kreise` | Stadtkreise | City districts |
| `kreis` | Kreis | District |
| `outside` | Ausserhalb | Outside |
| `chip` | Brunnen-Sammler ein/aus (C) | Fountain hunt on/off (C) |
| `failed` | Brunnen konnten nicht geladen werden | The fountains could not be loaded |

Kinds de: Trogbrunnen, Säulenbrunnen, Figurenbrunnen; en: Trough fountain, Column fountain, Figure fountain. Materials 1-4 de: Naturstein, Beton, Metall, Holz; en: natural stone, concrete, metal, wood; 0 is left out. Water de: Wasser an / Wasser aus; en: water on / water off.
- [ ] **Step 4: Run the test again.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(poc): Zürich fountain finds, counts and storage (#2686)`

### Task 3: Dots on the minimap

**Files:** `poc/webgpu-zuerich/js/zuerich-map.js`, `tests/poc-zuerich-map-math.test.mjs`

**Interfaces:**
- Consumes: the dot objects of `miniDots`.
- Produces: `paintFountainDots(ctx, dots, pixels)` (exported); `createMaps` takes `dots = () => []`, called as `dots(box, pixels)`.

- [ ] **Step 1: Write the failing test** (append)

```js
import { paintFountainDots } from '../poc/webgpu-zuerich/js/zuerich-map.js';

test('paintFountainDots_ColourByKind_FigureLargerAndFoundOnTop', () => {
  const drawn = [];
  const ctx = {
    beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, stroke() {},
    arc(x, y, r) { drawn.push({ x, r }); }, fill() { drawn.push(this.fillStyle); }
  };
  paintFountainDots(ctx, [{ x: 1, y: 1, kind: 0, found: true }, { x: 2, y: 2, kind: 1, found: true }, { x: 3, y: 3, kind: 2, found: false }], 200);
  assert.deepEqual(drawn.filter((entry) => typeof entry === 'string'), ['#c3c8cf', '#4da3ff', '#35d0c0']);
  const star = [];
  paintFountainDots({ ...ctx, lineTo: (x, y) => star.push([x, y]), fill() { star.push(this.fillStyle); } }, [{ x: 50, y: 50, kind: 2, found: true }], 200);
  assert.equal(star.at(-1), '#ffd34d');
  assert.equal(star.length, 10);   // nine lineTo of a five-pointed star, then the fill
});
```

- [ ] **Step 2: Run it.** `node --test tests/poc-zuerich-map-math.test.mjs`. Expected: FAIL, no export `paintFountainDots`.
- [ ] **Step 3: Implement it.** Grey dots first. Radius `pixels * 0.018`, the star's outer radius `pixels * 0.04`. Edge `#0b0d12` for undiscovered, `#ffffff` for found. In `drawMini` paint them after the layer's `drawImage` and before `drawArrow`, with the same `miniView(car, MINI_SPAN)` box. Do not paint them into the rolling layer.
- [ ] **Step 4: Run** `node --test tests/poc-zuerich-map-math.test.mjs tests/poc-zuerich-map-green.test.mjs`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(poc): fountain dots on the Zürich minimap (#2686)`

### Task 4: Chip, panel, toast and wiring

**Files:** `poc/webgpu-zuerich/js/zuerich-fountain-ui.js`, `poc/webgpu-zuerich/js/main.js`, `poc/webgpu-zuerich/index.html`, `poc/webgpu-zuerich/css/style.css`, `tests/poc-zuerich-fountain-ui.test.mjs`, `tests/test_zuerich_fountain_hunt.py`, `tests/test_zuerich_touch.py`

**Interfaces:**
- Consumes: everything Task 2 produces; `createMaps({ dots })` of Task 3; `currentLang()` from `zuerich-streetview.js`.
- Produces: `createFountainHunt({ chip, panel, toast, storage, fetchIndex, lang }) -> { on, toggle(), restore(), step(x, z), dots(box, pixels), applyStrings(), reset(), state() }`. `fetchIndex()` resolves with the parsed file. `toggle()` and `restore()` return a promise that settles when the mode has switched or failed. `state()` is `{ on, ...countFinds }`, all counts 0 before the index is loaded. `panel` is `{ root, title, total, figuresLabel, figures, summary, list }`; `title`, `figuresLabel` and `summary` take the strings `title`, `figures` and `kreise`. The finds are read from storage each time the mode goes on.

- [ ] **Step 1: Write the failing node test**

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFountainHunt } from '../poc/webgpu-zuerich/js/zuerich-fountain-ui.js';

const element = () => ({
  textContent: '', title: '', hidden: true, attributes: {}, listeners: {}, blurred: 0,
  classList: { add() {}, remove() {} },
  setAttribute(name, value) { this.attributes[name] = value; },
  addEventListener(type, listener) { this.listeners[type] = listener; },
  blur() { this.blurred++; }
});
const index = { format: 'FTI1', fountains: [['a', 0, 0, 0, 2, 1, 1], ['b', 20, 0, 2, 3, 1, 1]] };

function setup({ fetchIndex = async () => index, data = {} } = {}) {
  const chip = element(), toast = element();
  const panel = Object.fromEntries(['root', 'title', 'total', 'figuresLabel', 'figures', 'summary', 'list'].map((name) => [name, element()]));
  const storage = { getItem: (key) => data[key] ?? null, setItem: (key, value) => { data[key] = value; } };
  return { chip, toast, panel, data, hunt: createFountainHunt({ chip, panel, toast, storage, fetchIndex, lang: () => 'de' }) };
}

test('hunt_ToggleThenDriveUp_CountsSavesAndToasts', async () => {
  const { chip, toast, panel, data, hunt } = setup();
  hunt.step(0, 0);
  assert.deepEqual(data, {});   // off: nothing is found or written
  await hunt.toggle();
  assert.equal(chip.textContent, '⛲ 0 / 2');
  assert.equal(panel.root.hidden, false);
  hunt.step(1, 0);
  assert.equal(chip.textContent, '⛲ 1 / 2');
  assert.equal(panel.total.textContent, '1 / 2');
  assert.equal(panel.figures.textContent, '0 / 1');
  assert.equal(panel.figuresLabel.textContent, '★ Figuren');
  assert.equal(toast.textContent, '⛲ Trogbrunnen · Beton · Wasser an');
  assert.deepEqual(JSON.parse(data['zh-fountains']), ['a']);
  await hunt.toggle();
  assert.equal(chip.textContent, '⛲');
  assert.equal(panel.root.hidden, true);
  assert.deepEqual(hunt.dots({ x0: -9, x1: 9, z0: -9, z1: 9 }, 100), []);
  assert.equal(data['zh-fountains-on'], '0');
});

test('hunt_Restore_RemembersWithoutWriting', async () => {
  const kept = setup({ data: { 'zh-fountains-on': '1', 'zh-fountains': '["b"]' } });
  await kept.hunt.restore();
  assert.equal(kept.chip.textContent, '⛲ 1 / 2');
  const fresh = setup();
  await fresh.hunt.restore();
  assert.equal(fresh.hunt.on, false);
  assert.deepEqual(fresh.data, {});
});

test('hunt_FailedFetch_ToastStaysOffAndRetries', async () => {
  let calls = 0;
  const { toast, hunt } = setup({ fetchIndex: async () => { if (calls++ === 0) throw new Error('404'); return index; } });
  await hunt.toggle();
  assert.equal(hunt.on, false);
  assert.equal(toast.textContent, 'Brunnen konnten nicht geladen werden');
  await hunt.toggle();
  assert.equal(hunt.on, true);
});

test('hunt_ToggledOffWhileLoading_StaysOff', async () => {
  let arrive;
  const { hunt } = setup({ fetchIndex: () => new Promise((resolve) => { arrive = resolve; }) });
  const first = hunt.toggle();
  const second = hunt.toggle();
  arrive(index);
  await Promise.all([first, second]);
  assert.equal(hunt.on, false);
});

test('hunt_ChipClick_TogglesAndGivesUpFocus_ResetClears', async () => {
  const { chip, data, hunt } = setup();
  await hunt.toggle();
  hunt.step(0, 0);
  const before = { ...data };
  hunt.reset();
  assert.equal(hunt.on, false);
  assert.equal(hunt.state().found, 0);
  assert.deepEqual(data, before);   // the page's reset wipes the zh- keys itself
  await chip.listeners.click();
  assert.equal(hunt.on, true);
  assert.equal(chip.blurred, 1);
});
```

- [ ] **Step 2: Run it.** `node --test tests/poc-zuerich-fountain-ui.test.mjs`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement `createFountainHunt`.** The toast shows for 2500 ms (`show` class); `unref?.()` its timer so node ends. `list.textContent` gets one line per Kreis, `Kreis 1  41 / 127`, joined by `\n` (CSS `white-space: pre-line`). The chip carries `aria-pressed`, `title` and `aria-label`. Update the DOM only on a find, a switch or a language change, never per frame. A rejected fetch is not cached.
- [ ] **Step 4: Run it again.** Expected: PASS.
- [ ] **Step 5: Markup and CSS,** as in the wireframe. `#fountain-btn` (`panel fountain-btn`) is the first child of `.hud-top-right`. `#fountain-panel` (`hud panel fountain-panel`, `hidden`) is fixed at top 116 px, left 12 px, width 200 px, `pointer-events: auto`, `max-height: calc(100vh - 380px)` (on a coarse pointer `calc(100vh - 560px)`, the minimap sits higher there), scrolling; it holds `#fountain-title`, `#fountain-total`, `#fountain-figures-label`, `#fountain-figures` and `<details><summary id="fountain-kreise"></summary><div id="fountain-list"></div></details>`. `#fountain-toast` (`hud panel fountain-toast`, `role="status"`, `aria-live="polite"`) is centred at bottom 110 px, 14 px text. Add `#hint-fountains` (`<kbd>C</kbd> <span></span>`) to the hint line. `[hidden]` must win over `display`. Hide the panel at `max-height: 500px`. Below 720 px `.hud-top-right` wraps to the right.
- [ ] **Step 6: Wire `main.js`.**
  - Create the hunt before `createMaps`; pass `dots: hunt.dots`; `fetchIndex` reads `${DATA_URL}fountain-index.json` through `fetchOk`.
  - `KeyC` in the keydown chain calls `hunt.toggle()` and returns.
  - In the animation loop, after `car.update`: `if (!flight.on && !pilot) hunt.step(car.root.position.x, car.root.position.z)`.
  - After the first frame, beside `loadHorizon()`: `hunt.restore()`.
  - `gg-langchange` calls `hunt.applyStrings()` and sets the hint text.
  - `resetPlainState` calls `hunt.reset()` before it wipes the `zh-` keys.
  - Test hook `__poc.fountainHunt`: `{ toggle, state }`.
- [ ] **Step 7: Write the page test** `tests/test_zuerich_fountain_hunt.py`. Take the fixture shape of `tests/test_zuerich_metre_grid.py` (both backends, same skips).
  - `test_fountains_defaultOff_keyToggles`: `state().on` is false and no `zh-fountains*` key exists; after `KeyC` it is true, the chip ends in `/ 975` and `#fountain-panel` is visible.
  - `test_fountains_beamNextToOne_isFound`: read the index file, sort by distance to the car; for up to 5 rows `__poc.setPose({ x: x + 3.5, z, th: 0 })`, wait 3 frames, stop when `state().found >= 1`. Assert it was reached, the toast is not empty and `zh-fountains` holds a number. Then `__poc.reset()`: `found` is 0 and no `zh-fountains*` key is left.
  - `test_fountains_flying_findsNothing`: with the mode on, press `KeyF`, `setPose` onto a row's x/z, wait 3 frames: `found` is unchanged.
- [ ] **Step 8: Touch test.** In `tests/test_zuerich_touch.py` add `#fountain-btn` and `#fountain-panel` to `HUD`, and switch the mode on (`__poc.fountainHunt.toggle()`) at the start of `test_controls_cover_nothing`, off at its end.
- [ ] **Step 9: Run** `node --test tests/*.test.mjs`. Expected: PASS. Do not run the page tests; name them in the PR as run by CI's GPU shards.
- [ ] **Step 10: Commit** `feat(poc): Zürich Brunnen-Sammler mode (#2686)`

### Task 5: README and changelog

**Files:** `poc/webgpu-zuerich/README.md`, `poc/webgpu-zuerich/CHANGELOG.md`

- [ ] **Step 1: README.** Add `### Brunnen-Sammler (#2686)` under "Fountains (#1720)": the switch, the 5 m rule, what never counts, both storage keys, the index format and `__poc.fountainHunt`. Add the `index` command after `apply` in both places that list the fountain commands, with the note that it must follow every `apply`.
- [ ] **Step 2: Changelog.** Newest first under `[Unreleased]` / `### Added`, time from `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `<time>` Neu: der **Brunnen-Sammler**. <kbd>C</kbd> oder ein Tipp auf ⛲ schaltet ihn ein: unentdeckte **Brunnen** sind graue Punkte auf der Minikarte, und wer nahe genug heranfährt, hat sie gefunden. Der Zähler läuft für die ganze Stadt und je **Stadtkreis**, Figurenbrunnen zählen als besondere Funde, und der Stand bleibt gespeichert.
  - en: New: the **fountain hunt**. <kbd>C</kbd> or a tap on ⛲ switches it on: undiscovered **fountains** are grey dots on the minimap, and driving close enough finds them. The counter runs for the whole city and per **district**, figure fountains count as special finds, and your progress is kept.
```

- [ ] **Step 3: Run** `node --test tests/*.test.mjs`. Expected: PASS.
- [ ] **Step 4: Commit** `docs(poc): document the Zürich Brunnen-Sammler (#2686)`
