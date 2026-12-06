# One pontoon bridge per player (#1415) Implementation Plan

**Goal:** each multiplayer player owns one pontoon bridge (up to 4 stand); U moves only the player's own; a take (anyone's) lets cars over the water drop into the Rhine.
**Spec:** `docs/superpowers/specs/2026-12-06-pontoon-per-player-design.md` (assumptions A1-A11; the take mechanics for cars over water already work, measured).
**Files:** `pontoon.js`, `netsync.js`, `netcodec.js`, `game.js`, `CHANGELOG.md`, `tests/pontoon.test.mjs`, `tests/netsync.test.mjs`, `tests/netcodec.test.mjs`, `tests/test_pontoon.py`, `tests/test_multiplayer_pontoon.py`.
Run only `node --test tests/pontoon.test.mjs tests/netsync.test.mjs tests/netcodec.test.mjs` and the named Playwright tests, one at a time, in the foreground, under `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0` (if systemd-run fails with "No medium found", run plain with `timeout`). Never the full suite. Before naming anything new: `grep -n "<name>" game.js pontoon.js netsync.js netcodec.js` (`nearestDeck`, `pontoonHostOp`, `ownerOf`, `PONTOON.decks` found nothing on 2026-12-06). The old plan's `index.html` is now `game.js`.

## Task 1 - Pure rules (failing tests first)

In `tests/pontoon.test.mjs` (same `env`/`close` helpers) add:

```js
test('nearestDeck_TwoDecks_ReturnsNearerOwnerWithinReach', () => {
  const mk = (x) => ({ a: [x, 0], b: [x, 100], len: 100, ux: 0, uz: 1 });
  const decks = new Map([[0, mk(0)], [2, mk(40)]]);
  assert.equal(nearestDeck(decks, 35, 50), 2);
  assert.equal(nearestDeck(decks, 4, 50), 0);
  assert.equal(nearestDeck(decks, 200, 50), null);       // beyond removeReach 30
  assert.equal(nearestDeck(new Map(), 0, 0), null);
});
test('pontoonPrompt_OwnDeckAndNearAnyDeck', () => {
  assert.equal(pontoonPrompt(null, true, true), 'remove');   // someone else's deck near, none of my own
  assert.equal(pontoonPrompt({}, true, false), 'move');
  assert.equal(pontoonPrompt(null, true, false), 'build');
});
```

In `pontoon.js` add `export function nearestDeck(decks, x, z, cfg = PONTOON_CFG)`: over `decks` (Map owner to deck) keep the deck with the smallest distance to its segment (reuse `pontoonLocal` clamp as in `nearDeck`, `pontoon.js:113`); return its owner if the distance <= `cfg.removeReach`, else null. `pontoonPrompt` needs no code change (it already reads `deck` as "mine", `near` as "any near").
Verify: `node --test tests/pontoon.test.mjs` green.

## Task 2 - Host rules and wire

`tests/netsync.test.mjs`:

```js
test('pontoonHostOp_PerOwner', () => {
  assert.equal(pontoonHostOp(false, 'lay', false), 'lay');
  assert.equal(pontoonHostOp(true, 'lay', false), 'move');    // the sender's own deck stands
  assert.equal(pontoonHostOp(false, 'take', true), 'take');   // someone's deck stands
  assert.equal(pontoonHostOp(false, 'take', false), null);
  assert.equal(pontoonHostOp(true, 'sync', true), null);
});
```

Change `pontoonHostOp(hasOwn, op, targetExists)` in `netsync.js:56`: lay: `hasOwn ? 'move' : 'lay'`; take: `targetExists ? 'take' : null`; anything else null. Update the existing `pontoonHostOp` tests to the new arity.

`tests/netcodec.test.mjs`: a `take` with `o` 0..3 parses, `o` 4 or missing or non-integer is refused; `sync` with `ds` of 2 decks (each `{o, a, b, h, r, built, dir}`) round-trips, 5 decks, a repeated `o`, or a bad deck is refused; `sync` without `ds` = no bridges; `lay` stays one deck with `built` 0, `dir` 1 and no `o`.
In `netcodec.js:249-272`: `parsePontoon` take requires `Number.isInteger(m.o) && m.o >= 0 && m.o < MAX_PLAYERS`; sync parses `m.ds` (array, length <= MAX_PLAYERS, every entry `parseDeck` plus valid unique `o`) into `{ type, op:'sync', ds }`; no `d` any more. Bump `CODE_VERSION` by 1 from the value on main when you start. Verify: both test files green.

## Task 3 - game.js state

`game.js:492`: replace `const PONTOON = { deck, error, group }` by `const PONTOON = { decks: new Map(), error: null }` where each entry is `{ deck, group }`; helpers:

