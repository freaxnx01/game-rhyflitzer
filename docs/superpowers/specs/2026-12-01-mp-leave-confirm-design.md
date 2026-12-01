# Ask before leaving a multiplayer session (#1284)

## Problem

A tester joined a race as a guest, finished it, pressed some key and was back in the main menu, out of the session.

Reproduced headless (Playwright, pair fixture of `tests/test_multiplayer_cruise.py`, 2026-12-01): host and guest finish a race, then the guest presses a key on the result screen.

| moment | guest `document.activeElement` | guest session | host `activeElement` |
|---|---|---|---|
| result screen shown | `mpleave` | true, role G | `mprematch` (session true) |
| after the guest pressed Space | `mpbtn` | **false**, role null, start overlay visible | `BODY`, session true |

Space on a focused `<button>` clicks it. Enter does the same (same code path, a click on the focused button).

Cause, in two parts:

- `showNetResult` ends with `(host ? $('mprematch') : $('mpleave')).focus()` (`index.html:7826`). A guest therefore has the focus on "Verlassen" (`#mpleave`, `index.html:1022`) the moment the result appears, while still holding the drive keys.
- `$('mpleave').onclick = netLeave` (`index.html:8196`) leaves at once. `netLeave` (`index.html:8139`) closes the link, clears `NET`, shows the start overlay.

The main-menu path does not ask either: `chooseMainMenu` (`index.html:8434`) asks only if `needsAbandonConfirm(R.state)` (`pause.js`), which is true for `racing` and `delivery` only. After a finish, or in a shared cruise (`armed`), `toMainMenu` (`index.html:8432`) calls `netLeave()` unasked.

## Design

1. **Focus.** On the result screen nothing gets the focus for a guest, so Enter or Space cannot hit "Verlassen". `showNetResult` blurs the active element for guests. The host keeps `#mprematch` (Enter there starts a rematch, never leaves).
2. **Question.** The existing abandon dialog (`#abandon`, `openAbandon`/`closeAbandon`, `index.html:1063`, `8435-8436`) is reused with a second wording, "Multiplayer wirklich verlassen?" / "Really leave multiplayer?", buttons "Bleiben" (focused) and "Verlassen". Host and guest alike.
3. **Which paths ask.** A pure rule in `pause.js`: in a session every way out asks the leave question, outside a session the old rule stays (`needsAbandonConfirm`).
   - `#mpleave` in the lobby/result dialog: asks. Cancel returns the focus to the button that asked (guest on the result screen: back to nothing focused; lobby: `#mpleave`).
   - Main menu from the pause menu while in a session: asks the leave question instead of "Abandon this run?" (leaving also ends the run, so one question covers both).
   - Not asked: `netHostGone` (the host vanished, `index.html:7636`), `netBack` without a session (connect dialog, no lobby), the tutorial exit.
4. **Keys.** Esc on the question cancels it. From the lobby the keydown handler routes through `netKey` (`index.html:7381`), which would run `netBack`, so `netKey` must hand Esc to the question first.

## Acceptance

- Guest result screen: `document.activeElement` is not `#mpleave`; Enter and Space leave the session unchanged (`__mm.net().session` stays true).
- Clicking `#mpleave` (host or guest) shows the question with the leave wording in the current language; "Bleiben"/Esc closes it, session stays; "Verlassen" ends the session.
- Main menu from the pause menu during a shared drive asks the same question; confirming leaves, cancelling returns to the pause menu.
- Outside a session the abandon question and Main menu behave as before.
- de and en strings exist.

## Assumptions

- **A1** [confirmed] "Immer, alle Wege": the "Verlassen" button and the way through the main menu both ask "Multiplayer wirklich verlassen?", for host and guests alike. In addition, after a race "Verlassen" no longer gets the focus, so Enter or Space cannot trigger it by accident. (User answer, quoted.)
- **A2** [high] The existing `#abandon` dialog is reused with swapped texts, not a second dialog. Rejected: a new dialog. `index.html:1063-1072` is generic two-button markup with its CSS (`index.html:407-436`).
- **A3** [med] In a session, Main menu from the pause menu shows only the leave question, not also "Abandon this run?". Rejected: two questions in a row. Leaving ends the run anyway (`toMainMenu`, `index.html:8432`).
- **A4** [med] The host's focus stays on `#mprematch` after a race. Rejected: blur for everyone. Enter on Rematch is harmless and the host needs the quick path (`index.html:7826`).
- **A5** [med] No question when the host disappears (`netHostGone`) or in the connect dialog without a session: nothing at stake, the guest is already out.
- **A6** [med] Cancel on the guest's result screen leaves nothing focused (as step 1), rather than focusing the "Verlassen" button again. Follows from the confirmed answer A1: after a race "Verlassen" gets no focus.

## Consequences

- Leaving a shared drive takes two clicks instead of one, for everybody.
- A race in progress in a session no longer shows "Lauf verwerfen?" from Main menu but the leave question.

## Out of scope

- #1262 (after one's own finish Esc opens no pause menu): `canPause` (`pause.js`) is false once `R.state` is `finished`. Related, left as is. After this fix a guest on the result screen still has only the "Verlassen" button and the main-menu path through other UI to leave, both now asked.

## Dependencies

- #1278 is editing `strings.js` and the pontoon parts of `index.html` at the same time. The edits here touch different keys and areas (`showNetResult`, `netKey`, `openAbandon`, `chooseMainMenu`); expect only a trivial rebase conflict at the end of `strings.js`.
