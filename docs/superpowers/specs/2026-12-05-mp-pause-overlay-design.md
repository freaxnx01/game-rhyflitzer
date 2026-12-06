# #1391 The host's pause menu stalls the race for everyone - design

Issue: #1391. Found while enriching #1262 (its spec `2026-12-05-mp-pause-after-finish-design.md`, A5). Related: #1284 (leave question, `leaveRule`), #837 (net race, 60 s write-off).

**Lands after #1262: both change the pause logic (pause.js, inRun).** #1262 (PR#1394) adds a `netRace` parameter to `canPause`, passes `NET.race` from `inRun` (`index.html:8739`) and closes the pause in `netApplyBoard` (`index.html:7986`) when the race turns over. This design builds on that and does not repeat it.

## Problem

`loop()` skips every simulation step while `PAUSE.on || BORDERINFO.open || TTV.open` (`index.html:9745`). In a multiplayer session that freezes the paused device completely. For a guest it stops only its own view of the world; for the **host** it also stops the race authority: `stepNetRace()` (`index.html:7963`, called from `frame()` at 9750) runs the 60 s write-off tick (`tickRace`) and the board broadcasts. Until the host resumes, nobody's race can end. #1262 makes the menu reachable after the own finish, so a host who finishes first and opens it stalls everyone.

The cause is known from the code path above; no reproduction was run (no dry runs, per the enrich cost rules).

## Decisions (confirmed)

- In a multiplayer session the pause menu is only an overlay: world, other cars, net sync and the host's race logic keep running. Same for host and guests. Single player unchanged.
- While the menu is open in a session, the own car's throttle and steering are released and it brakes to a standstill.

## Design

1. **`loopMode({ paused, dialog, carsel, inSession })`** in `pause.js` (pure) returns what the loop runs this frame:
   - `'run'`: nothing holds, or something holds in a session (not the vehicle change). `frame(dt)` as usual.
   - `'frozen'`: single player with the pause, the timetable or the border info open. Today's frozen branch, unchanged.
   - `'net'`: in a session with the pause's vehicle change open (`CARSEL.on`). The frozen showroom branch plus `stepNetCars()` and `stepNetRace()`, so remote cars and the host's race logic keep going.
2. **`menuHoldInput(vf)`** in `pause.js` (pure): `{ gas, brake, stopped }`. `brake` while rolling forward faster than 0.5 m/s, `gas` while rolling backward faster than 0.5 m/s, `stopped` at or below 0.5 m/s. Plain `brake` alone does not work: at `vf <= 0.5` the brake reverses (`index.html:6796`).
3. **`menuHeld()`** in `index.html`: `!!NET.session && (PAUSE.on || BORDERINFO.open || TTV.open)`.
4. **`stepCar`** (`index.html:6782-6788`): with `menuHeld()`, keys and touch are `NO_INPUT`, the autopilot is not asked, and gas/brake come from `menuHoldInput`. Once `stopped` on the ground, the car is held at rest the same way the grid hold does it (`netHeld`, line 6785).
5. **`loop()`** (`index.html:9745`) switches on `loopMode(...)`.
6. `window.__mm.pause()` (line 8790) also reports `speed` and `held` for the browser test.

## Assumptions

