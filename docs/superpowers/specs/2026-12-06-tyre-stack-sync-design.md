# Sync knocked-over tyre stacks on the Crash-Platz (#1418)

Status: self-approved (headless enrich, no human in the loop).

## Why

In a multiplayer playtest on 2026-12-06 one player knocked over the Crash-Platz tyre stacks and the other players still saw them standing. #1191 syncs knocked props through the `knock` message (`netSendKnock`, `netFallKnock`, `knockRemote`). The tyre stacks are a separate system (`createTyreStacks` in `tyres.js`, built from `yardTyreStacks(YARD)` in `crashyard.js`, stepped by `stepTyres` in `game.js`) that never calls `netSendKnock`.

## Goals

- A stack that a player knocks over falls over on every device in the session, at any distance, like the props since #1191.
- A device that is far from the yard, or whose physics engine is still loading, shows the fallen stack once it builds the stacks.

## Non-goals

- No exact pose sync: the tyres are a dynamic rigid-body simulation; each device simulates its own collapse from the same shove. Tyres do not land on identical spots.
- No sync of "Set up props" / reset (props do not sync it either).
- No late-join catch-up (props do not either).
- No new sound: the remote simulation plays the existing local impact sound.

## Design

- **Detect (sender).** `createTyrePhysics.step` reports, once per stack until reset, the stack whose tyres first wake up. Event: `{ stack, a, v }`, `a` = shove direction (rad, `atan2(z, x)`), `v` = horizontal speed in m/s. The car's velocity is used while the car is near; a stack woken by a falling neighbour uses that tyre's own velocity.
- **Wire.** New message `{ type: 'tyres', i, a, v, id? }`, same star routing as `knock`: a guest sends to the host, the host stamps `id` and relays, a guest accepts it only from the host with a known `id`. The host gates it per slot and stack through the existing `knockAllowed` (key `tyres#<i>`).
- **Apply (receiver).** `pushStack(i, a, v)`: if the stack is unknown, already reported, or has an awake tyre, do nothing and return false. Otherwise wake its tyres and give each a horizontal velocity along `a`, growing with height (top tyre `v`, bottom tyre 0.4 of it), and mark the stack reported so it is not sent back.
- **Not built yet.** `game.js` keeps pending shoves per stack while `TYRES` is null or its engine is loading, and applies them once the physics exists. `ensureTyres` still builds only near the yard, so a far device pays nothing.
- **Reset.** `reset()` clears the reported set so the stacks can fire again.

## Rules

- `parseTyres` bounds `i` to 0..63, `a` to +-pi, `v` to 0..60; `pushStack` refuses an index beyond the real stack count.
- A device outside a session sends nothing.

## Anti-goals

- A shove echoing back and forth between devices (the reported set stops it).
- A cascade shoving a stack twice on a receiver that already simulated the fall.

## Assumptions

- **A1** [high] A new `tyres` message instead of reusing `knock`. Rejected: adding a `tyres` kind to `KINDS`. `netcodec.js:243-250` ties `k` to `KNOCKABLE` and a sound, and props are single bodies while a stack is ten bodies.
- **A2** [high] One event per stack, not per tyre. `crashyard.js:32` shows 6 stacks of 10 tyres; a per-tyre message would flood the star.
- **A3** [med] Each device simulates its own collapse from a shove; the final tyre positions differ between devices. Rejected: syncing every tyre pose (60 bodies, bandwidth, a new interpolation path). The issue only asks that the stacks "fall over for everyone".
- **A4** [med] Shove strength is the sender's horizontal speed when the stack first wakes, scaled 0.4 (bottom) to 1.0 (top) over the stack height. The numbers are a starting point to tune by eye.
- **A5** [med] Reset ("Set up props") stays local, as for props (`restoreAll` in `knock.js:440` is not networked). A shared reset would be a separate issue.
- **A6** [med] A stack woken by a falling neighbour is also reported; a receiver that already simulated it ignores the shove because its tyres are awake.

## Consequences

- Network: at most 6 small messages per reset cycle per session.
- A device that never goes within 80 m of the yard keeps a tiny pending list and nothing else.
- The remote collapse is plausible but not identical to the sender's.
