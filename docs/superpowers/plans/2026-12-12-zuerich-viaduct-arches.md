# Zürich PoC: Im Viadukt arches under the rail deck — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Buildings under a rail-bridge deck (the Im Viadukt arches) are drawn flat up to the deck's underside instead of as gable houses that the rails run through.

**Architecture:** One pure rule (`js/zuerich-under-deck.js`) decides per building from the bridge tracks' seat heights and the ground. `cutWorld` applies it for every future regeneration; a one-off node tool applies the same rule to the checked-in `data/tiles/*.json` now (the full world is only on agent-jobs, so the tiles cannot be regenerated in CI).

**Tech Stack:** Vanilla ES modules, `node --test`, no new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-12-zuerich-viaduct-arches-design.md`

## Global Constraints

- Buildless PoC: no package, bundler or dependency added.
- Only `kind === "bridge"` tracks count; a building needs `MIN_DECK_SAMPLES = 2` of their samples inside its ring.
- Deck underside = lowest inside sample `ys` − `TRACK.slab` (1.2, `js/zuerich-rail.js`); ground = `groundAt(...ringCentre(ring))`.
- `clearance < MIN_HEIGHT` (2.4, `js/zuerich-building-facts.js`) → building dropped; else `roof: "flat"`, `h` = clearance rounded to 0.1, `rh: 0`, `deck: true`.
- Every other building stays byte-identical in the tile files; tile JSON is written as `JSON.stringify(json)` (no spaces), as `tools/tile-world.mjs` does.
- `far.json` is not patched.
- CHANGELOG entry under `[Unreleased]`, timestamp `TZ=Europe/Zurich date '+%F %H:%M'`, written for the player.

## Review Focus

- A building crossed by only one bridge sample (a track grazing a corner) stays unchanged — pinned in Task 1.
- A ground track's raised samples (5_5, id 111516675) never count — pinned in Task 1 and Task 3.
- Running the patch tool twice changes nothing the second time — pinned in Task 2.
- A building whose deck is under 2.4 m over the ground is dropped, not drawn through the slab — pinned in Task 1.
- Buildings away from the viaduct are untouched by the patch — pinned in Task 3 (count of changed buildings is exactly 45).

---

### Task 1: The under-deck rule

**Files:** `poc/webgpu-zuerich/js/zuerich-under-deck.js`, `tests/poc-zuerich-under-deck.test.mjs`

**Interfaces:**
- Consumes: `TRACK` from `js/zuerich-rail.js`; `MIN_HEIGHT`, `ringCentre` from `js/zuerich-building-facts.js`; `pointInRing(x, z, ring)` from `js/zuerich-geom.js`.
- Produces:
  - `export const MIN_DECK_SAMPLES = 2`
  - `export function deckSamplesIn(ring, tracks): number[]` — `ys[i]` of each `kind === 'bridge'` track sample `pts[i]` inside `ring`.
  - `export function underDeck(building, tracks, groundAt): object | null` — same object if not under a deck; `null` if dropped; else a copy `{ ...building, roof: 'flat', h, rh: 0, deck: true }`.
  - `export function underDeckAll(buildings, tracks, groundAt): { buildings, changed: number[], dropped: number[] }` (ids).

- [ ] **Step 1: Write the failing tests** (synthetic square ring `[[0,0],[10,0],[10,8],[0,8]]`, flat ground 10)

```js
const ring = [[0, 0], [10, 0], [10, 8], [0, 8]];
const house = { id: 1, h: 12.5, rh: 3.6, roof: 'gable', rect: [5, 4, 10, 8, 0], ring };
const bridge = (ys) => ({ kind: 'bridge', pts: ys.map((_, i) => [1 + i * 2, 4]), ys });
const ground = () => 10;

