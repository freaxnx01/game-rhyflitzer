# Tutorial vs the 1952 layer — design (#1149)

## Problem

The tutorial's photo step aims at the DSM chimney from the Plattform (`TUT_VP`, `game.js:6331`). Both the chimney and the viewpoint are `modern`, so with the 1952 layer on (Ctrl+Y) the viewpoint is not offered (`viewpoints.js:32`, `eraShown`) and the step cannot be completed as written. `toggleEra` (`game.js:9030`) refuses only during a delivery (`eraNoDelivery`) and the future tour (`eraNoFuture`); the tutorial has no such guard, and `startRace` (`game.js:6407`) does not switch the layer off for it.

## Decision

The tutorial is a guided walkthrough of today's world, so it runs in today's layer only, the same way the future tour does:

1. Starting the tutorial with 1952 on switches 1952 off first (before the car is placed).
2. Ctrl+Y during a running tutorial (`R.mode === 'tutorial'` and state `armed` or `racing`) is refused with a toast, like a delivery. After the tutorial finishes (`R.state === 'finished'`) the key works again.

Rejected: skipping the photo step while 1952 is on. It would leave a tutorial that teaches photo-taking only sometimes, needs step-list changes (`stepsFor`, pips, `done` bookkeeping) and a second code path in `tutorialObserved`; and the climb step also targets the same Plattform deck.

## Assumptions

- **A1** [high] One pure predicate in `timelayer.js` decides the refusal, `game.js` calls it in `toggleEra` next to the delivery/future guards (`game.js:9032-9033`). Rejected: inline check, since `timelayer.js` is the node-tested home of the layer rules.
- **A2** [med] Switching off at tutorial start reuses `toggleEra()` (it also moves the car and fixes the map shade), called in `startRace` right after `setFuture(...)` and before `resetCar()`. Rejected: setting `ERA.on = false` by hand, which skips the road/map/visibility updates.
- **A3** [med] Wording: en "Not during the tutorial", de "Nicht während des Tutorials", under the `eraNoDelivery` keys (`strings.js:366`, `:1372`).

## Consequences

- A player who turns 1952 on in cruise and then starts the tutorial finds the layer off (toast "Today").
- Pressing Ctrl+Y by habit in the tutorial shows the refusal toast and nothing else.

## Out of scope

Viewpoint-hunt behaviour in 1952 (already handled, #530), the 1952 world data.
