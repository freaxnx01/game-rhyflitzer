# Flight-sim keys for the Super Cub (and the Venom) — design

Issue: #1955 · Enriched headless (`/enrich --quick --headless --accept-low`), 2026-12-13.

## Intent

The maintainer wants to fly the plane like in a flight simulator: the arrow keys are the stick
(**↓ pulls the nose up, ↑ pushes it down**), **Space opens the throttle, Alt takes it back**.
They chose to **replace** the current scheme rather than add a settings choice (2026-12-12).

## Today

- `plane.js:34-40` `planeInput`: throttle W/↑ up, S/↓ down; bank D/→, A/←; pitch Space up, Shift down.
- The same `planeInput` drives the Super Cub **and** the Venom jet: `game.js:8962` (`stepPlaneMode`, `flyer().cfg`).
- Key bar / F1 command entries: `controls.js:69-77` (`plane` context: `throttle`, `bank`, `pullUp`, `pushDown`, …).
- Boarding hints: `strings.js:336` / `:1424` (`planeIn`), `:339` / `:1427` (`jetIn`).
- The F1 key list in `index.html` (~l.660-710) has **no plane row** today; the plane's keys only show in the key bar.
- Keydown/keyup handler: `game.js:4727`. Alt is not handled anywhere; the generic `preventDefault` list at the end
  of the handler covers Space, arrows and Ctrl only, and it sits **after** `if (e.repeat) return`.
- Ground roll: `stepGround` brakes when `input.throttle < 0` at throttle 0 (`plane.js:84`); lift-off needs `input.pitch > 0`.

## Goals

- New keyboard mapping in the plane (Cub and Venom):

  | Key | Action |
  |---|---|
  | ↓ / S | nose up (pull) — also the lift-off pull on the runway |
  | ↑ / W | nose down (push) |
  | ← → / A D | bank (unchanged) |
  | Space | more throttle |
  | Alt (left or right; Option on macOS) | less throttle; at idle on the ground it brakes |

- Alt never opens the browser menu bar, never focuses the browser's menu, and Alt+arrow / Alt+letter combos
  never trigger browser shortcuts (history back/forward, address bar) while in the plane.
- Key bar, F1 key list and the boarding hints show the new keys in DE and EN.
- Pure unit tests for `planeInput` and for the Alt guard.

## Non-goals

- Touch controls: unchanged (▲ ▼ throttle, stick banks and pitches with y up = nose up).
- Helicopter controls: unchanged (Space climbs, Shift sinks). Space = "more power" in both, so they stay roughly consistent.
- No settings toggle for the old scheme (#546 not touched).
- No flight-model changes (no constants change).

## Anti-goals

- Breaking Alt for the rest of the game: the guard is active **only while in the plane**.
- A plane that cannot be flown with one hand on WASD: W/S stay on pitch so WASD is a complete stick.

## Approaches

1. **Alt with a plane-only guard (chosen).** A pure `planeAltKey(e, flying)` says "swallow this event" for
   `AltLeft`/`AltRight` keydown/keyup and for any keydown with `altKey` while flying. `game.js` calls it early in
   keydown (before the repeat return, so held-arrow repeats are covered too) and in keyup (Firefox/Edge open the
   menu bar on the Alt **keyup**). Matches the maintainer's wish exactly.
2. **Ctrl instead of Alt.** Rejected: Ctrl+W closes the tab and is not cancellable by a page; Ctrl is already
   blocked in the plane (`plane.js:179`, `PLANE_BLOCKED`) and is the car's handbrake.
3. **Another letter key (e.g. X / Z).** Rejected: Z gets out (`controls.js:73`), X is the photo; the maintainer
   explicitly asked for Alt, and the guard makes Alt workable.

## Decided

- Replace, not a setting (maintainer).
- W/S follow the arrows (W = nose down, S = nose up); Shift is no longer a plane key.
- Key bar caps: `↓` nose up, `↑` nose down, `Space` more throttle, `Alt` less throttle, `A D` turn (unchanged).
  The single `throttle` entry is split into `throttleUp` (Space) and `throttleDown` (AltLeft/AltRight).
- Strings: `barThrottle` is replaced by `barThrottleUp` / `barThrottleDown`; `planeIn` / `jetIn` name Space and ↓;
  a new F1 row `keyPlane` (`data-cmd="none"`, like the train row).
- The Venom gets the same mapping (shared `planeInput`).

## Left to the builder

- Exact wording of the new strings within the meaning given in the plan.
- Where exactly in the long keydown line the guard call sits, as long as it is after the dialog checks
  (`SETTINGS.on`) and before `if (e.repeat) return`.

## Coordination

#1939 (loops and rolls) also edits `planeInput` (adds `roll` on Q) and `tests/plane.test.mjs`. Whichever lands
second keeps the other's change: the `roll` field and its Q cases survive; only the throttle/pitch key lists change.
