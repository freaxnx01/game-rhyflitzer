# One pontoon bridge per player, and what a take does to a car on the deck (#1415)

Related: #100 (pontoon), #1190 (multiplayer sync, host-authoritative take), #1278 (U at a second bank moves the one bridge).

## Goal

1. In multiplayer every player owns one pontoon bridge: up to four stand at once (`MAX_PLAYERS`, `netcodec.js:15`). U at a bank with none of one's own lays one; with one standing elsewhere it moves only that player's own bridge (#1278 semantics, per owner).
2. Taking a bridge down (anyone's) drops every car on its deck into the Rhine.

Solo play is the same code with owner 0: one bridge, unchanged behaviour.

## Reproduction of part 2 (measured 2026-12-06, headless, single page, `tests/test_pontoon.py` helpers, Sisseln deck, len 287.3 m, deckH 0.9, 48 bays)

Car seated on the deck with `__mm.sim`, U pressed, `pontoonSim` + `sim` stepped in 0.1 s chunks:

| Car position | Result after the take |
|---|---|
| mid-river (t = 143.7 m), standing | on deck until built 0.47, then falls; water level 0, `submerged` true from y -0.6, ends y -6 (bed). Works. |
| mid-river, driving 8 m/s | same, falls at built 0.53, ends submerged y -6. Works. |
| near-bank ramp (t = 15 m, y 2.10) | falls at once; the test world has terrain 0 under it (terrain blocked), so it ends in the water. Not representative of the real bank. |
| far-bank ramp over land (t = len - 15 m, y 9.32, terrain 3.46) | leaves the deck at the first step (`bridge` false at built 0.93), ends at y 3.46 on the bank, `water` null, never submerged. **Not in the Rhine.** |

Cause of the last row: `drivableLength` (`pontoon.js:90`) is `floor(built * nBays) * bay`; a removal lowers `built` from the far end, so the far bays go first. `pontoonHit` (`pontoon.js:98-103`) returns null for `t > drivableLength`, `onBridge` (`game.js:494`) stops carrying the car, and `groundH` returns the bank terrain, which is land. The ramp bays are `rampNear`/`rampFar` long, up to `PONTOON_CFG.maxRamp` 60 m each (`pontoon.js:6`, `:65`), so up to 120 m of a deck lies over land.
The floating bays (the part over the water) already drop a car into the river, for the host as the taker and, per `tests/test_multiplayer_pontoon.py` step 3, for a guest. Untested before this issue: a host car on the deck while a guest takes, and a moving car (measured above for the host, works).

So part 2 needs no change to the take mechanics for cars over water; a car on a land ramp bay falls to the bank (A5). The work of this issue is part 1 plus regression tests that pin part 2.

## Assumptions

- **A1** [confirmed] How many bridges may stand at once in multiplayer? "Eine pro Spieler": each player has their own bridge; laying a new one moves only that player's own bridge.
- **A2** [confirmed] Taking down a bridge (anyone's, host-authoritative take as today) drops every car on its deck into the Rhine: confirmed by the user in the issue itself.
- **A3** [high] Owner key is the lobby player id (`NET.you`, host 0); solo play uses 0. The host stamps the owner from `NET.slots.get(peerId)` on a lay and never trusts an id in a guest's lay. Rejected: keying by netlink peer id, which a guest does not know for itself. Evidence: `game.js:6789-6800`, `game.js:7043`.
- **A4** [high] State is `PONTOON.decks`, a Map owner to `{ deck, group }`, replacing `PONTOON.deck`/`PONTOON.group` (`game.js:492`); every reader loops it (`onBridge` `:494`, forest corridor `:5320`, collide `:6023`, minimap `:8574`, HUD `:8785`).
- **A5** [confirmed] A car on a ramp bay over land falls to the bank terrain, not into the water: "into the Rhine" holds for the bays over the river. Teleporting a car off land into the water would look like a bug. Rejected: dropping the whole deck's cars into the water regardless of where they are. Evidence: the measurement above. User answer 2026-12-07: "Ja, Land bleibt Land".
- **A6** [med] U near any deck (30 m, `removeReach`) takes the nearest deck down, anyone's, as A1 of #1190; at a bank with none near it builds or moves the player's own. A player at a bank within 30 m of someone else's deck therefore gets "remove", not "build". Rejected: a separate key for take. Evidence: `pontoon.js:113`, `game.js:5536`.
- **A7** [med] A new deck may not start within `bridgeClear` (25 m) of another player's deck: `bridgeNear` also tests the other owners' decks, the player's own is excluded so a move can reuse its spot. Rejected: allowing overlapping decks. Evidence: `game.js:5529`, `pontoon.js:61-62`.
- **A8** [med] A bridge stays when its owner leaves the session; anyone can still take it down. Rejected: removing it on leave. No clean-up hook exists today for the single deck either.
- **A9** [med] Wire change: `sync` carries `ds`, a list of up to 4 decks each with its owner `o`; `take` carries the target owner `o` (0 to 3); `lay` stays a single deck. `CODE_VERSION` is bumped by 1 on top of whatever main has at implementation time (other open plans, e.g. #1418, bump it too: a textual conflict only). Rejected: one message per deck. Evidence: `netcodec.js:249-272`.
- **A10** [high] The guest still never builds on its own: lay and take are requests, the host's sync is the only truth (A6 of #1190). Evidence: `game.js:5538-5543`, `:7092`.
- **A11** [high] The host's 250 ms per-slot gate (`pontoonAllowed`) is unchanged and stays per sender. Evidence: `netsync.js:48`.

## Consequences

- Up to four 287 m decks are four mesh groups and four more bay-hull obstacle sets; the cost is linear and small.
- The minimap draws every deck.
- `__mm.pontoon()` keeps describing the local player's own deck (existing tests keep working) and gains `all`, the list of every deck with its owner.
- A guest on a ramp bay over land that is taken keeps falling to the bank, as the host does (A5).

## Out of scope

Riverbed under decks (#336), cars floating on pontoon bays, per-player colours for the decks.
