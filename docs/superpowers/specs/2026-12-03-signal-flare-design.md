# Multiplayer signal flare (#1280) - design

## Problem

In a shared drive the other players are small arrows on the minimap (`netmarks.js`, `drawNetMarks` `index.html:9067`)
and a car with a name tag that is only visible nearby. A tester wants to say "here I am" from far away: a signal
flare (Leuchtrakete) over the own car. The Ferris room already has a firework salvo on key 3 (`ferris.js:64`
`FERRIS_KEYS`, `pressFerrisFx` `index.html:4890`, particles via `ferrismesh.js:113` `setFireworks`), but that is a
room effect in the wheel's frame, not something that rises from a car anywhere in the world.

## Confirmed by the user

- Effect: a **rocket** rises from the car, a **bright flare ball in the player's paint colour** hangs for a few
  seconds and sinks slowly, with a **smoke trail**. The colour says who fired it.
- Key: **3 outside the Ferris room**. Inside the built Ferris room key 3 stays the firework salvo (`pressFerrisFx`
  is tried first, `index.html:5206`); everywhere else key 3 fires the flare. Help text (`index.html:593`,
  `strings.js` `keyFerrisFireworks`) gets a second row for the flare.
- Scope: **multiplayer only** (`NET.session`), **~10 s cooldown** against spam, and a **ping on the other players'
  minimap**.

## Design

### Wire: one new reliable message `flare`

- `{ type: 'flare', x, y, z }` from the sender's `P.x/P.y/P.z`; the host stamps `id` (the sender's lobby slot) and
  relays it to the other guests, exactly like `knock` (`netHostMessage` `index.html:7679`, `netGuestMessage` `:7721`).
  A guest never trusts an `id` in a message it sent; a guest applies a flare only with a stamped `id` of another
  player in `NET.lobby.players`, never its own.
- `netcodec.js` validator `parseFlare`: `x`, `z` finite and `|.| <= POS_MAX`, `y` finite in `[Y_MIN, Y_MAX]` (the
  pose bounds, `netcodec.js:22-23`), optional integer `id` in `0..MAX_PLAYERS-1`; a fresh object, nothing else copied.
- `CODE_VERSION` 6 -> 7. A new type is refused by an older build's `parseMessage` (counted in `NET.bad`), so nothing
  is misread; the bump follows the repo's precedent for the pontoon message (#1190, a new type that bumped) so that
  a flare never silently vanishes between two builds.
- Host gate `flareAllowed(seen, slot, now)` in `flare.js`, modelled on `pontoonAllowed` (`netsync.js:48`): one flare
  per slot per `FLARE.hostGap` = 9 s (one second under the sender's own cooldown, so link jitter never makes an
  honest second press look like spam); a refused flare counts `NET.bad` and is not relayed. The host's own key
  goes through the same gate.

### Pure module `flare.js` (node-tested, `tests/flare.test.mjs`)

- `FLARE = { cooldown: 10, hostGap: 9, rise: 1.2, height: 80, hang: 5, fade: 1, sink: 3, smoke: 24, ping: 10 }`
  (s, m, m/s, puffs, s).
- `flareReady(lastAt, now)` -> seconds still to wait (0 = ready), for the sender's toast.
- `flareAllowed(seen, slot, now)` -> the host gate.
- `flareAt(age)` -> `null` past `rise + hang + fade`, else `{ phase: 'rise'|'hang'|'fade', dy, glow, alpha }`: `dy`
  climbs to `height` over `rise` (ease-out), then sinks at `sink` m/s; `glow` 0.3 during the rise and 1 while
  hanging; `alpha` falls to 0 over the last `fade` s.
- `smokeAt(age, k)` -> `{ dy, size, alpha }` of puff `k` of `smoke`: spread along the rise path, growing and fading
  over the flare's life (the trail hangs in the air after the rocket is up).
- `pingAt(age)` -> `null` past `ping`, else `{ r, alpha }`: radius 6 -> 22 px, alpha 1 -> 0.

### index.html

- `FLARES` (array of `{ id, color, x, y, z, t0, ball, smoke }`) and `pressFlare()`: returns false when
  `!NET.session` (toast `flareOnlyMp`), false while cooling down (toast `flareWait` with the seconds), else launches
  the own flare (own paint `CHOICE.paint`) and sends `{ type: 'flare', x, y, z }` (host: gate + relay to every guest;
  guest: to `HOST_ID`). Key handler: after `pressFerrisFx` returned false and `$('overlay').hidden`, `Digit3`
  calls `pressFlare()`.
- A remote flare launches at the message's position in the sender's paint (`netPaintHex(player.paint)` from
  `NET.lobby`), and pushes a ping `{ id, color, x, z, t0 }` into `FLARE_PINGS`. The own flare pushes no ping.
- Rendering: per flare one `THREE.Sprite` (additive, `fog: false`, `depthWrite: false`, scaled 6 m) in the colour
  for the ball, and one `THREE.Points` (grey, additive, `sizeAttenuation`) with `FLARE.smoke` puffs for the trail;
  `stepFlares()` from the loop next to `stepNetCars()` (`index.html:9548`) moves them by `flareAt`/`smokeAt` and
  removes a finished flare from the scene.
