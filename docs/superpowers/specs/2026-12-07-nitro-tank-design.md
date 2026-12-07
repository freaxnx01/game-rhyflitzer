# Limited nitro tank (#657) — design

## Intent

Today <kbd>N</kbd> gives unlimited nitro everywhere. In the racing modes, that makes holding N the only sensible
strategy. The maintainer decided (2026-11-03) that nitro becomes a **tank** in time trial, Blitz and the future race
track (#515). It empties while you boost and refills slowly. Playtests (2026-11-20, 2026-12-06) added two wishes:
knocking over objects should refill it faster, and multiplayer should default to the tank, with a lobby option for
unlimited nitro that the host picks.

Success: in a time trial, holding N runs the tank dry in a few seconds. After that the car drives at normal top speed
until the tank has refilled a bit. Knocking over a hydrant gives a visible top-up. A bar in the HUD shows the level. Cruise and
the surprise hunt feel exactly as today.

## Goals

- A tank (0…1) in `trial`, `blitz` and `track` (#515, not built yet; the mode id is listed now, so it starts limited).
- It drains while boosting and refills while not boosting. An empty tank locks the boost until a small re-arm level is
  reached, so it does not flicker on and off at zero.
- Each prop the **local** car knocks over adds a bonus to the tank.
- Full tank on every race start and restart (`startRace`).
- A HUD bar with the tank level, shown only when the tank applies.
- Multiplayer: the host picks **Nitro: tank / unlimited** in the lobby (default tank). The choice applies to the whole
  shared session, both the shared cruise and the race. It travels in the `lobby` message (for display) and in the
  `start` message (authoritative).

## Non-goals

- Foot nitro (`foot.js:17`) and heli nitro (`heli.js:19`) stay unlimited. The tank gates only the car drive
  (`game.js:6032-6035`).
- No per-vehicle tank sizes. Every car has the same tank.
- Tyre stacks (`TYRES`, #416) give no bonus. Their count is polled and has no "who did it" (`game.js:5600`).
- The surprise turbo (`SURP.turbo`) bypasses the tank: it neither needs nor drains it.
- Nitro variants #499 (steam loco) and #209 (autopilot) are not touched.

## Anti-goals

- Changing anything in Cruise, Hunt, Delivery, Tutorial, Future tour or View in single player.
- A remote player's knock refilling my tank.
- A guest being able to pick the nitro mode, or a malformed `nitro` field getting past `netcodec.js`.

## How it works today

- `game.js:6032`: `nitro = ap ? 0 : (inp.KeyN ? 1 : 0)`, and nitro implies gas.
- `game.js:6035`: `P.nitro = nitro || (SURP.turbo > 0 && gas) ? 1 : 0`. `P.nitro` then picks `topNitro`/`accelNitro`
  (`game.js:6040`), shows the flames (`game.js:6057`) and is sent as `FLAG.nitro` to peers (`game.js:7390`).
- `game.js:6231` `startRace(mode, …)` sets `R.mode` and resets a run. Restart also goes through it (`game.js:8041`).
- `knock.js:374-381` `knock()` is the local-car path: `state.count++` then `onCount(state.count)`.
  `knockRemote` (`knock.js:454`) does not call `onCount`. `resetCount()` calls `onCount(0)`. The game hooks
  `onCount` at `game.js:2162`.
- The lobby already has one host option, the same shape as this one: course turn/random (#1285).
  It has the markup `index.html:1041-1045`, `renderLobby` `game.js:7149-7151`, the click handler `game.js:7772`,
  `lobbyMessage(lobby, you, course)` `netrace.js:68` and `parseLobby` `netcodec.js:318`.
- `parseStart` (`netcodec.js:210`) returns `{ type, mode }` for cruise and adds `t0/now/course` for race.
- Multiplayer sessions start in `netStartSession(mode, t0, course)` (`game.js:7351`). The host broadcasts `start` at
  `game.js:7698`, `7779` and `7783`.

## Approaches

1. **Pure `nitro.js` module + thin game.js wiring** (chosen). The tank maths is pure and gets node tests like `blitz.js`.
   game.js only feeds it `dt`, the key and knock deltas.
2. Inline the tank in `stepCar`. This is fewer files, but it cannot be tested without a browser, and `stepCar` is already a very
   long line.
3. Model the tank as a per-vehicle `drive` field (`tank`, `refill`). This was rejected: per-vehicle tanks are a non-goal, and
   it would touch every vehicle preset.

## Design

### `nitro.js` (new, pure)

```js
export const NITRO = { drain: 0.25, refill: 0.04, rearm: 0.2, knockBonus: 0.2 };
export const LIMITED_MODES = ['trial', 'blitz', 'track'];
export const NITRO_MODES = ['tank', 'endless'];
export const NITRO_STORE = 'mm.mpNitro';
export const nitroModeFrom = (v) => (NITRO_MODES.includes(v) ? v : 'tank');
export function nitroLimited(mode, mpNitro = null)  // mpNitro null = single player
export const fullTank = () => ({ level: 1, locked: false });
export function stepTank(tank, held, dt)   // -> { tank, boost }
export function addKnockBonus(tank, knocks)  // -> tank
```

- `nitroLimited`: in multiplayer (`mpNitro` not null), the result is `mpNitro === 'tank'`. Otherwise it is `LIMITED_MODES.includes(mode)`.
- `stepTank`: `boost = held && !locked && level > 0`. While boosting, the level drops by `drain·dt`. When it reaches 0,
  `locked` turns on. While not boosting, the level rises by `refill·dt` (clamped to 1). `locked` turns off once
  `level ≥ rearm`. Full tank = 4 s of boost. A refill from empty takes 25 s. After running dry, the boost is back after 5 s.
- `addKnockBonus(tank, n)`: `level + n·knockBonus`, clamped to 1. It also unlocks the tank when the new level is `≥ rearm`.

### game.js

- `const NITRO_S = { tank: fullTank(), knocks: 0 }`. `NET.nitro` holds the session's mode (`null` outside a session).
- `const nitroOn = () => nitroLimited(R.mode, NET.session ? NET.nitro : null)`.
- `stepCar` (`game.js:6035`): `const nb = nitroOn() ? nitroBoost(nitro, dt) : nitro`. `nitroBoost` steps
  `NITRO_S.tank` and returns `boost ? 1 : 0`. Then `P.nitro = nb || (SURP.turbo > 0 && gas) ? 1 : 0`. Gas still follows
  the N key, so holding N on an empty tank still drives at normal power.
- `startRace` sets `NITRO_S.tank = fullTank()`.
- The knock hook (`game.js:2162`): `onCount(n)` computes `d = n - NITRO_S.knocks`, stores `n`, and when `d > 0 && nitroOn()`
  calls `addKnockBonus`. `resetCount` (count back to 0) gives no bonus.
- HUD: a `#nitrorow` line in the `#tl` plate under `#knockrow`. It shows the label "Nitro" and a bar `#nitrofill`
  (width = level %). It gets the class `low` while locked. It is hidden when `!nitroOn()`. It is updated in `hud(dt)`.
- Debug hook: `window.__mm.nitroTank = () => ({ on: nitroOn(), level, locked })`.

### Multiplayer

- `netcodec.js`: an optional `nitro` field on `lobby` and on `start` (both modes). If present, it must be in
  `NITRO_MODES`, otherwise the whole message is `null`. If absent, the field is absent (an older host).
- `netrace.js` `lobbyMessage(lobby, you, course, nitro = 'tank')` adds `nitro`.
- The host's choice is stored in `localStorage[NITRO_STORE]`. `netHostBroadcast` passes it. Every `start` broadcast
  (`game.js:7698`, `7779`, `7783`) carries `nitro`.
- `netStartSession(mode, t0, course, nitro)` sets `NET.nitro = nitroModeFrom(nitro)`. A missing field from an old host
  means `'tank'`, the new default. `netEndSession` sets `NET.nitro = null`.
- Lobby UI: `#mpnitrorow` with buttons `tank`/`endless` for the host, and a `#mpnitrotext` line for guests ("Nitro:
  tank" / "Nitro: unlimited"). It copies the course row's pattern.

### Strings (en / de)

`nitroLabel` Nitro / Nitro; `mpNitroLabel` Nitro / Nitro; `mpNitroTank` Tank / Tank; `mpNitroEndless`
Unlimited / Unendlich; `mpNitroIs` is a function like `mpCourseIs` (`strings.js:952`):
`(m) => \`Nitro: ${m === 'endless' ? 'unlimited' : 'tank'}\`` / `(m) => \`Nitro: ${m === 'endless' ? 'unendlich' : 'Tank'}\``.

## Left to the builder

- The exact bar styling (it should match the `#tl .cps` look).
- Where the guest's nitro text sits relative to the course text.
