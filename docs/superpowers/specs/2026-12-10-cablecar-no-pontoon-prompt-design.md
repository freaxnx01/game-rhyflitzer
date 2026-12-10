# No pontoon prompt while riding the cable car (#1683) Design

## Problem
During the cable car ride (#581) over the Rhine the HUD shows "U · Pontonbrücke bauen". `hud()` (`game.js:9563`) feeds `pontoonPrompt(ownDeck(), !FLY.on && !PLANE.on && atRhineBank(...), nearestDeck(...) !== null)` into `#prompt`; it excludes flying and the plane but not the ride. `pressPontoon()` (`game.js:5781`) guards only `overlay` and `FLY.on`, so U would also lay or take down a deck mid-air.

## Design
One predicate, used in both places: the pontoon is unavailable while `CABLE.ride.phase === 'riding'` (`cableRiding()` at `game.js:1961` is `!== 'waiting'`, which also covers `arrived`, so it is not used).

- `hud()`: when riding, the prompt text is empty. This also hides the `remove` prompt (near a deck), which is equally wrong mid-air.
- `pressPontoon()`: early return while riding, before any toast or network message.
- `window.__mm.pontoon` (`game.js:5806`) mirrors the HUD expression for tests; apply the same gate so the hook reports what the HUD shows.

Out of scope: other keys in the ride, pontoon logic in `pontoon.js`.

## Assumptions
- **A1** [high] Gate in `game.js` (hud + pressPontoon), not in `pontoon.js`. Rejected: a new `riding` argument to `pontoonPrompt`. `pontoon.js:131` is a pure function of deck/bank/near and the ride state lives in `game.js`.
- **A2** [high] After `arrived` the prompt returns as normal. `game.js:4708` already gates J on `phase !== 'riding'` only (#1478), same convention.
- **A3** [med] The `remove` prompt is hidden too during the ride. Rejected: hiding only `build`/`move`; a deck taken down from the gondola is as odd as one laid.

## Consequences
- A deck laid before boarding keeps standing and animating; it just cannot be touched mid-ride.

## Acceptance criteria
- While `CABLE.ride.phase === 'riding'` the HUD prompt shows no pontoon text.
- U does nothing then (no deck laid or removed, no toast, no network message).
- After the ride (`arrived`) the prompt and U work as before.