test('underDeck_bridgeOverHouse_flatUpToSlabUnderside', () => {
  const out = underDeck(house, [bridge([26.5, 26.7, 26.9])], ground);
  assert.equal(out.roof, 'flat'); assert.equal(out.rh, 0); assert.equal(out.deck, true);
  assert.equal(out.h, 15.3);                    // 26.5 - 1.2 - 10
  assert.equal(house.roof, 'gable');           // input not mutated
});
test('underDeck_oneSampleInside_unchanged', () => {
  assert.equal(underDeck(house, [{ kind: 'bridge', pts: [[5, 4], [50, 4]], ys: [26, 26] }], ground), house);
});
test('underDeck_groundTrackRaised_unchanged', () => {
  assert.equal(underDeck(house, [{ ...bridge([26, 26, 26]), kind: 'ground' }], ground), house);
});
test('underDeck_deckBelowMinHeight_dropped', () => {
  assert.equal(underDeck(house, [bridge([13.5, 13.5])], ground), null);   // clearance 2.3 < 2.4
});
test('underDeckAll_reportsChangedAndDropped', () => {
  const other = { ...house, id: 2, ring: ring.map(([x, z]) => [x + 100, z]) };
  const r = underDeckAll([house, other], [bridge([26.5, 26.5])], ground);
  assert.deepEqual(r.changed, [1]); assert.deepEqual(r.dropped, []);
  assert.equal(r.buildings[1], other);
});
```

- [ ] **Step 2: Run** `node --test tests/poc-zuerich-under-deck.test.mjs` — Expected: FAIL (module not found).

- [ ] **Step 3: Implement the module** with the interfaces above; header comment names #1788 and why (the DSM measures the deck, not the arch roofs). Round `h` with `Math.round(clearance * 10) / 10`.

- [ ] **Step 4: Run** `node --test tests/poc-zuerich-under-deck.test.mjs` — Expected: PASS.

- [ ] **Step 5: Commit** `feat(poc): draw buildings under a rail deck flat up to the deck (#1788)`

### Task 2: Apply the rule in the tile cut and patch the checked-in tiles

**Files:** `poc/webgpu-zuerich/js/zuerich-tile-cut.js`, `poc/webgpu-zuerich/tools/under-deck-tiles.mjs`, `poc/webgpu-zuerich/data/tiles/3_1.json`, `poc/webgpu-zuerich/data/tiles/4_2.json`, `poc/webgpu-zuerich/data/tiles/5_1.json`, `poc/webgpu-zuerich/data/tiles/5_2.json`, `poc/webgpu-zuerich/data/tiles/5_3.json`, `poc/webgpu-zuerich/data/tiles/6_1.json`, `tests/poc-zuerich-under-deck.test.mjs`

**Interfaces:**
- Consumes: `underDeckAll` (Task 1); `parseZth` from `js/zuerich-zth.js`; `heightAt` from `js/zuerich-geom.js`.
- Produces: `export function patchTiles(tiles): { changed: number[], dropped: number[] }` in `tools/under-deck-tiles.mjs`, where `tiles` is `Map<id, { json, zth }>` (`zth` parsed); mutates `json.buildings` per tile. The CLI part (`node tools/under-deck-tiles.mjs [dir]`, default `../data`) only runs when the file is the entry point (`import.meta.url === pathToFileURL(process.argv[1]).href`), reads all tiles, calls `patchTiles`, writes changed tile JSONs, prints changed and dropped ids.

- [ ] **Step 1: Write the failing test** — `patchTiles_secondRun_changesNothing`: load tiles `5_1`, `5_2`, `6_1` from `poc/webgpu-zuerich/data/tiles/` into a Map, run `patchTiles` twice; the second result has `changed` empty or every id in it already `deck: true` with the same `h` (compare `JSON.stringify` of each tile's buildings before and after the second run: equal).

- [ ] **Step 2: Run** `node --test tests/poc-zuerich-under-deck.test.mjs` — Expected: FAIL (no `patchTiles`).

- [ ] **Step 3: Implement `patchTiles`** — gather every tile's `rail.tracks` with `kind === 'bridge'` into one list first (a building's home tile often lacks the track over it: arches in 6_1, track 28 in 5_2), then per tile `underDeckAll(json.buildings, tracks, (x, z) => heightAt(zth, x, z))`. Make a second run a no-op: a building that is already `deck: true` and whose recomputed `h` equals its own is left as the same object and not reported.

- [ ] **Step 4: Wire `cutWorld`** — in `js/zuerich-tile-cut.js`, right after step 3 (`homeRail(...)`, ~line 389) and before the building loop of step 4: `buildings = underDeckAll(buildings, rail.tracks, groundAt).buildings;` (make `buildings` a `let`). Add a numbered comment line `// 3b. buildings under a rail deck (#1788)`.

- [ ] **Step 5: Run the tool** from `poc/webgpu-zuerich/`: `node tools/under-deck-tiles.mjs` — Expected: 45 ids changed (41 `Viaduktstrasse` arches, `39607099`, `368281518`, `1135810782`, `1143803509`, `107044916`), dropped printed (expected none; report any). Then `git diff --stat poc/webgpu-zuerich/data/tiles` touches only `3_1`, `4_2`, `5_1`, `5_2`, `5_3`, `6_1` (the home tiles of those buildings).

- [ ] **Step 6: Run** `node --test tests/poc-zuerich-*.test.mjs` — Expected: PASS.

- [ ] **Step 7: Commit** `feat(poc): flatten the Im Viadukt arches under the rail deck in the tiles (#1788)`

### Task 3: Pin the real viaduct in a test, document it

**Files:** `tests/poc-zuerich-under-deck.test.mjs`, `poc/webgpu-zuerich/README.md`, `CHANGELOG.md`

**Interfaces:**
- Consumes: `deckSamplesIn` (Task 1); the patched tiles (Task 2); `TRACK` from `js/zuerich-rail.js`.

- [ ] **Step 1: Write the tests against the checked-in tiles** (load all `data/tiles/*.json` and `.zth`):
  - `checkedInTiles_buildingsUnderBridgeDeck_flatAndMeetTheDeck`: every building with ≥ 2 `deckSamplesIn` over all bridge tracks has `roof === 'flat'`, `deck === true`, and `|ground + h − (min(samples) − TRACK.slab)| ≤ 0.1`, ground from its home tile's zth at `ringCentre`.
  - `checkedInTiles_viaduktstrasse25_flatAt13_4`: building `374528975` in `6_1` has `roof === 'flat'` and `Math.abs(h - 13.4) <= 0.1`.
  - `checkedInTiles_deckBuildings_exactly45`: the count of `deck: true` buildings over all tiles is 45, and `111516675` (5_5, under a raised ground track) has no `deck` flag.

- [ ] **Step 2: Run** `node --test tests/poc-zuerich-under-deck.test.mjs` — Expected: PASS (Task 2 already patched the data; if a test fails, fix the rule or the tool, not the test).

- [ ] **Step 3: README** — in `poc/webgpu-zuerich/README.md`, "Railway tracks" bullet list, add a bullet: buildings under a rail-bridge deck (the Im Viadukt arches, the Markthalle; 45 in the frame) are drawn flat up to the slab's underside (`js/zuerich-under-deck.js`, #1788): the surface model measures the deck there, not their roofs, and gave them gables the rails ran through. Applied in `cutWorld`; the checked-in tiles were patched with `tools/under-deck-tiles.mjs`; `far.json` keeps the old boxes until the next regeneration.

- [ ] **Step 4: CHANGELOG** — under `## [Unreleased]` → `### Fixed` (create the heading if missing), newest first:
  ``- `<TZ=Europe/Zurich date '+%F %H:%M'>` **Zürich PoC**: the arches of **Im Viadukt** in Kreis 5 are now a **flat viaduct** under the railway; no more gable roofs with the rails running through them.``

- [ ] **Step 5: Commit** `test(poc): pin the Im Viadukt arches under the deck; docs (#1788)`

### Task 4: Look at the spot and record the trees probe

**Files:** `docs/ai-notes/feedback/2026-12-10-zuerich-live.md`

- [ ] **Step 1:** Push the branch first. Then, in the foreground (never in the background), take a headless shot at the spot with the existing Playwright tests' setup (`tests/test_poc_webgpu_zuerich.py` shows how the page is served and driven): `__poc.setPose({ x: -1334, z: -1741, th: <facing the arches> })`, wait for `__poc.waitTiles()`, screenshot. Expected: the arch row is flat-topped under the rail slab, no gable through the rails.
- [ ] **Step 2:** Append a short section for #1788 to `docs/ai-notes/feedback/2026-12-10-zuerich-live.md` (create the file if missing, heading `# Zürich live feedback 2026-12-10`): what was fixed, and that trees on roofs were not found in the tile data near the spot (no park tree inside or with its crown over a footprint within 14 m of the viaduct; no forests in tiles 5_1…7_3). If the shot shows trees on a roof, say where (x, z, building id) so a follow-up issue can be filed; do not fix it here.
- [ ] **Step 3: Commit** `docs(poc): note the Im Viadukt check and the trees probe (#1788)`