```js
const ownerId = () => (NET.session && NET.you != null ? NET.you : 0);   // A3
const decksOnly = () => new Map([...PONTOON.decks].map(([o, e]) => [o, e.deck]));
const ownDeck = () => PONTOON.decks.get(ownerId())?.deck ?? null;
```

Convert every reader (find them with `grep -n "PONTOON\." game.js`): `onBridge` (`:494`) returns the first `pontoonHit` of any deck; forest corridor (`:5320`) and `collide` (`:6023`) pass if any deck's `pontoonCorridor` matches; minimap (`:8574`) draws every deck; HUD (`:8785`) calls `pontoonPrompt(ownDeck(), atBank, nearestDeck(decksOnly(), P.x, P.z) !== null)`; `buildPontoonMeshes(owner, deck)`, `freePontoon(owner)`, `updatePontoonMeshes(owner)` become per owner (one group per entry); `stepPontoonWorld` steps each deck and deletes an entry whose `stepPontoon` returns null (free its group); the `bridgeNear` adapter in `pontoonEnv` (`:5529`) also returns true within `PONTOON_CFG.bridgeClear` of any deck of another owner (segment distance as the non-OSM branch does; skip `ownerId()`).

## Task 4 - U key, host handler, sync

`pressPontoon` (`:5533`): `const near = nearestDeck(decksOnly(), P.x, P.z)`. If `near !== null`: guest sends `{ type:'pontoon', op:'take', o: near }`, host/solo toggles that owner's deck (`togglePontoon`) and toasts. Else `crossingLine` as before; guest sends `lay` with `deckToWire(line)`; host/solo `movePontoon(owner, line)` when the own deck stands, else lays it. Then `netBroadcastPontoon()`.
Host handler (`:7049`): `const owner = id` (the slot id from `NET.slots.get(peerId)`, never from the message); `op = pontoonHostOp(PONTOON.decks.has(owner), msg.op, PONTOON.decks.has(msg.o))`; lay/move act on `owner`, take on `msg.o`; then broadcast.
`netSendPontoon` sends `ds: [...PONTOON.decks].map(([o, e]) => ({ o, ...deckToWire(e.deck) }))` (omit `ds` when empty); `adoptPontoon(ds)` (`:5574`) makes the guest's map equal the list: same line keeps its mesh and only takes `built`/`dir` (as `sameLine` does now), a new line builds meshes, a missing owner is freed. Keep the two toasts, `pontoonMoved` only for the owner's own move.
`__mm.pontoon()` (`:5552`) still reports `ownDeck()` and adds `all: [{ owner, built, dir, a, b }]`; `pontoonSim` steps all decks.
Verify: `node --test` for the three files, then the unchanged `tests/test_pontoon.py::test_prompt_and_u_build_a_bridge_to_the_far_road` (solo regression).

## Task 5 - Playwright, one at a time

`tests/test_pontoon.py` (single page, helpers `build`, `seat_on_deck`, `pontoon_sim`, `car`): add `test_taking_a_bridge_drops_a_driving_car_mid_river_into_the_water`: build, `seat_on_deck` at mid, U, then in 0.1 s chunks `pontoon_sim(0.1)` and `window.__mm.sim(x, z, th, 8, 0.1, ['KeyW'], y)` with the car's own `x`, `z`, `y`; assert the car leaves `bridge`, `car(page)["water"] is not None` and `submerged` true after the take completes. Add `test_taking_a_bridge_lets_a_far_ramp_car_land_on_the_bank` (t = len - 15, terrain 3.46 measured): after the take `water is None` and `abs(y - terrain) < 1e-6` (A5).
`tests/test_multiplayer_pontoon.py` (`pair_world`, copy the shape of `test_u_at_a_second_bank_moves_the_one_bridge_for_everyone`, `:145`): `test_each_player_lays_their_own_bridge_and_a_take_drops_the_car_on_it`: host and guest lay at two banks 30+ m apart, both pages report `all` of length 2 with owners 0 and 1; the guest lays again elsewhere, still two decks, the host's unchanged; the host seats its car mid-river on its own deck, the guest drives to it and presses U, the host's car ends `submerged`, and both pages end with one deck.

## Task 6 - Changelog and wrap-up

`CHANGELOG.md` `[Unreleased]`, newest first, stamped `TZ=Europe/Zurich date '+%F %H:%M'`, written for the player: every player can lay their own **pontoon bridge** (up to four), and taking one down lets a car on it fall into the **Rhine**. Keys in `<kbd>`. Run `node --test tests/pontoon.test.mjs tests/netsync.test.mjs tests/netcodec.test.mjs` once more, push, open the PR (`Closes #1415`).
