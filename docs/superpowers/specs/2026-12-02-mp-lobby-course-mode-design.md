# Course mode in the multiplayer lobby (#1285)

## Problem

The choice "courses in turn" or "random checkpoints" exists only in the settings dialog (`#setcourse`, `index.html:925`, stored under `COURSE_STORE.mode`, `courses.js:4`). The host has to leave the lobby to change it, and guests cannot see which mode is active. The race start already carries the host's course or seed (#1117: `courseWire`, `index.html:6805`; guests apply it through `courseFromWire`, `index.html:6786`), so what is missing is the control and its display in the lobby.

## Design

1. **Mode on the wire.** The `lobby` message gets an optional `course` field, `'turn'` or `'random'`. `lobbyMessage(lobby, you, course)` (`netrace.js:67`) takes the host's mode as a third argument (default `'turn'`) and `netHostBroadcast` (`index.html:7610`) passes `courseMode()`. The mode is not stored in the lobby object: its single source stays `COURSE_STORE.mode` in the host's localStorage, so the settings dialog and the lobby cannot drift.
2. **Validation.** `parseLobby` (`netcodec.js:306`) copies `course` into its fresh object only when present and in `COURSE_MODES`; any other value rejects the lobby, as a bad `cls` does. A missing field stays missing (the existing round-trip test `tests/netcodec.test.mjs:45` keeps passing); readers use `courseModeFrom(msg.course)`.
3. **CODE_VERSION: no bump.** `CODE_VERSION` (`netcodec.js:7`) prefixes the connection code only; the lobby message travels the data channel. The field is optional both ways: an older guest's `parseLobby` builds a fresh object and drops the unknown key, a newer guest reading an older host's lobby falls back to `'turn'`. Guests drive the host's course from the race start regardless. #1279 (siren) plans 5 to 6; this issue does not touch that number and needs no landing order against it.
4. **Host UI.** A new row `#mpcourserow` under the class row in `#mplobby` (`index.html:1007`): label "Strecke" / "Course" and two buttons (`#mpcoursebtns`, `data-course="turn|random"`, `aria-pressed`), built like the class buttons (`index.html:7680`) with the same CSS rules. Labels "Strecken der Reihe nach" / "Zufällige Checkpoints" (en: "Courses in turn" / "Random checkpoints"). A click writes `COURSE_STORE.mode`, re-renders the lobby, calls `renderSettings()` and `revertModeText()` (as `index.html:7210` does) and `netHostBroadcast()`.
5. **Same setting both ways.** `#setcourse` `onchange` (`index.html:7210`) additionally re-renders the lobby and, for a host with a lobby, broadcasts, so a change in the dialog shows in the lobby and reaches guests.
6. **Guest UI.** The row's buttons are hidden for guests; a text line `#mpcoursetext` shows "Strecke: Zufällige Checkpoints" (the chosen mode, from `NET.lobby.course`). `renderLobby` (`index.html:7669`) draws it, so it follows language switches.
7. **Who decides.** Only the host's setting counts; a guest's own `COURSE_STORE.mode` is ignored in a session (guests already take the host's course).

## Acceptance

- Host lobby shows the two-button course row with the current `COURSE_STORE.mode` pressed; a click flips it, `__mm.settings().course` follows, `#setcourse` shows the same value.
- Changing `#setcourse` while the lobby exists updates the lobby buttons and the guest's text.
- Guest lobby shows the mode as text, no buttons; it updates when the host flips it.
- A race started after "Zufällige Checkpoints" carries a `seed`; after "Strecken der Reihe nach" a `course` index (existing #1117 behaviour, not re-tested).
- A lobby message without `course` is accepted and read as `'turn'`; an invalid value is rejected.
- de and en strings exist.

## Assumptions

- **A1** [confirmed] How the choice looks: "Umschalter beim Host": the host gets a toggle in the lobby, "Strecken der Reihe nach" or "Zufällige Checkpoints", next to the car class choice. Guests see the chosen mode as text only. The toggle is the same setting as in the settings dialog (`COURSE_STORE.mode`): changing it in one place changes it in the other. (User answer, quoted.)
- **A2** [high] The mode is not added to the lobby object; it rides on the `lobby` message from `courseMode()` at send time. Rejected: a `course` field in `createLobby`/`setCourse` state. That would be a second copy of `COURSE_STORE.mode`, against A1's "same setting". `index.html:6765` is the existing reader.
- **A3** [high] No `CODE_VERSION` bump. Rejected: bump to 6. The version guards connection codes (`netcodec.js:145,156`), not data-channel messages, and the field is optional in both directions (`parseLobby` builds a fresh object, `netcodec.js:313`).
- **A4** [med] The row is shown for every region and world, also with one course only. Rejected: hiding it when `COURSE.list.length <= 1` (like `courseShown`, `index.html:6800`). The settings dialog shows `#setcourse` unconditionally (`index.html:924`), and random works on any world.
- **A5** [med] The row sits in the lobby dialog for cruise and race alike. Rejected: hiding it before a race is chosen. The lobby has no race/cruise selection before the start buttons (`index.html:1015-1016`); the mode is simply ignored by a cruise.
- **A6** [med] Buttons (like the class row) rather than a `<select>`. Rejected: a select. Two options fit the existing `aria-pressed` button pattern (`index.html:469-472`) and need no extra CSS.
- **A7** [med] English labels "Courses in turn" / "Random checkpoints". Rejected: reusing the settings words "In turn" / "Random" (`strings.js:557-558`). The user's German wording is longer and says what is rotated; en follows it, the settings strings stay unchanged.

## Consequences

- The host's settings-dialog change now also sends a lobby message to every guest.
- A guest's stored course mode is unused in a session (already so since #1117).

## Out of scope

- A per-race switch in the result screen or the rematch path; the mode in force is read by `pickCourse` at each start, so a change in the lobby after "Back to lobby" applies to the next race.

## Dependencies and landing order

- Lands after #1284 (leave confirmation; edits the lobby/result screen and pause in `index.html` and `strings.js`). Rebase onto it; expect a trivial conflict at the end of `strings.js` and near the lobby markup.
- #1278 (pontoon) and #1283 (bridge walls) edit other areas of `index.html`/`strings.js`; no real overlap.
- #1279 (siren, CODE_VERSION 5 to 6): independent, see Design 3.
