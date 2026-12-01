# Ask before leaving a multiplayer session (#1284) Implementation Plan

**Goal:** Every way out of a multiplayer session asks "Multiplayer wirklich verlassen?", and a guest's result screen no longer focuses "Verlassen".

**Spec:** `docs/superpowers/specs/2026-12-01-mp-leave-confirm-design.md`. Verification: node unit test plus ONE Playwright file, run in the foreground, never the full suite:
`cd tests && systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 python3 -m pytest test_multiplayer_leave_confirm.py -q`

**Name clashes:** `index.html` is one module. Before using any name below, `grep -n "<name>" index.html strings.js pause.js` again (#1278 runs in parallel and may add names). Candidates: `leaveRule`, `ABANDON`, `askLeave`, `mpLeaveTitle`, `mpLeaveStay`, `mpLeaveOk`, `mpLeaveHint`. Rename on a hit.

### Task 1: Pure rule in pause.js (node test first)

**Files:** `pause.js`, `tests/pause.test.mjs`

- [ ] Add to `tests/pause.test.mjs` (extend the import line 4 with `leaveRule`):

```js
test('leaveRule: a session always asks the leave question', () => {
  assert.equal(leaveRule(true, 'finished'), 'leave');
  assert.equal(leaveRule(true, 'armed'), 'leave');
  assert.equal(leaveRule(true, 'racing'), 'leave');
});
test('leaveRule: outside a session the old abandon rule holds', () => {
  assert.equal(leaveRule(false, 'racing'), 'abandon');
  assert.equal(leaveRule(false, 'delivery'), 'abandon');
  assert.equal(leaveRule(false, 'armed'), 'none');
  assert.equal(leaveRule(false, 'finished'), 'none');
});
```

- [ ] Run `node --test tests/pause.test.mjs`: fails (no export).
- [ ] Add to `pause.js`, below `needsAbandonConfirm`:

```js
// #1284: in a multiplayer session every way out asks the leave question (it also covers a running race); else the old rule
export function leaveRule(inSession, raceState) {
  if (inSession) return 'leave';
  return needsAbandonConfirm(raceState) ? 'abandon' : 'none';
}
```

- [ ] `node --test tests/*.test.mjs` passes. Commit `feat(multiplayer): pure rule for the leave question (#1284)`.

### Task 2: Strings (de and en)

**Files:** `strings.js`

- [ ] Next to `abandonHint` in the en block (~line 650) and the de block (~line 1572) add:

```js
  mpLeaveTitle: 'Really leave multiplayer?',
  mpLeaveStay: 'Stay',
  mpLeaveOk: 'Leave',
  mpLeaveHint: 'Esc: stay',
```
```js
  mpLeaveTitle: 'Multiplayer wirklich verlassen?',
  mpLeaveStay: 'Bleiben',
  mpLeaveOk: 'Verlassen',
  mpLeaveHint: 'Esc: bleiben',
```

- [ ] If a strings test checks key parity de/en (`ls tests | grep -i string`), run it. Commit. Keep the insert next to `abandonHint` (not at the file end) to avoid a conflict with #1278's additions.

### Task 3: The failing Playwright test

**Files:** create `tests/test_multiplayer_leave_confirm.py`

Reuse the finish sequence of `tests/test_multiplayer_race_result.py::test_scripted_race_same_result_then_rematch`: move it into a helper `finish_race(host, guest)` inside the new file (import `host_drive_all` from `test_multiplayer_race_result`, `guest_pass`/`start_race` from `test_multiplayer_race_cp`, `pair_fixture` from `test_multiplayer_cruise`, `T` from `test_multiplayer_lobby`). Do not edit the old test.

```python
def session(page):
    return page.evaluate("() => window.__mm.net().session")

def active(page):
    return page.evaluate("() => document.activeElement && document.activeElement.id")

def test_guest_result_focus_and_keys_do_not_leave(pair):
    host, guest, errors = pair
    finish_race(host, guest)
    assert active(guest) != "mpleave"
    for key in ("Enter", "Space"):
        guest.keyboard.press(key)
    guest.wait_for_timeout(1000)
    assert session(guest)
    assert errors == []

def test_leave_button_asks_then_cancel_keeps_then_ok_leaves(pair):
    host, guest, errors = pair
    finish_race(host, guest)
    guest.click("#mpleave")
    assert guest.is_visible("#abandon")
    assert "verlassen" in guest.inner_text("#abandontitle").lower() or "leave" in guest.inner_text("#abandontitle").lower()
    guest.keyboard.press("Escape")
    assert not guest.is_visible("#abandon") and session(guest)
    guest.click("#mpleave")
    guest.click("#abandonok")
    guest.wait_for_function("() => !window.__mm.net().session", timeout=T)
    assert session(host)  # the host stays in
    assert errors == []

def test_host_leave_button_asks_too(pair):
    host, guest, errors = pair
    finish_race(host, guest)
    host.click("#mpleave")
    assert host.is_visible("#abandon") and session(host)
    host.click("#abandoncancel")
    assert session(host)
```

- [ ] Run it: all fail (focus is `mpleave`, no question). Commit the test with Task 4 or as `test(multiplayer): leave question (#1284)`.

### Task 4: Dialog variant, focus, key routing in index.html

**Files:** `index.html` (functions near `openAbandon` ~8435, `showNetResult` ~7826, `netKey` ~7381, handlers ~8196 and ~8442)

- [ ] **State:** add `const ABANDON = { kind: 'run', from: null };` next to `PAUSE` (~8422). `kind` is `'run'` or `'mp'`; `from` is `'pause'` or `'lobby'`.
- [ ] **Texts:** helper `setAbandonTexts(kind)`: for `'mp'` set `#abandontitle`, `#abandoncancel`, `#abandonok` and the `<small>` hint to `tr('mpLeaveTitle'|'mpLeaveStay'|'mpLeaveOk'|'mpLeaveHint')`; for `'run'` set them to `tr('abandonTitle'|'abandonCancel'|'abandonOk'|'abandonHint')`. (The elements carry `data-i18n`; set the texts at open time, and call `setAbandonTexts('run')` again on close so a later language switch re-renders the right text. Give the hint `<small>` an id if it has none.)
- [ ] **Open:** `askLeave(from)`: `ABANDON.kind = 'mp'; ABANDON.from = from; setAbandonTexts('mp'); if (from === 'pause') { PAUSE.confirm = true; $('pause').hidden = true; } $('abandon').hidden = false; $('abandoncancel').focus();`. Keep `openAbandon()` for the run question, setting `ABANDON.kind = 'run'` and `from = 'pause'`.
- [ ] **Cancel:** extend `closeAbandon`: if `ABANDON.from === 'lobby'` then hide `#abandon`, `setAbandonTexts('run')`, focus `#mpleave` for the host or nothing for the guest (`document.activeElement?.blur()`), and return; else the old behaviour plus `setAbandonTexts('run')`.
- [ ] **Confirm:** `$('abandonok').onclick`: if `ABANDON.kind === 'mp' && ABANDON.from === 'lobby'` then hide `#abandon`, `setAbandonTexts('run')`, `netLeave()`; else `toMainMenu()` (which already calls `netLeave()` in a session; also hide `#abandon` in that path as `closePause` already does).
- [ ] **Routing:** `chooseMainMenu` becomes: `const rule = leaveRule(!!NET.session, R.state); if (rule === 'leave') askLeave('pause'); else if (rule === 'abandon') openAbandon(); else toMainMenu();`. Import `leaveRule` in the `pause.js` import line (~1142). `$('mpleave').onclick = () => askLeave('lobby');` (replace `netLeave`, ~8196). Leave `netHostGone`, `netBack` and `quitTutorial` untouched.
- [ ] **Esc from the lobby:** in `netKey`, first line: `if (!$('abandon').hidden && ABANDON.from === 'lobby') { if (e.code === 'Escape') { e.preventDefault(); closeAbandon(); } return; }`. `ABANDON` is declared later in the file than `netKey` but only read when called, so no TDZ issue as long as the declaration is top-level `const` evaluated before any key press; if unsure, move the `const` above `netKey`.
- [ ] **Focus:** in `showNetResult` replace the last line with `if (host) $('mprematch').focus(); else document.activeElement?.blur();`.
- [ ] Run `node --test tests/*.test.mjs`, then the Task 3 file: green. Also run `tests/test_multiplayer_race_result.py` (one file, foreground) to check the result screen still works for the host. Do not run the full suite.
- [ ] Commit `fix(multiplayer): ask before leaving a session, no focus on Leave after a race (#1284)`.

### Task 5: Changelog

**Files:** `CHANGELOG.md`

- [ ] Under `[Unreleased]`, newest first, one entry with a Zurich timestamp (`TZ=Europe/Zurich date '+%F %H:%M'`): leaving a **multiplayer** session now asks "Multiplayer wirklich verlassen?", and after a race the **Leave** button no longer has the focus, so <kbd>Enter</kbd> or <kbd>Space</kbd> cannot drop you out.
- [ ] Commit `docs(changelog): leave question (#1284)`.

Note for the implementer: #1262 (no pause menu with Esc after one's own finish) is related and out of scope here.
