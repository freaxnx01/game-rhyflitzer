# Sayings on take-off and departure (#2139)

Issue: #2139. Tester 2026-12-19: "wo sind die flieger-sprüche?". Quick mode, decided unaided.

## Goal

One maintained DE/EN list of sayings, picked at random per occasion and shown as a toast. The existing water saying ("Grüss mir die Fische!" / "Sleep with the fishes!") moves into that list with unchanged behaviour. The initial list is the table in the issue (10 entries, 7 occasions).

## What exists

- `strings.js:320` / `:1473` hold `fishes`; `game.js:6519` shows it with `toast(tr('fishes'), TOAST_S.event)` when `P.splash` crosses 0.35.
- `toast(text, secs)` at `game.js:6720`; `tr()` at `game.js:215` reads `window.GG_LANG`.
- Plane: `stepPlaneMode` (`game.js:8966`) tracks `PLANE.airT` and shows `planeLanded` at `:8978`; `PLANE.kind` is `'cub'` or `'venom'`; `PLANE.boost` is the N key (`:8970`).
- Heli: `takeOff()` `game.js:5360` toasts `heliOn`. Loco: `stepTrainMode` `game.js:5599` holds `vBefore` and the new speed.
- Plane, heli and loco cannot be entered in a multiplayer session (`game.js:8915`, `:8922`, studio guard `:10638`).

## Design

New pure module `sayings.js` (no DOM, node-testable):

- `SAYINGS`: occasion -> array of `{ de, en }`. Adding a saying is one line.
- `SAYING_RULES`: occasion -> `{ coolS, solo }`. `coolS` is the minimum gap between two sayings of one occasion; `solo` means not in a multiplayer session or a video-studio run.
- `pickSaying(occasion, lang, rand, avoid)`: returns `{ index, text }`, never the `avoid` index when the list has more than one entry; any language other than `de` gets `en`; unknown occasion gives `null`.
- `sayingDue(rules, lastAtMs, nowMs)`: cooldown check.

`game.js` gets one function `say(occasion)`: checks `solo` against `NET.session` / `STUDIO.run`, checks the cooldown (wall clock, `performance.now()`), picks with `Math.random`, shows `toast(text, TOAST_S.event)`, remembers the last time and index, returns `true` when it showed one. Call sites that replace an older toast use `say(x) || toast(tr(old))`, so a blocked saying falls back to the old toast.

Occasions and triggers:

| Occasion | Trigger | Replaces |
|---|---|---|
| `cubTakeoff`, `venomTakeoff` | `PLANE.airT` crosses `PLANE_HOP` (1 s airborne), by `PLANE.kind` | nothing |
| `cubLanding` | good landing branch of `stepPlaneMode`, Cub only | `planeLanded` toast (Venom keeps it; `planeHard` stays) |
| `venomBurner` | N rising edge (`PLANE.boost` false to true) while `PLANE.kind === 'venom'` | nothing |
| `heliTakeoff` | `takeOff()` | `heliOn` toast |
| `locoDeparture` | loco speed crosses 0.5 m/s upward from a standstill | nothing |
| `water` | unchanged trigger at `game.js:6519` | `tr('fishes')` |

Rules: `water` and `cubLanding` have `coolS: 0` and `solo: false` / `true`; the rest `coolS: 45`, `solo: true`. The `fishes` key leaves `strings.js` (both languages); `strings.test.mjs` asserts the same text through `sayings.js` instead.

Maintainer docs: a short "Sayings (#2139)" section in `AGENT-NOTES.md`.

## Assumptions

- **A1** [high] A new pure `sayings.js`, not more keys in `strings.js`. Rejected: `strings.js` keys with numbered suffixes. The issue asks for a pure module; `strings.js` is a flat key to string table (`strings.js:2323`), a list per occasion does not fit it.
- **A2** [high] The water saying keeps its trigger and 5 s duration. `game.js:6519` is the only user of `tr('fishes')`; tests assert the on-screen text (`tests/test_smoke.py:128`, `tests/test_i18n.py:179`) and stay green unchanged.
- **A3** [med] "Take-off" for plane/Venom is 1 s airborne, not wheels-off. Rejected: the first `ground` to `!ground` edge. `PLANE_HOP` (`game.js:8977`) exists because the wheels skip during the roll, so the first edge fires on a hop. Beam and stand paths set `airT` to `PLANE_HOP` already (`game.js:4852`, `:9019`), so they never fire.
- **A4** [med] 45 s cooldown per occasion, falling back to the old toast. Rejected: every time. A heli taken off and landed with F in a row would repeat it. 45 is a guess.
- **A5** [med] No sayings in multiplayer or in the studio scripts (#2074). Plane/heli/loco are blocked there anyway (`game.js:8915`, `:10638`); the guard only protects the water saying's neighbours. The water saying keeps working in multiplayer as today.
- **A6** [med] The Cub landing saying replaces `planeLanded` ("Landed!"), the Venom keeps it. The issue lists only the Cub landing.
- **A7** [low] The loco "departure" is the speed crossing 0.5 m/s upward from rest (`stepTrainMode`, `game.js:5601`), not boarding. Rejected: boarding (`boardTrain`, `game.js:5554`), which already toasts the controls. Low: the issue left "start" open per vehicle and the repo gives no signal for the loco.
- **A8** [low] The German "Einsteigen bitte, die Türen schliessen …" (loco) is kept as in the issue's table, English "All aboard!" (the table's own wording, which differs in meaning). No repo evidence; a maintainer may want the English line to match.
- **A9** [high] The Venom afterburner saying is on the rising edge of N only, 45 s cooldown, so holding N never repeats.

## Consequences

- The loco now says something on every departure after 45 s; stop-and-go shunting shows it at most once per 45 s.
- A heli take-off inside the cooldown shows "Helicopter!" as before; the first one shows a saying instead.
- The Cub's "Landed!" is no longer seen on good landings.
- `strings.js` shrinks by two lines; `strings.test.mjs` changes its water assertions to the new module.
- Languages other than `de` get English, as `translate` does today.
