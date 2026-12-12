# Zürich bridge end lift (#1544) Implementation Plan

**Goal:** A bridge piece with a measured (swissTLM3D) profile seats its end on the bank its road climbs to when that climb is up to 4.5 m (the game's generic limit stays 3 m), so Lindenhofstrasse `24978194:1` no longer ends 4.1 m over the street.

**Architecture:** `poc/webgpu-zuerich/js/zuerich-bridges.js` `seatOn` passes its own `maxLift` to the game's `seatEnd(hs, u)` (world.js, unchanged). Spec: `docs/superpowers/specs/2026-12-11-zuerich-bridge-end-lift-design.md`.

**Global constraints:** buildless; no new file outside tests; `world.js` and `END_SEAT` are not edited; TDD (failing test first, never edit a test to pass); run only the affected node tests (`node --test tests/poc-zuerich-bridges.test.mjs tests/poc-zuerich-patrol-checks.test.mjs tests/poc-zuerich-bridge-drive.test.mjs tests/poc-zuerich-bridge-steps.test.mjs`), under `systemd-run --user --scope -q -p MemoryMax=3G -p MemorySwapMax=0`. No Playwright needed. Add a `CHANGELOG.md` `[Unreleased]` line (hand-written, `TZ=Europe/Zurich date '+%F %H:%M'`).

### Task 1: failing tests

**Files:** `tests/poc-zuerich-bridges.test.mjs`

- [ ] Add a synthetic test next to `bridgePieces_openEndInAQuayDip_...` (it reuses `road`, `bankRoad`-style fixtures). Deck `pts [[0,0],[40,0]]`, `tlm [[0,24.6],[40,24.6]]`. A ground road `{ cls:'residential', w:5.5, pts:[[40,0],[80,0]] }` leaves the finish end. Terrain `(x) => x < 40 ? 17 : Math.min(23.9, 20.5 + (x - 40) * 0.67)` (as the real end: 20.5 at the end, 23.61 at 5 m, top 23.9). Test `bridgePieces_measuredEndOverABankClimbing3_1m_seatsOnTheBankTop`:

```js
const [piece] = bridgePieces([road({ tlm: [[0, 24.6], [40, 24.6]] }), groundRoad], terrain);
const index = createDeckIndex([piece]);
assert.ok(Math.abs(index.surfaceAt(40 + 5, 0) - 23.6) < 0.15);   // the run reaches the bank top
assert.ok(piece.runs[1] < piece.len - 4);                          // the finish end has a run onto the bank
```
- [ ] Add `bridgePieces_unmeasuredEndOverABankClimbing3_1m_keepsTheGameLimit`: same geometry without `tlm` and with the ground road ending the deck; assert the end is NOT seated 3.1 m up (`piece.runs[1] === piece.len`, no run), i.e. the 3 m game limit still applies to unmeasured pieces.
- [ ] Add a data test `bridgeEnds_lindenhofstrasseTile8_4_hasNoStep`: read `poc/webgpu-zuerich/data/tiles/8_4.json` and `8_4.zth` (`parseZth` from `zuerich-zth.js`, `heightAt` from `zuerich-geom.js`, as `at = (x, z) => heightAt(terrain, x, z)`), `resolveBridges(tile.roads, at)`, then `bridgeEnds(pieces, tile.roads, at)` from `zuerich-patrol-checks.js`; assert `checkBridgeEnd` of the end with `piece.road.id === 24978194 && index === 1` is `null` (today: value 4.12). Also assert tile `5_4` end `5944797:1` is `null` (today 4.99).
- [ ] Run the three new tests: the first and the data test fail (measured: 4.12 and 4.99 m), the second passes. Do not go on if the first passes.

### Task 2: the fix

**Files:** `poc/webgpu-zuerich/js/zuerich-bridges.js`

- [ ] Add `const TLM_MAX_LIFT = 4.5;   // m: a measured deck end seats on a bank that climbs this far (the game's END_SEAT.maxLift is 3 m for ends without a measured height)`.
- [ ] `seatOn(ways, terrainAt, maxLift = END_SEAT.maxLift)`: `const seat = seatEnd(terrainAlong(way, terrainAt, END_SEAT.reach), { ...END_SEAT, maxLift });`
- [ ] In `endOf`: `const seat = known === null || piece.tlm ? seatOn(ways, ctx.terrainAt, piece.tlm ? TLM_MAX_LIFT : END_SEAT.maxLift) : null;`
- [ ] Run Task 1's tests (all green), then the four test files named in Global constraints (90 tests passed before the change).
- [ ] Sweep proof (not committed): over every `data/tiles/*.json` + `.zth`, count `checkBridgeEnd` flags with `resolveBridges`; before 34 of 386 ends, after 32; the two removed ids are `8_4 24978194:1` and `5_4 5944797:1`, nothing new appears. Put the two numbers in the PR body.
- [ ] `CHANGELOG.md` `[Unreleased]`: one line for the player, e.g. a **Lindenhofstrasse** bridge in Zürich now meets the street instead of ending above it.

### Task 3: re-tile (manual, after merge; not for the agent)

**Files:** none (verification only)

- [ ] The tiles in the repo keep the old baked decks until the frame is re-tiled: on `agent-jobs` run `tools/tile-world.mjs` as in `poc/webgpu-zuerich/README.md` "Build commands" under `systemd-run --user --scope -p MemoryMax=2G -p MemorySwapMax=0`, commit the tiles in a follow-up PR. The PR of this issue says so in its body and does not touch `data/`.
