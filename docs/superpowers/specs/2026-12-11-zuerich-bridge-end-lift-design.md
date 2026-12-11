# Zürich: a measured deck end seats on its bank when the bank climbs more than 3 m (#1544)

Issue #1544: the Zürich patrol finds "Lindenhofstrasse: Deck 4.1 m über der Strasse" at x -167.3, z -300.0 (id `24978194:1`).

## Measured cause (reproduced headless in node on the committed tile `8_4`)

- Piece `24978194` (Lindenhofstrasse, tlm profile, 46.2 m). Its finish end: terrain 20.50 m, measured deck 24.62 m. The ground road
  `291221104` leaves that end and climbs 20.50, 21.19, 21.86, 22.53, 23.20, 23.61 (k = 5 m) and tops out near 23.9 m.
- `bridgePieces` -> `endOf` -> `seatOn` calls the game's `seatEnd(hs)` (world.js, `END_SEAT = { reach: 12, maxLift: 3 }`).
  `bankTop` finds k = 5, but `hs[5] - hs[0] = 3.11 m > maxLift 3`, so `seatEnd` returns `{ h: hs[0], reach: 0 }`: no seat.
- Without a seat, `endOf` falls to `reachOn(ways, 24.62)`: the bank never gets within `RUN_SLACK` (0.3 m) of 24.62 (max 23.9), so
  `run: null`. The deck ends flat at 24.62 over a street at 20.50: step 4.12 m. The patrol check (`checkBridgeEnd`, threshold 0.4 m)
  reports exactly this.
- The start end seats fine (terrain 23.14, bank top 24.5, lift 1.4 m).

## Scope check over the whole slice (all 221 committed tiles, resolveBridges + bridgeEnds + checkBridgeEnd)

386 deck ends, 34 flagged. A PoC-side `maxLift` of 4.5 m for **measured (tlm) ends only** removes exactly two flags, `24978194:1`
(4.12 m) and `5944797:1` (4.99 m, tile `5_4`), and adds none. The same 4.5 m for every end gives the identical two. The other 32
flags (joints between pieces, ends without a seat for other reasons) are other mechanisms and out of scope.

## Design

`seatOn(ways, terrainAt, maxLift)` passes `{ ...END_SEAT, maxLift }` to `seatEnd`. A piece with a measured profile (`piece.tlm`)
uses `TLM_MAX_LIFT = 4.5` m: its deck height is measured, so the bank that climbs to it is real and a bigger climb is not a lifted
bank. A piece without a profile keeps the game's 3 m. `world.js` and `END_SEAT` stay untouched (the game's constants).

The seated end is the bank top (23.61 m), and `seatedProfile` bends the measured profile to it over `min(8, len / 4)` m as it
does for every seated end. The deck run then runs on to the bank, so the check's outer end lies on the street.

## Re-tile

`bakePieces` bakes the resolved pieces into `data/tiles/*.json`, and the page does not resolve again. The code fix and the tests
land first, and a tile in the repo shows the fix only after the frame is re-tiled (`tools/tile-world.mjs`, sidecars on
`agent-jobs`, see README "Build commands"). That is a manual follow-up (Task 3), not an agent task.

## Assumptions

- **A1** [high] Fix in the PoC's `seatOn`, not in the game's `seatEnd`. Rejected: raising `END_SEAT.maxLift` in `world.js`
  (the game's tuned constant, `world.js:889`); the 3 m belongs to the game's generic ends.
- **A2** [med] 4.5 m, for measured ends only. Rejected: 4.5 m for all ends (same two fixes over the slice, but an unmeasured end
  lifted 4.5 m is a guess). 4.5 is the smallest round value above the worst fixed case (4.12 m flag, bank climb 3.11 m).
- **A3** [high] The two flags are the whole target; the 32 others are not touched (another mechanism each, park them).

## Consequences

- Seated measured ends move down to the bank top by up to ~1 m against the swissTLM3D height, over the 8 m blend.
- Baked tiles with a climb of 3 to 4.5 m at a measured end change only after the manual re-tile.
