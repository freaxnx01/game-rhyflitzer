# Pontoon bridge: U at another bank moves the bridge (#1278)

## Problem

A tester in a multiplayer free drive pressed U at a Rhine bank: no prompt, no toast, nothing. A pontoon bridge stood elsewhere in the session (laid earlier, or adopted through the host's sync). The tester also wanted to show that players can take each other's bridge down.

## Cause (pinned from the code, no reproduction run)

- One runtime bridge only: `PONTOON.deck` (`index.html:1503`, `pressPontoon` at `index.html:6148`).
- `pontoonPrompt(deck, atBank, near)` (`pontoon.js:119`) returns `null` when a deck stands and the car is not near it, so no prompt shows at any other bank. `hud()` writes `#prompt` from it (`index.html:9107`).
- `pressPontoon()` (`index.html:6148`) returns silently in that case: `if (!nearDeck(PONTOON.deck, P.x, P.z)) return;`. No toast.
- The host's handler (`index.html:7568-7573`) ignores a guest's `lay` while a deck stands (`msg.op === 'lay' && !PONTOON.deck`, else `return`).
- Existing tests (`tests/test_pontoon.py`, `tests/test_multiplayer_pontoon.py`) pass on main 8be8b0ac; none presses U at a second bank while a bridge stands.

## Decision

"Brücke verlegen": at a Rhine bank, with a bridge standing elsewhere, the prompt reads "U · Pontonbrücke hierher verlegen". U takes the old bridge down and lays the new one here, with a toast "Brücke bei … abgebaut". There stays exactly one bridge. In multiplayer the host decides: a guest's `lay` while a deck stands becomes a move on the host, which then syncs everyone as today.

## Behaviour

1. `pontoonPrompt` gets a third value, `'move'`: deck stands, car not near it, car at a Rhine bank. Near the deck it stays `'remove'` (U takes it down, unchanged). Not near and not at a bank stays `null`.
2. `pressPontoon`, deck stands and the car is not near it: compute `crossingLine` at the car. On `line.error`, toast the existing error text and keep the old bridge. Otherwise replace the deck by the new line (`built` 0, `dir` 1, meshes rebuilt via `buildPontoonMeshes`, which already frees the old group), then toast `pontoonMoved`.
3. The old bridge goes at once (no removal animation): a move is one action, and a second bridge must never exist, not even for the 3 s of a removal.
4. Toast name: the road name at the old deck's near end `a` (`roadNameAt(gridQuery(ROAD_GRID, x, z, 1), x, z)`); when empty, the plain text without "bei …".
5. Guest: sends `{type:'pontoon', op:'lay', d}` as today, now also while a deck stands. It does not change its own world; the host's sync arrives (one round trip).
6. Host handler: new pure `pontoonHostOp(hasDeck, op)` in `netsync.js` returns `'lay'`, `'move'`, `'take'` or `null`. Same per-slot gap (`pontoonAllowed`) applies. `'move'` replaces the deck, toasts, broadcasts.
7. Guests adopting a sync with a different line than the one they hold toast `pontoonBuilding` (today only when no deck was held or `dir` flipped).
8. Strings in `strings.js`, de and en: `pontoonMove`, `pontoonMoved`. `keyPontoon` gains "move".

## Assumptions

- **A1** [confirmed] Behaviour on U at a bank while a bridge stands elsewhere. Answer: "Brücke verlegen": at the bank the prompt reads like "U · Pontonbrücke hierher verlegen"; U takes the old bridge down and lays the new one here, with a toast like "Brücke bei … abgebaut"; there stays exactly one bridge; in multiplayer the host decides (a guest's lay while a deck stands becomes a move on the host, then the host syncs everyone as today).
- **A2** [high] The decision logic stays pure and unit-tested: `pontoonPrompt` (`pontoon.js:119`) and a new `pontoonHostOp` (`netsync.js`, next to `pontoonAllowed`, line 43). Rejected: inline conditions in `index.html`; the file is one big module and untestable in node.
- **A3** [high] The host trusts a guest's wire deck for a move exactly as it does for a lay today (`deckFromWire`, `index.html:7570`). Rejected: re-validating `crossingLine` on the host; out of scope for a bug fix.
- **A4** [confirmed] The old bridge disappears instantly instead of animating its removal ("Sofort weg"). Rejected: a 3 s removal then a lay, which allows two decks at once and needs a second deck slot.
- **A5** [confirmed] ("Strassenname") "bei …" is the road name at the old deck's near end `a`. Rejected: the nearest village (needs a lookup not used near the HUD today); the Rhine name (always "Rhein", useless).
- **A6** [med] A failed move (`noFarBank`, `hasBridge`, `noBank`) keeps the old bridge and toasts the existing error. Rejected: taking the old one down first.
- **A7** [med] Pressing U near the old deck while at a bank still removes (toggles), not moves. Rejected: "move" wins at a bank; a player at the standing bridge expects take-down (`tests/test_pontoon.py::test_remove_hint_and_u_only_near_the_built_bridge`).
- **A8** [med] Guests toast `pontoonBuilding` when a sync changes the line (item 7). Rejected: a separate "moved" message type, a wire change for one toast.

## Consequences

- Any player can now take anyone's bridge away by laying another one elsewhere; a car driving on the old deck at that moment falls to the water level below it (same as a remove today, A11 in #1190: no occupancy check).
- The `lay` wire message now also arrives while a deck stands; older guests are unaffected (they only receive syncs).
- `R.pontoon` (not counted flag) still sets only when a car is on a deck; no change.

## Acceptance criteria

- [ ] At a Rhine bank with a bridge standing elsewhere, `__mm.pontoon().prompt` is `'move'` and `#prompt` reads the move text (de/en).
- [ ] U there replaces the bridge: new `a` is at this bank, exactly one deck exists, toast "Brücke bei … abgebaut" appears.
- [ ] A refused move (no far bank, existing bridge) leaves the old bridge and shows the error toast.
- [ ] Multiplayer: a guest's U at a second bank moves the host's bridge; host and guest see the same deck (ends within 0.011 m).
- [ ] Near the old deck U still removes it.
- [ ] `node --test tests/*.test.mjs` passes, plus the one new Playwright test.
