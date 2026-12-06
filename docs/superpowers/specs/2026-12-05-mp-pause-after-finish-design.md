# #1262 Esc opens no pause menu after your own finish in a multiplayer race - design

Issue: #1262. Related: #1180 (no Restart in a net race, `withoutRestartInNetRace`), #1284 (leave question, `leaveRule`), #1118 (found it, assumption A3 of its spec).

## Problem

In a multiplayer race, after the own finish the car keeps driving, but <kbd>Esc</kbd> (and <kbd>P</kbd>, and the II button, and a hidden tab) open no pause menu. The settings (music switch and the rest) are out of reach until the race is over; only key 5 still switches the radio.

## Measured cause

- `netRaceFinish()` sets `R.state = 'finished'` (`index.html:7107`). It never shows the single-player result overlay, so `$('overlay').hidden` stays `true`.
- `inRun()` is `canPause($('overlay').hidden, R.state)` (`index.html:8736`); `canPause` accepts only `armed | racing | delivery` (`pause.js:32-33`).
- Node proof (repo's own module, run 2026-12-05): `canPause(true, 'finished') === false` while `canPause(true, 'racing') === true`; `pauseKeyAction({code:'Escape',...}, {paused:false, canPause:false}) === 'pass'`, so the key falls through to the game and nothing happens.
- Not reproduced on two live world pages (two world pages can OOM under 2 GB); the code path above is complete, and the existing `tests/test_multiplayer_race_finish.py` already drives a host to `state === 'finished'` with the overlay hidden, which the plan's Playwright test reuses.

## Decision (confirmed)

After the own finish in a multiplayer race, Esc opens the usual pause menu. Scope is only after the own finish, not before it.

## Design

1. `canPause(overlayHidden, raceState, netRace = null)` in `pause.js`: unchanged for every state except `'finished'`, which pauses only while a network race is set and not over (`!!netRace && !netRace.over`).
2. `index.html:8736`: `inRun` passes `NET.race` as the third argument.
3. When the host's board says the race is over, `netApplyBoard` (`index.html:7986`) calls `closePause()` before `showNetResult`, so the result/lobby dialog never opens on top of a frozen pause menu (the loop skips every step while `PAUSE.on`, line 9742). `closePause` is a no-op when no pause is open.

Everything else already fits: the menu hides "Restart race" in a net race (`withoutRestartInNetRace`, `pause.js:27-30`, `NET.race` not over), Main menu asks the leave question in a session (`leaveRule`), and once the race is over the lobby dialog (`netOpen()`) swallows keys before `pauseKey` runs (`index.html:5280`), so Esc there is unchanged.

Single player is unchanged: `NET.race` is `null`, so `'finished'` still returns false; and the single-player `finish()` shows the overlay (`index.html:7096`), so `overlayHidden` is false there anyway. The tutorial/hunt/view `'finished'` states have `NET.race === null` too.

## Assumptions

- **A1** [confirmed] After your own finish, Esc opens the usual pause menu. Answer given 2026-12-05: "Normales Pausenmenü". The world keeps running in multiplayer anyway; "Restart race" is already hidden in a net race (`withoutRestartInNetRace`, `pause.js:27-30`); "Leave" already asks first (#1284, `leaveRule`, `pause.js:46-49`). Scope is only after your own finish, not before the finish during the race.
- **A2** [high] The rule is a third parameter on `canPause` rather than a new function. Rejected: a separate `canPauseNet`. `canPause` is the single place `inRun` and `pauseKeyAction` get their answer (`index.html:8736`, `8769`).
- **A3** [high] Single player is untouched. Evidence: `canPause(true, 'finished')` stays false with `netRace` null/undefined; single-player `finish()` shows the overlay (`index.html:7096`).
- **A4** [med] Close the pause menu when the host's board turns `over` (`netApplyBoard`). Rejected: leaving the pause open under the result dialog. Reason: both are `position:fixed; z-index:30` (`index.html:425`, `456`) and the loop stays frozen while `PAUSE.on` (line 9742); a pause opened after the own finish makes this timing common (it was already possible before the finish). The user decided only the Esc behaviour, so this is the minimal guard that keeps that decision from stranding someone.
- **A5** [confirmed] ("So lassen, eigenes Issue", 2026-12-05; follow-up #1391) No change to the loop freeze: while the menu is open the local simulation is frozen (`index.html:9742`), including the host's 60 s write-off tick (`stepNetRace`, `index.html:7967`), exactly as for a pause during the race today. Rejected: keeping the loop running in multiplayer (a much larger change, own issue). Note: this partly contradicts the premise "the world keeps running in multiplayer anyway" in A1 - it runs for the others, not for the paused device.
- **A6** [high] Test shape: one node unit test for the rule plus one Playwright file (`tests/test_multiplayer_pause_after_finish.py`), reusing the pair fixture. Rejected: running the whole multiplayer suite (about 2 h).

## Consequences

- The pause menu now exists for a finished net racer: Resume, vehicle change, style, timetable, About, Settings, Main menu (Restart race hidden). A vehicle change after the finish sets `R.swapped`, which has no effect in a net race (no best time is written, A10 of #837).
- While a finished racer sits in the pause menu, their local loop is frozen (A5): the host's 60 s write-off for the others does not tick until Resume.
- A hidden browser tab (`visibilitychange` calls `openPause`) now also pauses a finished net racer.

## Acceptance criteria

- After the own finish in a net race (race not over), Esc and P open the pause menu; Esc again resumes.
- That menu has no "Restart race" and Main menu asks the leave question.
- When the race turns over while the menu is open, the menu closes and the result dialog shows.
- Single player: no pause on the result screen, nothing else changes.
- Node: `canPause(true, 'finished', { over: false }) === true`; `{ over: true }`, `null` and no argument are false.
