# Course mode in the multiplayer lobby (#1285): implementation plan

Spec: `docs/superpowers/specs/2026-12-02-mp-lobby-course-mode-design.md`. Lands after #1284 (rebase onto it first).

**Global constraints.** index.html is one big module: before adding any top-level name, `grep -n "<name>" index.html` (re-grep at implementation time, others are editing). New ids/strings: `mpcourserow`, `mpcoursebtns`, `mpcoursetext`, `mpCourseLabel`, `mpCourseTurn`, `mpCourseRandom`, `mpCourseIs` (none exist on 2026-12-02). Every string needs de and en in `strings.js`. No `CODE_VERSION` bump. Tests: node unit tests plus ONE Playwright file, run in the foreground, never the full browser suite. A background tab runs no frames: `page.bring_to_front()` before reading DOM text that render writes. No dry runs.

### Task 1: wire format (netrace.js, netcodec.js) with node tests

**Files:** `netrace.js`, `netcodec.js`, `tests/netrace.test.mjs`, `tests/netcodec.test.mjs`.

- [ ] Write failing tests first.

`tests/netrace.test.mjs`, after `lobbyMessage_perPeer_carriesYou`:

```js
test('lobbyMessage_courseArg_carriedAndDefaultsToTurn', () => {
  const lobby = createLobby('hochrhein', 'Host');
  assert.equal(lobbyMessage(lobby, 0).course, 'turn');
  assert.equal(lobbyMessage(lobby, 0, 'random').course, 'random');
});
```

`tests/netcodec.test.mjs`, next to the lobby tests near line 45 (reuse its `P`, `L`, `pl` helpers):

```js
test('parseLobby_course_validAbsentAndInvalid', () => {
  assert.equal(P(L({ course: 'random' })).course, 'random');
  assert.equal(P(L({ course: 'turn' })).course, 'turn');
  assert.equal('course' in P(L({})), false);   // an older host: the field stays missing
  assert.equal(P(L({ course: 'zigzag' })), null);
  assert.equal(P(L({ course: 3 })), null);
});
```

- [ ] Run `node --test tests/netrace.test.mjs tests/netcodec.test.mjs`; the new tests fail.
- [ ] `netrace.js`: `export function lobbyMessage(lobby, you, course = 'turn')` returns the object with `course` added after `cls`.
- [ ] `netcodec.js`: `import { COURSE_MODES } from './courses.js';` (courses.js is pure and imports nothing from the net code; check its first lines). In `parseLobby`, after the `cls` check: `if (m.course !== undefined && !COURSE_MODES.includes(m.course)) return null;` and return `{ type: 'lobby', you: m.you, region: m.region, cls: m.cls, ...(m.course !== undefined && { course: m.course }), players }`.
- [ ] Run both files again (pass), then `node --test tests/*.test.mjs` once (unit tests only). Commit: `feat(multiplayer): the lobby message carries the course mode (#1285)`.

### Task 2: strings (strings.js)

**Files:** `strings.js`.

- [ ] en block, next to `mpClassSetByHost` (`strings.js:907`):

```js
  mpCourseLabel: 'Course',
  mpCourseTurn: 'Courses in turn',
  mpCourseRandom: 'Random checkpoints',
  mpCourseIs: (m) => `Course: ${m === 'random' ? 'random checkpoints' : 'courses in turn'}`,
```

- [ ] de block, next to `mpClassSetByHost` (`strings.js:1827`):

```js
  mpCourseLabel: 'Strecke',
  mpCourseTurn: 'Strecken der Reihe nach',
  mpCourseRandom: 'Zufällige Checkpoints',
  mpCourseIs: (m) => `Strecke: ${m === 'random' ? 'Zufällige Checkpoints' : 'Strecken der Reihe nach'}`,
```

- [ ] `node --test tests/*.test.mjs` (a de/en parity test may exist; grep for it). Commit: `feat(multiplayer): lobby course strings (#1285)`.

### Task 3: lobby UI and settings sync (index.html)

**Files:** `index.html`.

- [ ] Re-grep the new names (constraint above). Markup right after the `#mpclassrow` div (`index.html:1010`):