- **A1** [confirmed] How should the pause menu act in a multiplayer session? Answer given 2026-12-05: "Nur Overlay, Spiel läuft". In a multiplayer session the pause menu is only an overlay; the world, the other cars, the net sync and the host's race logic (incl. the 60 s write-off tick, `stepNetRace`) keep running. Same for host and guests. Single player is unchanged (pause still freezes).
- **A2** [confirmed] What does your own car do while the menu is open in a multiplayer session? Answer given 2026-12-05: "Bremst und bleibt stehen". Throttle and steering are released and the car brakes to a standstill, so it does not roll off uncontrolled and the others see it standing.
- **A3** [high] "Multiplayer session" means `NET.session`: shared drive and race, host and guest. Rejected: `NET.race` only. `netStartSession` sets it for every mode (`index.html:8069`), and `chooseMainMenu` already keys the leave question on it (`index.html:8750`). A host who stalls a shared drive also stalls the remote cars' view, and nothing else differs.
- **A4** [high] The loop rule is a pure function in `pause.js` with node tests. Rejected: an inline condition in `loop()`. `pause.js` is the repo's pure-rule module for the pause (`canPause`, `leaveRule`, tested in `tests/pause.test.mjs`).
- **A5** [confirmed] ("Ja, alle drei gleich", 2026-12-05) The timetable and the border info dialog, the loop's two other freeze reasons (`index.html:9745`), also stop freezing in a session, with the same car brake. Rejected: only `PAUSE.on`. The timetable opens from the pause menu (`openTimetable('pause')`, `index.html:8961`) and would freeze the host again; the border info dialog has the same stall. Both already clear the keys and swallow key input (`index.html:8944`, `8963`, `5280`).
- **A6** [med] The pause's vehicle change in a session (`openVehicleSwap`, `index.html:7404`) keeps the frozen showroom branch and adds only `stepNetCars()` and `stepNetRace()`. Rejected: full `frame()`, because `stepCar` rewrites `car.position` every frame and would pull the car off the showroom stage (`showcaseCar`, `index.html:7401`). Rejected: hiding "Change vehicle" in a session (a UI change nobody asked for). During the change the own car stands where it was, unstepped, as today.
- **A7** [confirmed] ("Ton bleibt stumm", 2026-12-05) Sound stays held while the menu is open in a session (`holdSound(true)`, `index.html:8744`): engine, remote cars, radio and recorder pause as in single player. Rejected: keeping audio on. The radio's and the recorder's hold handlers (`index.html:5480`, `9580`) are built on "menu = silence", and the menu's sound was not part of the question.
- **A8** [high] Brake to standstill via `menuHoldInput`, then rest below 0.5 m/s on the ground. Rejected: holding the brake key, which reverses at low speed (`index.html:6796`). The rest uses the grid-hold pattern (`index.html:6785`).
- **A9** [high] An active autopilot is not asked while held and drives on after Resume (`AUTOP.on` stays). Same as single player, where the frozen loop also just resumes it.
- **A10** [high] The race clock keeps running in a session: `stepRace` adds `dt` to `R.t` while racing (`index.html:6992`) and now runs under the menu. Follows from A1.
- **A11** [high] Key handling under the menu is unchanged: `openPause` clears `keys` (`index.html:8744`) and `pauseKeyAction` swallows every game key while paused (`pause.js`, `pausedAction`/`menuAction`).
- **A12** [high] A hidden tab stays out of scope: `visibilitychange` opens the pause, but the browser stops `requestAnimationFrame` in a hidden tab anyway, so a host with a hidden tab still stalls. Not fixable in the loop rule.
- **A13** [high] Lands after #1262 (PR#1394). Its `canPause` change and the `closePause()` in `netApplyBoard` stay as they are.
- **A14** [high] Tests: node unit tests for `loopMode` and `menuHoldInput`, one Playwright file `tests/test_multiplayer_pause_overlay.py` reusing the `pair` fixture and `start_race`. Rejected: running the whole multiplayer suite (about 2 h).

## Consequences

- The host's 60 s write-off and board updates now tick while the host's menu is open; a race can end under the host's menu (then #1262's `closePause()` in `netApplyBoard` shows the result).
- A grid countdown runs on under the menu; at GO the car stays held by the menu brake.
- Behind the overlay the HUD, hints and toasts keep updating.
- On foot, in the loco or in the helicopter in a session, the keys are cleared but there is no special brake: the walker stands, the loco and the helicopter do what they do with no input.
- The comment in PR#1394's `tests/test_multiplayer_pause_after_finish.py` (`pass_checkpoint`) about the host's frozen render loop becomes stale; the test still holds.
- A hidden host tab still stalls the race (A12). Possible follow-up: a host race tick on a timer instead of `requestAnimationFrame`.

## Acceptance criteria

- In a multiplayer session (host or guest), with the pause menu open, remote cars keep moving and the host's race logic keeps ticking.
- With the menu open in a session, the own car brakes to a standstill and stays there; the others see it standing.
- The race clock keeps running under the menu in a session.
- The timetable and the border info dialog do not freeze the world in a session.
- Vehicle change from the menu in a session: showroom as before, remote cars and the host's race logic keep running.
- Single player: pause, timetable and border info still freeze everything; `tests/test_pause.py` unchanged and green.
- Node: `loopMode` and `menuHoldInput` tests pass.
- CHANGELOG `[Unreleased]` entry.
