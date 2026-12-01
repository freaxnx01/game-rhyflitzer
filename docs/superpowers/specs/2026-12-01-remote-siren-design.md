# Remote siren: the other player sees and hears the fire engine's siren (#1279)

## Problem

Key 2 switches the Rhy Löschi's blue lights and two-tone siren (`SIREN_S.on`, `index.html:4282`, key handler `index.html:5114`). `poseFlags()` (`index.html:7891`) never sends it, so the other players see a dark car and hear nothing.

## Cause (pinned from the code, no reproduction run)

- The pose flag byte carries `visible, head, brake, left, right, nitro, horn` = bits 0-6 (`netsync.js:19`). Bit 7 is the only bit left, and it is reserved: `encodePose` masks `flags & 0x7f` (`netcodec.js:51`), `parsePose` returns null for `flags & 0x80` (`netcodec.js:85`).
- A remote car is a clone (`cloneStageVehicle`, `index.html:8272`); it keeps head/tail lamps, blinkers and flames, but not the beacon materials. The remote siren has no voice either: `SFX.siren` is one singleton for the own car (`index.html:5198`).

## Decision

Reuse the horn pattern (#1112), but as a level, not an event:

- `FLAG.siren = 128` (bit 7). The sender sets it while `SIREN_S.on`. The `encodePose` mask becomes `0xff`, `parsePose` stops refusing bit 7 (no reserved bit is left). `CODE_VERSION` 5 -> 6: an old build refuses a pose with bit 7 set, so old and new builds must not mix (same reason as #1112).
- Lights: `cloneStageVehicle` also returns the clone's beacon materials (`userData.beacon`, 0 = left, 1 = right, as `index.html:4186`). While the bit is on, `stepNetCars` drives them with `beaconLevels` / `beaconGlow` (`siren.js`) on a per-car clock that starts at the rising edge; off = `beaconGlow(0)`.
- Sound: one siren voice per remote car, started when the bit is on and the car is in hearing range, stopped on the falling edge or when the car is dropped, and silent (not stopped) while `hearGain` is under 0.02. Pitch follows `sirenNote(clock)`, volume `SIREN.gain * netGainTo(id)`, updated every frame. `startSiren` (`sound.js:162`) gets a `level(g)` method for that.

## Behaviour

- Player A presses 2 in the fire engine: on B's screen the blue lights flash left/right in turn on A's car, and B hears the two-tone siren, quieter with distance, silent past 160 m.
- A presses 2 again, swaps vehicle (`setVehicle` clears `SIREN_S.on`) or leaves: lights dark, voice stopped.
- Muted or held audio stays silent, like the remote horn.

## Assumptions

- **A1** [confirmed] What the other players notice: "Blaulicht und Ton" - the blue lights flash on the remote car, and the siren sound is heard with distance falloff, like the remote horn today (#1112, `hearGain` in netsync.js).
- **A2** [high] The siren travels as pose flag bit 7 (128). Rejected: a separate reliable message (the horn and lamps already ride the pose, and one source of truth avoids a stuck siren). `netcodec.js:51` and `:85` show bit 7 is the last free bit.
- **A3** [high] `CODE_VERSION` is bumped 5 -> 6. Rejected: keeping 5 (an old build drops every pose of a siren driver, `netcodec.js:85`, so the car would freeze). Precedent: `netcodec.js:7`, #1112.
- **A4** [high] The bit is a level (`SIREN_S.on`), with no linger timer like `HORN.until` (`index.html:7889`): the siren runs until switched off, so a lost unreliable pose is repaired by the next one.
- **A5** [med] The remote siren is a continuous voice with a live volume, not a one-shot like `hornAt` (`index.html:8032`): the horn lasts about a second, the siren runs for minutes.
- **A6** [med] Beacon and tone phase is a local clock started when the bit is first seen, not synced across devices; two listeners may hear a slightly different phase. Syncing would need the host clock for no visible gain.
- **A7** [high] No new strings: no text is added, so `strings.js` is untouched.

## Consequences

- Old and new builds cannot join one session (the version is in the room code), as with #1112.
- Each siren-running remote car adds one oscillator pair (at most 3 other players).
- Several sirens can sound at once, each at its own distance.

## Landing order

#1278 (pontoon move) is being implemented at the same time and edits `netsync.js`, `strings.js` and `index.html`. This issue touches only the one `FLAG` line in `netsync.js`, `stepNetCars` / `cloneStageVehicle` / `poseFlags` / `buildNetCar` in `index.html`, and not `strings.js`. Either can land first; the second rebases (a trivial conflict at most, in `tests/netsync.test.mjs` if both append tests).

## Acceptance criteria

- [ ] With the siren on, the other player's screen flashes the blue lights on the remote car; dark again when switched off.
- [ ] The other player hears the siren, loudest near, silent beyond 160 m; it stops when switched off, on a vehicle swap, or when the sender leaves.
- [ ] `FLAG.siren` round-trips through `encodePose`/`parsePose`; `CODE_VERSION` is 6.
- [ ] Horn, lamps, nitro and the own car's siren behave as before.