```html
    <div id="mpcourserow" class="mp-class">
      <span class="mp-label" data-i18n="mpCourseLabel">Course</span>
      <span id="mpcoursebtns"></span>
    </div>
    <p id="mpcoursetext" class="mp-hint"></p>
```

- [ ] CSS: extend the `#mpclassbtns` rules (`index.html:469-472`) with `#mpcoursebtns` selectors (comma lists), no new rules.
- [ ] `renderLobby` (`index.html:7669`), after the class lines:

```js
  const course = host ? courseMode() : courseModeFrom(lobby.course);   // the host reads its own setting, a guest the host's message
  $('mpcourserow').hidden = !host;
  if (host) $('mpcoursebtns').innerHTML = ['turn', 'random'].map((m) => `<button type="button" data-course="${m}" aria-pressed="${m === course}">${esc(tr(m === 'turn' ? 'mpCourseTurn' : 'mpCourseRandom'))}</button>`).join('');
  $('mpcoursetext').textContent = host ? '' : tr('mpCourseIs', course);
```

  `courseModeFrom` and `COURSE_STORE` are already imported (`index.html:1146`). `.mp-class[hidden]` already hides the row.
- [ ] `netHostBroadcast` (`index.html:7610`): `lobbyMessage(NET.lobby, id, courseMode())`.
- [ ] Click handler next to `$('mpclassbtns').onclick` (`index.html:8201`):

```js
$('mpcoursebtns').onclick = (e) => {
  const b = e.target.closest('button[data-course]'); if (!b || NET.role !== 'H' || !NET.lobby) return;
  try { localStorage.setItem(COURSE_STORE.mode, courseModeFrom(b.dataset.course)); } catch (e2) { /* no storage: the mode stays */ }
  renderSettings(); revertModeText(); renderLobby(); netHostBroadcast();   // #1285: the same setting as #setcourse
};
```

- [ ] `#setcourse` onchange (`index.html:7210`): append `if (NET.role === 'H' && NET.lobby) { renderLobby(); netHostBroadcast(); }`.
- [ ] `node --test tests/*.test.mjs`. Commit: `feat(multiplayer): pick the course mode in the lobby (#1285)`.

### Task 4: one Playwright test and changelog

**Files:** `tests/test_multiplayer_lobby_course.py` (new), `CHANGELOG.md`.

Copy the header, `ARGS`, `READY`, `refuse_relay`, `open_page`, `net`, `connect` and the `pair` fixture from `tests/test_multiplayer_lobby.py` (lines 1-92). One test:

```python
def test_host_toggle_and_guest_text_follow_one_setting(pair):
    host, guest, errors = pair
    connect(host, guest)
    host.bring_to_front()
    assert host.locator("#mpcoursebtns button[aria-pressed=true]").get_attribute("data-course") == "turn"
    host.locator("#mpcoursebtns button[data-course=random]").click()
    assert host.evaluate("() => window.__mm.settings().course") == "random"
    guest.bring_to_front()
    guest.wait_for_function("() => window.__mm.net().lobby?.course === 'random'")
    assert guest.locator("#mpcoursebtns button").count() == 0
    assert "andom checkpoints" in guest.locator("#mpcoursetext").inner_text()
    host.bring_to_front()   # the settings dialog is the same setting
    host.evaluate("() => { const s = document.getElementById('setcourse'); s.value = 'turn'; s.dispatchEvent(new Event('change')); }")
    host.wait_for_function("() => document.querySelector('#mpcoursebtns button[aria-pressed=true]').dataset.course === 'turn'")
    guest.bring_to_front()
    guest.wait_for_function("() => window.__mm.net().lobby?.course === 'turn'")
    assert not errors
```

- [ ] Run only this file in the foreground: `python3 -m pytest tests/test_multiplayer_lobby_course.py -x` (see how the sibling tests get the `server` fixture, `tests/conftest.py`). On failure fix only the new code.
- [ ] CHANGELOG `[Unreleased]`, newest first, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`: "The host picks **Strecken der Reihe nach** or **Zufällige Checkpoints** in the multiplayer lobby; guests see the mode." Commit: `test(multiplayer): lobby course toggle (#1285)`.
