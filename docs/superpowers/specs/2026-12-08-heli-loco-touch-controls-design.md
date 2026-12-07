# Touch controls for the heli and the steam loco (#1091) — design

## Intent

On a phone the helicopter takes off from the ☰ menu (F) but cannot be steered, and the steam loco cannot be driven:
in both contexts `index.html:389` hides the joystick and the Gas button ("dedicated controls are a follow-up"), and
neither flight nor loco input reads any touch state that a visible button sets. Success: on a touch device a player can
fly the heli (forward/back, turn, climb, sink) and drive the loco (steam, brake/reverse) with on-screen controls only,
and the discovery hints for the heli and the loco are shown on touch again.

## Goals

- **Heli on touch:** the existing joystick flies — stick up/down = forward/back, stick left/right = yaw (analog).
  The existing round buttons change meaning: ▲ (`#tG`) = climb (Space), ▼ (`#tB`) = sink (Shift).
- **Loco on touch:** ▲ (`#tG`) = steam (W), ▼ (`#tB`) = brake, and held at rest reverse (S) — the same
  `speedStep` rules as the keys. No joystick (the loco is on rails; switches stay in the ☰ menu as Q/E).
- The buttons' `aria-label` follows the context (`barClimb`/`barSink` in the heli, `barSteam`/`barBrake` in the loco).
- The heli and loco discovery hints (`hints.js:30`, `hints.js:40`) get their touch route back (`touch: true`).

## Non-goals

- No new buttons or DOM elements; no new layout. The controls stay where #535/#1181 placed them.
- No nitro on touch (heli or loco) — the nitro hint stays `touch: false`, as for the car.
- No heli landing button: land/get-out stay in the ☰ menu (F, Z) as today.
- No change to keyboard handling, the key bar or the help rows.

## Anti-goals

- The car or the walker behaving differently on touch (`#tG` on foot is still the jump, the car still uses the stick and
  ▲/▼/H as today).
- A control that is visible but does nothing (the bug this issue is about).

## How it works today

- `game.js:4578` `const touch = { x, y, g, b, h }`; the stick writes `x`/`y`, `#tG` writes `g` (or `keys.Space` on
  foot), `#tB` writes `b`, `#tH` writes `h`.
- `heli.js:18` `heliInput(keys, touch)` reads `touch.g`/`touch.b` as **forward/back** and `touch.l`/`touch.r` as yaw —
  but `touch` has no `l`/`r`, and the stick's `x`/`y` are never read. Climb/sink have no touch source at all.
- `train.js:95` `trainInput(keys)` takes keys only; `game.js:5365` calls `trainInput(keys)`.
- `index.html:388-389`: `#tB`/`#tH` hidden outside the car; `#tStick`/`#tG` hidden in `heli` and `train`, so in both
  contexts only ☰ (and `#tE`) remains.
- `game.js:4600` `stepTouch` sets `data-ctx` and relabels `#tG` for foot only; the signature already includes the context.

## Approaches

1. **Reuse the existing stick and ▲/▼ buttons with context-dependent meaning (chosen).** Smallest change: two pure input
   functions learn to read the touch object, one CSS rule changes, `stepTouch` relabels. The pure functions stay
   unit-testable with `node --test`.
2. **Dedicated heli/loco buttons** (e.g. a vertical climb/sink rocker, a throttle lever). More natural feel, but new DOM,
   new layout on tall and short phones (`test_phone_layout_fits`), and more for a playtest to judge. Rejected for now:
   approach 1 delivers a working route; a bespoke control can follow on playtest feedback.
3. **Synthesise key presses from the buttons** (`keys.Space = true` as the walker's jump does). Rejected: it couples
   touch to the keyboard map, and a held synthetic key can leak across a context switch (Z out of the heli while ▲ is
   held would leave Space down for the walker's jump).

## Design

### `heli.js` — `heliInput(keys, touch)`

`touch` is the game's `{ x, y, g, b, h }`:

- `fwd = clamp(axis(W|↑ or nitro, S|↓) + touch.y, -1, 1)` — `stepSpeed` only reads the sign, so any stick deflection
  past the dead zone flies at full thrust in that direction.
- `yaw = clamp(axis(D|→, A|←) + touch.x, -1, 1)` — analog; `stepHeli` multiplies by `yawRate`.
- `lift = clamp(axis(Space, Shift) + touch.g - touch.b, -1, 1)`.
- `touch.l`/`touch.r` are no longer read (they never existed on the game's object).
- A missing field counts as 0 (the wreck's `NO_INPUT` is `{}`).

### `train.js` — `trainInput(keys, touch = {})`

`throttle = W|↑ || touch.g ? 1 : 0`, `brake = S|↓ || touch.b ? 1 : 0`. `game.js:5365` passes `touch`.

### `index.html` CSS

Lines 388-389 become three rules:

- `#touch:not([data-ctx=car]) #tH{display:none}` — the handbrake stays the car's.
- `#touch:not(:is([data-ctx=car],[data-ctx=heli],[data-ctx=train])) #tB{display:none}` — ▼ in car, heli and loco.
- `#touch[data-ctx=train] #tStick{display:none}` — the loco has no steering.

Result: heli shows stick + ▲ + ▼ + ☰; loco shows ▲ + ▼ + ☰; foot/indoors/lift unchanged (stick + ▲ + ☰).

### `game.js` — `stepTouch`

Relabel per context: `#tG` aria = `barJumpUp` (foot) / `barClimb` (heli) / `barSteam` (train) / `accelerate` (car);
`#tB` aria = `barSink` (heli) / `barBrake` (train) / `brake` (car). Glyphs: ▲/▼ in heli, loco and car; ⤒ on foot.

### `hints.js`

`heli` and `loco` lose `touch: false`; the comment at `hints.js:12` drops "heli flight, loco".

## Constraints

- Buildless, no new dependencies. Pure modules stay DOM-free.
- TDD: unit tests in `tests/heli.test.mjs`, `tests/train.test.mjs`, `tests/hints.test.mjs`; Playwright in
  `tests/test_touch_controls.py` (foreground).
- CHANGELOG entry under `[Unreleased]`, for the player.

## Left to the builder

- Exact test fixture for reaching the heli and loco contexts in the Playwright test (reuse `take_off` from
  `tests/test_heli.py` / `board` from `tests/test_train.py`, or `__mm` hooks).
