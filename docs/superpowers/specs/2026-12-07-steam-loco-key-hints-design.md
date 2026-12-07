# Steam loco key hints — design (#505)

Size: a small change. Written in headless quick mode (no human review before dispatch).

## Intent

Test feedback: a player who walks up to the steam loco (#462) is not told that **Z** boards it, and once inside
the key bar only shows W, S, Z and F1 — Q/E (switches), H (whistle), C (view) and R (back to the station) are only
in the F1 help. Buildings already get an in-reach prompt (`PROMPT_RANGE`, `enterables.js:9`, the "E" badge);
the loco does not: `nearLoco()` (`game.js:5236`) is only checked when Z is pressed (`pressZ`, `game.js:5233`).

## Goals

- On foot, in reach of the loco (the same `nearLoco()` test Z uses): the `#prompt` badge shows **"Z · Board the
  steam loco"** / **"Z · In die Dampflok einsteigen"**, and the key bar's Z entry is relabelled "board the loco",
  highlighted and moved to the front.
- In the loco: the key bar shows W steam, S brake, Q switch left, E switch right, H whistle, R to the station,
  C camera, Z get out, F1 all keys.
- Both languages (en/de).

## Non-goals

- No new HUD element, no new hint card (the existing one-off `loco` place hint in `hints.js` stays as is).
- No A · D turntable entry in the bar (only meaningful on the turntable; F1 help lists it).
- No touch controls for the loco (separate follow-up, `index.html:389`).

## Anti-goals

- The prompt must not show from the car or when the parked car is nearer than the loco (Z would get in the car).
- A door / lift / hop / ride prompt at the same spot must not be hidden by the loco prompt (E keys win the one line).

## Approaches

1. **Reuse `#keybar` and `#prompt` (chosen).** Both already exist, follow language switches and fade rules;
   the badge renders the first letter as a key cap (`index.html:75`). Minimal code: a pure `withLocoBoard()` in
   `controls.js`, core flags on five train entries, one `stepEnter` branch.
2. A hint card per approach via `hints.js`. Rejected: hint cards are paced and stop after `maxShows` (3); the
   issue wants the help every time.
3. A 3D label over the loco cab. Rejected: new rendering surface for a text the HUD already carries.

## Design

- `controls.js`: `switchLeft`, `switchRight`, `whistle`, `trainReset`, `trainCamera` become `core` with caps
  Q, E, H, R, C and bar labels `barSwitchLeft`, `barSwitchRight`, `barWhistle`, `barToStation`, `barCamera`.
  Their menu labels / touch flags stay. New pure `withLocoBoard(bar)`.
- `game.js` `stepKeybar`: `loco = FOOT.on && nearLoco()` joins the signature (so the bar wakes from its ghost
  fade, `hudfade.js:38`) and the bar goes through `withLocoBoard` when true.
- `game.js` `stepEnter`: in the final else-branch, before the cable car, depot and stop prompts, the loco prompt.
- `strings.js`: six new keys, en + de.

## Left to the builder

Exact placement of string keys inside `strings.js`; Playwright test reuses `board()`'s placement approach.
