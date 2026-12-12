# Zürich Altstetten ramp and Europabrücke decks Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development or superpowers:executing-plans. Steps use `- [ ]`.

**Goal (#1790):** the Altstetten station ramp reaches the ground; no parapet pieces in the Europabrücke carriageways, no doubled parapets along its sidewalks.

**Architecture:** Three rules in `js/zuerich-bridges.js` (descent run, sidewalks follow their deck, road parapet open towards a sidewalk); walls carry `side`/`t` so `js/zuerich-bridge-mesh.js` draws parapets only where walls stand; tiles re-baked with #1789's `tools/rebridge-tiles.mjs --all`.

**Spec:** `docs/superpowers/specs/2026-12-12-zuerich-altstetten-europabruecke-decks-design.md`

## Global Constraints

- **Start only after #1789 is merged** (adds `tools/rebridge-tiles.mjs`; same tiles, `index.json`, README). Tool missing on `main` → stop and report.
- New constants in `zuerich-bridges.js`: `DESCENT_GRADE = 0.10`, `DESCENT_MAX = 40`, `DESCENT_MAX_DROP = 4.0`, `BESIDE_COS = 0.9`.
- No OSM rebuild, no `pipeline/` change. Wall `t` rounded to 0.01 m.
- Changelog: `poc/webgpu-zuerich/CHANGELOG.md`, German line + indented `- en:` line, `TZ=Europe/Zurich date '+%F %H:%M'`, 1-3 bold words.

## Review Focus

- Descent run only on real ground roads, gap 0.3-4.0 m, never on a joint or seated end.
- A footbridge across a deck must not take its height.
- Drawn parapets = walls; areas untouched.

---

### Task 1: `--all` mode for the re-bake tool

**Files:** `poc/webgpu-zuerich/tools/rebridge-tiles.mjs`

- [ ] **Step 1:** Add `--all` (instead of `--tlm`): re-resolve every bridge road, re-home as #1789 does, rewrite only tiles whose baked `bridges` differ, update `index.json`; `--dry-run` prints `changed N tiles, M pieces: <ids>`, writes nothing.
- [ ] **Step 2: Run** `node poc/webgpu-zuerich/tools/rebridge-tiles.mjs --data poc/webgpu-zuerich/data --all --dry-run` on unchanged `zuerich-bridges.js`. Expected: `changed 0 tiles`; otherwise stop and report.
- [ ] **Step 3: Commit** `feat(poc): re-bake all Zürich bridges from the tiles (#1790)`

### Task 2: Descent run

**Files:** `poc/webgpu-zuerich/js/zuerich-bridges.js`, `tests/poc-zuerich-bridges.test.mjs`

- [ ] **Step 1: Failing tests** (use the file's `road`/`flat` helpers):

```js
test('bridgePieces_endAboveItsGroundRoad_runsDownToTheTerrain', () => {
  const deck = road({ pts: [[0, 0], [40, 0]], tlm: [[0, 8], [40, 10]] });
  const lane = { cls: 'service', w: 4, pts: [[0, 0], [-60, 0]] };
  const [piece] = bridgePieces([deck, lane], flat(5));
  assert.equal(piece.runs[0], 30);                     // 3 m gap at 10 %
  assert.equal(profileAlong(piece, 0), 5);
  assert.equal(profileAlong(piece, 30), 8);
});
// plus: the same with tlm [[0, 11], [40, 12]] (6 m gap) keeps runs[0] === 0 and height 11
```

- [ ] **Step 2: Run** `node --test tests/poc-zuerich-bridges.test.mjs` — expected: FAIL (`runs[0]` 0).
- [ ] **Step 3: Implement** `descentOn(ways, y, terrainAt)`: per way, `hs = terrainAlong(way, terrainAt, DESCENT_MAX)`, `gap = y - hs[0]`; skip unless `RUN_SLACK < gap <= DESCENT_MAX_DROP`; `reach = Math.min(Math.ceil(gap / DESCENT_GRADE - 1e-9), DESCENT_MAX)` (3 / 0.1 is 30.000000000000004); keep the shortest `{ reach, way, y: hs[reach] }`. In `endOf` use it only when `roads.length > 0`: `run: reachOn(...) ?? (roads.length ? descentOn(roads, known, ctx.terrainAt) : null)`.
- [ ] **Step 4: Run** the file — expected: all pass.
- [ ] **Step 5: Commit** `fix(poc): a Zürich deck end above its road runs down to the ground (#1790)`

### Task 3: Sidewalks follow their deck

**Files:** `poc/webgpu-zuerich/js/zuerich-bridges.js`, `tests/poc-zuerich-bridges.test.mjs`

- [ ] **Step 1: Failing tests**

```js
test('bridgePieces_sidewalkBesideAProfiledDeck_followsItsSurface', () => {
  const deck = road({ pts: [[0, 0], [100, 0]], tlm: [[0, 10], [50, 14], [100, 10]] });
  const walk = road({ cls: 'footway', w: 3, tlm: undefined, pts: [[0, 4.5], [100, 4.5]] });
  const [, side] = bridgePieces([deck, walk], flat(5));
  assert.ok(Math.abs(profileAlong(side, 50) - 14) < 0.3);
});

test('bridgePieces_footbridgeAcrossADeck_doesNotTakeItsHeight', () => {
  const deck = road({ pts: [[0, 0], [100, 0]], tlm: [[0, 10], [100, 10]] });
  const cross = road({ cls: 'footway', w: 3, tlm: undefined, pts: [[50, -30], [50, 30]] });
  const [, foot] = bridgePieces([deck, cross], flat(5));
  assert.ok(Math.abs(profileAlong(foot, 30) - 5) < 0.01);
});
```

- [ ] **Step 2: Run** — expected: the first FAILS.
- [ ] **Step 3: Implement** in `finishPiece` for `piece.foot && !piece.tlm`: core = `[[0, start.y], ...beside, [piece.core, finish.y]]`; `beside` = every `SAMPLE_STEP` where a done profiled road deck lies within `deck.hw + piece.hw + ALONGSIDE_GAP`, foot point strictly inside `deck.runs`, |cos| >= `BESIDE_COS`: y = `bridgeSurfaceAt(deck, t)`.
- [ ] **Step 4: Run** the file — expected: all pass.
- [ ] **Step 5: Commit** `fix(poc): Zürich bridge sidewalks follow their carriageway (#1790)`

### Task 4: Road parapet open towards a sidewalk; walls carry side and t

**Files:** `poc/webgpu-zuerich/js/zuerich-bridges.js`, `tests/poc-zuerich-bridges.test.mjs`

- [ ] **Step 1: Failing tests**

```js
test('resolveBridges_roadParapetBesideASidewalk_isOpen', () => {
  const deck = road({ pts: [[0, 0], [100, 0]], tlm: [[0, 10], [100, 10]] });
  const walk = road({ cls: 'footway', w: 3, tlm: undefined, pts: [[0, 5], [100, 5]] });
  const { pieces } = resolveBridges([deck, walk], flat(5));
  assert.ok(pieces[0].walls.length > 0);
  assert.ok(pieces[0].walls.every((w) => w.ring.every((p) => p[1] < 0)));   // none on the +z sidewalk side
});

test('parapetWalls_carrySideAndStretch', () => {
  const [piece] = bridgePieces([road()], flat(5));
  for (const w of parapetWalls(piece, () => -Infinity)) {
    assert.ok(w.side === 1 || w.side === -1);
    assert.ok(w.t[0] < w.t[1] && w.t[1] <= piece.len + 0.01);
  }
});
```

- [ ] **Step 2: Run** — expected: both FAIL.
- [ ] **Step 3: Implement**: `wallSide` pushes `{ ring, y, side: sign, t: [round2(chunkT), round2(t)] }`; `resolveBridges` builds `footDecks = createDeckIndex(foot pieces)`, a road piece's `openTo` also takes `footDecks.surfaceAt(x, z, y)`; foot pieces unchanged.
- [ ] **Step 4: Run** `node --test tests/poc-zuerich-bridges.test.mjs tests/poc-zuerich-bridge-drive.test.mjs` — expected: all pass.
- [ ] **Step 5: Commit** `fix(poc): Zürich road parapet open towards its sidewalk (#1790)`

### Task 5: Draw parapets and railings where the walls stand

**Files:** `poc/webgpu-zuerich/js/zuerich-bridge-mesh.js`, `tests/poc-zuerich-bridge-steps.test.mjs`

- [ ] **Step 1: Failing test**: a 40 m road piece whose side-1 (+z) walls cover `t` 0-20 only has no `stone` vertex past x 20.5 on that side:

```js
test('bridgeBuffers_parapetOnlyWhereWallsStand', () => {
  const [piece] = bridgePieces([{ n: '', cls: 'secondary', w: 8, bridge: true, pts: [[0, 0], [40, 0]], tlm: [[0, 10], [40, 10]] }], () => 5);
  piece.walls = [{ side: 1, t: [0, 20], y: 10, ring: [] }, { side: -1, t: [0, 40], y: 10, ring: [] }];
  const { stone } = bridgeBuffers([piece], [], () => 5);
  const p = stone.positions;
  for (let i = 0; i < p.length; i += 3) assert.ok(!(p[i] > 20.5 && p[i + 2] > 3.9), `parapet at x ${p[i]}`);
});
```

- [ ] **Step 2: Run** `node --test tests/poc-zuerich-bridge-steps.test.mjs` — expected: FAIL.
- [ ] **Step 3: Implement** `wallStretches(piece, side)` (that side's walls by `t[0]`, touching ones merged); `addParapets`/`addRailings` extrude `stretch(piece, ys, from, to)` per stretch, posts only inside one; keep `spend`.
- [ ] **Step 4: Run** the file — expected: all pass, the two existing step tests included.
- [ ] **Step 5: Commit** `fix(poc): Zürich parapets drawn only where their walls stand (#1790)`

### Task 6: Re-bake the tiles and test them

**Files:** `poc/webgpu-zuerich/data/index.json`, `poc/webgpu-zuerich/data/tiles/0_1.json`, `poc/webgpu-zuerich/data/tiles/1_0.json`, `poc/webgpu-zuerich/data/tiles/1_1.json`, `tests/poc-zuerich-altstetten-decks.test.mjs`

(Plus every other tile the tool rewrites: all walls gain `side`/`t`.)

- [ ] **Step 1: Write** `tests/poc-zuerich-altstetten-decks.test.mjs` over the committed tiles (terrain via `parseZth`/`heightAt`):
  - pieces 1284235041 (start), 30442422 (end), 157976727 (start): `prof` at that end within 0.3 m of the terrain;
  - in x -3900…-3650, z -2450…-2000: no wall whose ring centre lies 1 m or more inside another road deck with |wall.y - deck surface| < 1;
  - 601078970 / 622318250 within 0.5 m of 27292996 / 60795696 wherever beside.
- [ ] **Step 2: Run** it — expected: FAIL on the old tiles.
- [ ] **Step 3: Re-bake** (on agent-dev under `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0`): `node poc/webgpu-zuerich/tools/rebridge-tiles.mjs --data poc/webgpu-zuerich/data --all`.
- [ ] **Step 4: Run** `node --test tests/poc-zuerich-altstetten-decks.test.mjs tests/poc-zuerich-bridge*.test.mjs tests/poc-zuerich-tile-cut.test.mjs tests/poc-zuerich-brunau-decks.test.mjs` — expected: all pass.
- [ ] **Step 5: Commit** `fix(poc): Zürich tiles re-baked with the Altstetten and Europabrücke deck rules (#1790)`

### Task 7: README and changelog

**Files:** `poc/webgpu-zuerich/README.md`, `poc/webgpu-zuerich/CHANGELOG.md`

- [ ] **Step 1:** README `## Bridges`: the four rules (why, constants), the re-bake command, the ends over 4 m left as they are (spec).
- [ ] **Step 2:** CHANGELOG `[Unreleased]` `### Fixed`: `` - `<timestamp>` Die **Rampe am Bahnhof Altstetten** reicht bis auf den Boden, auf der **Europabrücke** stehen keine **Brüstungsstücke** mehr auf der Fahrbahn. `` + `  - en: The **Altstetten station ramp** reaches the ground; no more **parapet pieces** in the **Europabrücke** carriageway.`
- [ ] **Step 3: Commit** `docs(poc): Altstetten ramp and Europabrücke parapets in README and changelog (#1790)`

### Task 8: Full suite

**Files:** none (verification only)

- [ ] **Step 1:** `node --test tests/*.test.mjs` — expected: all pass.
