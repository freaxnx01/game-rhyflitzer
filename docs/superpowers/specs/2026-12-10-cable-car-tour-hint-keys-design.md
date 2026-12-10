# Cable-car tour hint names the keys (#1682) Design

## Problem

Future tour station 3 shows "Steig aus und nimm die Seilbahn über den Rhein." (`tourHintSeilbahn`, `strings.js` DE+EN, set from `future.js:19`) with no keys. A tester in the yellow ring at the Sisseln valley station did not know how to go on.

## Facts (code)

- Get out: `getOut`, `KeyZ`, `controls.js:31` (touch: `menu`, label `barGetOut`).
- Boarding: `cableNear` (`game.js:1960`) within 6 m of the waiting cabin (`cablecar.js:43`); `contextAction` returns `board` (`game.js:5337`), key E (`controls.js:50`), run by `boardCable()` (`game.js:5342`).
- The context prompt "E · Seilbahn fahren" (`cablePrompt`) already shows on foot near the cabin (`game.js:5460`). The issue's second idea needs no work.
- The tour hint is written as plain text by `renderTourHint` (`game.js:6645`, `textContent`) from `tr(st.hint)` in three places (`game.js:6629`, `6634`, `6640`).
- The tutorial builds its key text with `howTo(step, coarse)` (`tutorial.js:46`) and `TUT_COARSE` (`game.js:6439`).

## Design

- `tourHintSeilbahn` becomes a function `(getOut, board) => text` in both languages, like `tutStepGetOut`.
- New helper `howText(how)` in `game.js` next to `howHtml` (`game.js:~6606`): plain-text twin, `how.via === 'key'` gives the cap (`Z`), `button` gives `tr('tutButton', label)`, `menu` gives `tr('tutMenu', label)`. Existing strings `tutButton`/`tutMenu` are reused.
- Get-out text: `howText(howTo({ context: 'car', action: 'getOut' }, TUT_COARSE))`, so touch reads "☰ → aussteigen".
- Board text: key `E`; on touch the context button has a dynamic label, so use a new string `tourBoardTouch` ("die Taste an der Kabine" / "the button at the cabin"). One helper `seilbahnHint()` in `game.js` calls `tr('tourHintSeilbahn', getOutText, boardText)`.
- The three `tr(...hint)` call sites use a small `stationHint(st)` that returns `seilbahnHint()` for `st.hint === 'tourHintSeilbahn'` and `tr(st.hint)` otherwise. The text is recomputed each frame (language switch follows), `renderTourHint` still writes only on change.
- Texts: DE `Steig aus mit Z, geh zur Kabine und drück E, um über den Rhein zu fahren.` EN `Get out with Z, walk to the cabin and press E to ride across the Rhine.`

## Assumptions

- **A1** [high] Plain text, not key-cap graphics. Rejected: reuse `tutorialHintHtml`. `renderTourHint` uses `textContent` (`game.js:6645`) and the other tour hints are plain.
- **A2** [high] The "E: Einsteigen" prompt needs no change. `game.js:5460` already shows `cablePrompt` on foot near the cabin.
- **A3** [med] One hint text for in-car and on-foot, not two states. Rejected: switch on `FOOT.on`; the sentence reads correctly in both.

## Consequences

- `tr()` of `tourHintSeilbahn` now needs arguments; any test that asserts the raw string must call it.

## Out of scope

Other tour hints, the cable-car ride itself, key remapping.
