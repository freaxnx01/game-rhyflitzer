# Fahnenklau — steal the flag by bumping the carrier (#1164)

Enriched headless (`/enrich --quick --headless --accept-low`). Every decision below that the issue did not
make is listed as an assumption in the issue body with its confidence.

## Intent

Player feedback after a checkpoint race with a friend: fun, but they lost sight of each other quickly. They
want a mode where the cars stay close and bumping is the point. Fahnenklau is that mode: one car carries a
flag, bumping the carrier takes the flag, whoever holds it for 60 s in total wins.

## Goals

- A third multiplayer mode next to "Drive together" (cruise) and "Start race", started by the host from the
  lobby, with the same countdown, result dialog, Rematch and Back to lobby as the race.
- Rules from the issue: one player starts with the flag; bumping the carrier hands it to the bumper; after a
  handover the flag is protected for 2.5 s; first to 60 s held in total wins; free roam, no track.
- The host decides every handover (host-authoritative, like the race checkpoints, #837).
- HUD: who holds the flag (a flag on that car's roof plus a mark in the standings table), every player's held
  time, and the arrow pointing at the car to chase (or, for the carrier, at the nearest chaser).

## Non-goals

- No new collision physics. The bump push and impulse stay exactly as #836/#1007/#1008 built them.
- No map limit / arena boundary. "Playable anywhere" (issue).
- No time limit besides the 60 s target. Someone always holds the flag, so the game always ends.
- No single-player version.
- No mid-session mode switch beyond what #1110 already gives (host: Back to lobby, then pick the mode).

## Anti-goals

- A guest must not be able to claim the flag by message. A guest never sends anything flag-related; the host
  derives contacts from the poses it already receives.
- The flag must not bounce back and forth on one long scrape (the 2.5 s guard).
- Escaping by heli, on foot or by loco: the same lock as a race (#1115) applies, otherwise the carrier simply
  takes off.

## How it works today (what this builds on)

- `netbump.js`: pure `carShape`, `carContact`, `BUMP_DY`. Each device detects its own car's contacts against
  the sampled remote poses in `netContacts()` (`game.js:7286`).
- `netrace.js` + `game.js:7331-7470`: the race state machine — host-clock `t0`, countdown toasts
  (`stepNetRace`), host-owned state broadcast as `board`, `showNetResult`, `netRematch`, `netHostToLobby`.
- `netcodec.js`: `START_MODES = ['cruise', 'race']`, `parseStart`, `VALIDATORS`, `CODE_VERSION = 7`.
- Lobby buttons `#mpgo` / `#mprace` (`index.html:1062-1063`), shown in `renderLobby` (`game.js:7245-7248`).
- The standings plate `#netboard` / `#netpos` and its row renderer `nbRow` (`game.js:7366`).
- The target arrow reads `R.target` (`game.js:8873-8874`); in cruise mode `stepRace` sets it to `null`.

## Approaches considered

1. **Host detects contacts from poses (chosen).** Every step the host builds the shapes of all cars — its own
   from `P`, every guest's from `sampleRemote(track, hostNow())` — and checks the carrier against each other
   car with `carContact` and `BUMP_DY`. No new message from a guest, nothing to forge. Cost: guest-vs-guest
   contacts are judged on interpolated poses about one pose interval old; a graze one device saw may not
   count. Acceptable: the guard and the 60 s target make single grazes matter little.
2. **The bumper's device claims the steal, host verifies "near".** Mirrors the race `cp` message. More
   responsive for a guest bumper, but adds a guest→host message, a rate gate, and a near-check that is the
   same pose comparison as approach 1 anyway. Rejected: more surface, same truth.
3. **Piggy-back on the hit relay bits in the pose.** Every device already relays its own hits (#836 part b).
   The host could read `hit.to === holder`. Rejected: the relay carries hits between the two cars involved
   and the host does not see guest→guest hits unless it is one of them; and a pose's hit is a peer claim.

## Design

### Pure module `netflag.js`

No DOM, no three.js; `node --test` imports it.

```js
export const FLAG = { win: 60000, guard: 2500, countdown: 4000 };
// state: { holder, guardUntil, times: { [id]: ms }, names: { [id]: name }, last, over, winner }
createFlag(lobby, holder, now)        // every lobby player at 0 ms; guard starts at now (no steal at T0)
tickFlag(flag, now)                   // adds now - last to the holder; sets over/winner at FLAG.win
stealFlag(flag, to, now)              // { ok, flag }: refused while over, during the guard, to the holder, or to a non-player
dropFlagPlayer(flag, id, now)         // removes the row; a dropped holder passes the flag to the player with the least time (tie: lower id); < 2 left → over, winner = most time
flagTaker(holderShape, others)        // the id of the non-holder car the carrier overlaps (deepest pen), or null — others: [{ id, shape, dy }]
flagRows(flag)                        // [{ id, name, ms, holder }] sorted by ms desc, tie lower id
flagTarget(you, holder, positions)    // what the arrow points at: the carrier's position, or for the carrier the nearest other car
pickFirstHolder(lobby, rng)           // a uniformly random lobby player id
flagLocksSwitch(flag)                 // true while a flag game runs (countdown included), like raceLocksSwitch
```

Times are kept in host-clock ms; `tickFlag` clamps a held time at `FLAG.win`.

### Wire (`netcodec.js`)

- `CODE_VERSION` 7 → 8 (a new start mode and message; old and new builds must not mix).
- `START_MODES` gains `'flag'`: `{ type: 'start', mode: 'flag', t0, now, holder }`, `holder` an integer
  `0..MAX_PLAYERS-1`.
- New host-only message `flag`:
  `{ type: 'flag', holder, guard, over, rows: [{ id, name, ms }] }` — `holder` 0..3, `guard` ms left of the
  protection 0..`FLAG.guard`, `over` boolean, rows 1..4 with unique ids, clean names, `ms` finite in
  `0..FLAG.win`. A guest that receives one applies it; a host that receives one counts it as bad (`NET.bad++`).
  The validator imports `FLAG` from `netflag.js`.

### Game wiring (`game.js`)

- `NET.flag = { t0, go, shown, state? (host), view }` alongside `NET.race`, null outside the mode.
  `view` is the last applied `flag` message (every device, host included).
- Lobby: a third host button `#mpflag` ("Steal the flag" / "Fahnenklau"), same visibility and enable rules as
  `#mprace`. Click: `holder = pickFirstHolder`, broadcast the start, `netStartSession('flag', t0, null, holder)`.
- `netStartSession('flag')` runs `startRace('cruise')` (no checkpoints), places the car on `raceGrid` slot
  `NET.you` at `START`, creates the host state, shows the plate.
- Countdown: `stepNetFlag` mirrors `stepNetRace` — the car is held until `t0` (`netHeld` covers both), big
  3-2-1 toasts, "Go!".
- Host step (after `go`, not over): `tickFlag`; if the guard is off, build the shapes (own car from `P`, guests
  from `sampleRemote`, leaving/hidden/no-pose cars skipped, `dy` = height difference) and call `flagTaker`.
  A taker → `stealFlag`. Broadcast a `flag` message on every steal, every drop, at game over, and otherwise at
  4 Hz so the held times tick on the guests.
- Everyone, on a `flag` message: store it, re-render the plate, move the roof flag, play a short sound and a
  toast when the holder changed ("Anna has the flag!" / own: "You have the flag!"), and on `over` show the
  result.
- Roof flag: one small three.js group (pole + triangular cloth in a bright colour), re-parented onto the
  holder's car — the own car's mesh or the `NETCARS` entry's mesh at `entry.roof` height. While the guard runs
  it blinks (visible toggled at ~6 Hz).
- Standings plate: reuse `#netboard` / `#netpos`. Rows from `flagRows`, the right cell shows held time as
  `ss.s / 60 s` (number formatted with the OS locale), the holder's row gets a flag mark (🚩). `#netpos` shows
  "You have the flag" / "Chase Anna".
- Arrow: in cruise-mode `stepRace`, `R.target = NET.flag?.go ? flagTarget(...) : null`; the label is
  "Flag: Anna" / "Nearest chaser: Ben".
- Result: the lobby dialog with `#mpresult` showing `flagRows` as "1. Anna — 60.0 s", Rematch and Back to lobby
  for the host. `netRematch` restarts the mode that last ran (`NET.lastMode`).
- Disconnect: `netHostDrop` calls `dropFlagPlayer` and broadcasts.
- Locks: `raceBlocksSwitch` also blocks while `flagLocksSwitch(NET.flag)`.
- `netEndSession` clears `NET.flag`, removes the roof flag, hides the plate.
- Test hooks: `window.__mm.netFlag()` → `{ holder, guard, over, rows, go, flagOn }`.

### Strings (`strings.js`, en + de)

`mpFlag` (button), `mpFlagHint`, `flagYouHave`, `flagHas`, `flagStolen`, `flagYouLost`, `flagChase`,
`flagTarget`, `flagChaserTarget`, `flagResultTitle`, `flagHeld`.

## Constraints

- Buildless, vanilla JS, no new dependency.
- `game.js` edits only; `index.html` gets one button.
- Every inbound message goes through `parseMessage`; the host never trusts a guest for the flag.
- Tests: `node --test tests/netflag.test.mjs tests/netcodec.test.mjs`; one two-page Playwright test in the
  style of `tests/test_multiplayer_bump.py`.

## Left to the builder

- Exact flag mesh proportions and colour; the steal sound (reuse an existing SFX).
- Where the `flag` broadcast timer lives (in `stepNetFlag` with a 250 ms throttle is the obvious place).