- `drawFlarePings(v)` after `drawNetMarks(v)` in `drawMap()`: a stroked ring per live ping, in its colour, using
  `pingAt`; on the minimap and the Tab map.
- Sound: `SFX.hiss(0.6)` on the own launch; a remote launch plays it only when `netGainTo(id) >= 0.02` (the knock's
  distance gate, `index.html:8154`).
- Hooks: `__mm.pressFlare()`, `__mm.flares()` -> `[{ id, color, age }]`, `__mm.flarePings()` -> `[{ id, color }]`.
- Strings (en/de): `keyFlare`, `flareFired`, `flareWait` (`{n}` seconds), `flareOnlyMp`.

### Tests

- `tests/flare.test.mjs` (pure), new `flare` cases in `tests/netcodec.test.mjs`, and one Playwright pair test
  `tests/test_multiplayer_flare.py`: host fires via `__mm.pressFlare()`, the guest shows a flare of id 0 in the host's
  paint and one ping; a second press within the cooldown returns false and adds nothing on the guest; the guest
  fires and the host shows id 1; `net().bad == 0` on both.

## Out of scope

A touch button (the Ferris fireworks have none either, `hints.js:48` `touch: false`), a flare in single player, a
sound of its own beyond the hiss, the race standings HUD (#1281, enriched in parallel; `#netopp`/`#netpos` untouched).

## Assumptions

- **C1** [confirmed] Effect: "Leuchtrakete": a rocket rises, a bright flare ball in the player's colour hangs for a
  few seconds with a smoke trail. Colour identifies who fired it.
- **C2** [confirmed] Key: "3 ausserhalb Riesenrad": inside the Ferris wheel room key 3 stays the firework salvo
  (`FERRIS_KEYS.fireworks`, `pressFerrisFx` in index.html); everywhere else key 3 fires the signal flare. Update
  the help/keys text (index.html ~line 593, strings.js) accordingly.
- **C3** [confirmed] Scope: "Nur MP, mit Abklingzeit": only in multiplayer, ~10 s cooldown against spam, and a ping
  on the other players' minimap.
- **A1** [high] A new reliable `flare` message carrying the launch position, relayed by the host with a stamped id
  (the knock pattern, `index.html:7679`). Rejected: a pose flag bit (bit 7 was the last free one, `netsync.js:20`)
  and reading the sender's position off its remote car (hidden after 3 s of silence, `netsync.js:6` `HIDE`).
- **A2** [high] `CODE_VERSION` 6 -> 7, as the pontoon message did (#1190, `netcodec.js:8`). Rejected: no bump (an
  old build would silently drop every flare).
- **A3** [high] Host-side gate of 9 s per slot (`hostGap`), sender-side cooldown 10 s with a countdown toast. A
  refused flare counts `NET.bad` like a refused pontoon press (`index.html:7681`).
- **A4** [med] Sizes and timing: rise 1.2 s to 80 m over the car, hang 5 s sinking 3 m/s, fade 1 s, 24 smoke puffs,
  a 6 m additive sprite without fog so it reads from far away. Numbers live in `FLARE` for tuning.
- **A5** [confirmed] ("Pulsierender Ring 10 s", 2026-12-03) The minimap ping is an expanding ring at the launch spot for 10 s in the sender's colour, drawn on
  the minimap and the Tab map; the own flare makes no ping (you know where you are).
- **A6** [med] Launch sound: the existing `SFX.hiss` (`index.html:5277`), remote through the knock's distance gate.
  Rejected: a new synthesised rocket sound (more scope than the issue asks).
- **A7** [confirmed] ("Hinweis «Nur im Multiplayer»", 2026-12-03) Outside a session key 3 (outside the Ferris room) shows the toast `flareOnlyMp` instead of doing
  nothing, so the help row does not look broken in single player.
- **A8** [med] No touch button in this issue; the keys row and help text only.
- **A9** [confirmed] ("Feuerwerk soll als Hinweis in MP erscheinen", 2026-12-03) In a multiplayer session the discovery-hint card
  (#1090, `hints.js`) shows one hint, `flare`: cap <kbd>3</kbd>, icon 🎆, text `hintFlare` (de 'Zünde mit 3 eine Leuchtrakete,
  damit die anderen Dich finden' / en 'Press 3 to fire a flare so the others can find you'). Today `hintScope` returns 'none'
  in multiplayer (`hints.js:103`), so no hint ever shows there; a new scope 'mp' allows exactly the hints of the new kind 'mp',
  and every other scope rejects kind 'mp'. It shows in free drive only, not while a race runs (countdown or racing), once per
  device until seen (the normal seen store, `maxShows`). Desktop only, like the flare itself (`touch: false`, A8).

## Consequences

- Mixed builds cannot meet any more after the bump: a code from the current build is refused by the next one
  (`error: 'version'`), as after every earlier wire change.
- One more reliable message type on the `ev` channel; at most one every 9 s per player, so no bandwidth effect.
- Per live flare one sprite and one small points cloud in the scene (at most 4 at once, `MAX_PLAYERS`).
- `drawMap()` gains one loop over `FLARE_PINGS` per frame (at most 3 rings).
