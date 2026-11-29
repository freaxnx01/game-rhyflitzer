# Music button shows what it switches (#1118)

## Problem

Testers in a two-player race (2026-11-20) switched the music off and could not get it back.

Reproduced headless (Playwright, Chromium, autoplay allowed and blocked, 2026-11-29):

- Every plain path works. The menu button (`#musicbtn`), the settings switch (`#setmusic`) on the start screen and in the pause menu, key 5, a reload with the stored setting, and M combined with 5 all switch off and back on. `RADIO.state().playing` follows each time.
- **The broken path is the start overlay while a run is still on.** `RADIO.inRun` is `R.state !== 'ready'` (`index.html:5189`). That includes the result screen (`R.state = 'finished'`) and the multiplayer lobby after a race: `netAbandonRun` leaves a finished race in `'finished'` (`index.html:7978`) and `netBackToLobby` shows the overlay (`index.html:7985-7987`).
- In that state `#musicbtn` calls `RADIO.cmd('power')` (`index.html:6951`), which toggles the **car radio** `S.on` (`index.html:5162-5163`). Its label comes from `renderMusicBtn`, which reads the **menu music** `RADIO.menuOn()` (`index.html:6950`). The in-run `cmd` path also never re-renders the button.

Measured sequence: start a run, press 5 (radio off), finish (`__mm.finishNow()`):

| step | `on` | `playing.fm` | `#musicbtn` |
|---|---|---|---|
| after finish | false | false | "Music: on" |
| click 1 | true | true | "Music: on" |
| click 2 | false | false | "Music: on" |

The button says "on" while nothing plays, and clicking it never changes the label. A player who clicks it an even number of times is back to silence and decides it is broken. The settings switch in the same state shows "off" (`index.html:7028`), so the two controls contradict each other.

Multiplayer makes it worse: after one's own finish the overlay stays hidden and the car keeps driving (`netRaceFinish`, `index.html:6768`). Escape no longer opens the pause menu (`canPause`, `pause.js:32-33`), so the settings switch is out of reach and only key 5 is left.

## Design

One rule for "is the music on" that both controls use: the car radio while a run is on, the menu music otherwise. It is the rule `renderSettings` already uses inline.

- `settings.js`: `export const musicShownOn = (r) => (r.inRun ? r.on : r.menuOn);`, next to `musicCaptionKey`.
- `renderSettings` and `renderMusicBtn` both use it.
- `#musicbtn` is re-rendered after every in-run `RADIO.cmd` and whenever `tick()` sees the run start or end. Then the label follows key 5, the touch radio panel and the run changes too.

## Acceptance

- On the result screen, after the radio was switched off in the run, `#musicbtn` reads "Music: off" (`aria-pressed="false"`).
- One click there reads "Music: on" and Rhyflitzer FM plays (`playing.fm`). A second click reads "Music: off" and it stops.
- On the plain start screen the button still switches the menu music (no change).
- `#musicbtn` and `#setmusic` always show the same on/off.

## Out of scope

- Opening the pause menu after a multiplayer finish (`canPause` in `'finished'`). That is a pause-rule change and a separate issue.
- Resetting `R.state` to `'ready'` on the multiplayer back-to-lobby. That would change the result path.
- No audible feedback when the switch is flipped inside the pause menu: everything is held until resume (`SFX.onHold`, `index.html:5170-5175`). This works as designed.
