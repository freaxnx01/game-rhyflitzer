# Tutorial key caps Implementation Plan (#2301)

**Goal:** Every key named inside a tutorial hint string is drawn as a key cap.
**Architecture:** `{KEY}` markup in strings, rendered by `capsInline` in keycaps.js, used by `tutorialHintHtml`. Spec: `docs/superpowers/specs/2026-12-19-tutorial-key-caps-design.md`.
**Constraints:** buildless; no new dependency; update `CHANGELOG.md` `[Unreleased]` with a timestamped player-facing entry (`TZ=Europe/Zurich date '+%F %H:%M'`), bold keywords. Run only `node --test tests/keycaps.test.mjs tests/tutorial.test.mjs tests/hints.test.mjs` plus `tests/test_tutorial.py` if it names the changed strings; no full suite.

### Task 1: capsInline and stripCaps (TDD)

**Files:** `keycaps.js`, `tests/keycaps.test.mjs`

- [ ] Add failing tests first in `tests/keycaps.test.mjs` (import `capsInline`, `stripCaps`):
  - `capsInline('press {E} now')` equals `'press ' + capsRow('E') + ' now'`.
  - `capsInline('a <b> {E}')` escapes `<b>`: output contains `&lt;b&gt;` and one `<kbd>E</kbd>`.
  - `capsInline('no keys')` equals `esc('no keys')`; `capsInline('{ open')` keeps the brace literally.
  - `capsInline('{<x>}')` yields a cap whose label is escaped (`&lt;x&gt;`).
  - `stripCaps('press {E} now')` equals `'press E now'`.
- [ ] Implement in `keycaps.js` (pure, no DOM):

```js
const CAP_TOKEN = /\{([^{}]+)\}/g;
export function capsInline(text) {
  let html = '', last = 0;
  for (const m of text.matchAll(CAP_TOKEN)) {
    html += esc(text.slice(last, m.index)) + capsRow(m[1]);
    last = m.index + m[0].length;
  }
  return html + esc(text.slice(last));
}
export const stripCaps = (text) => text.replace(CAP_TOKEN, '$1');
```

- [ ] Run `node --test tests/keycaps.test.mjs`; all pass. Commit `feat(tutorial): render {KEY} markup as key caps`.

### Task 2: Use it in the tutorial hint

**Files:** `game.js`, `strings.js`

- [ ] In `game.js` add `capsInline` to the existing `keycaps.js` import. In `tutorialHintHtml` (~7007) replace `esc(parts[0])`, `esc(parts.slice(1).join(''))` and the fallback `esc(parts.join(''))` with `capsInline(...)` of the same argument. Keep `howHtml` unchanged. Do not touch `renderTourHint`.
- [ ] In `strings.js` change `press E at the door`, `press E at the stair` (en, lines ~236 and ~240) and `drück E an der Tür`, `drück E an der Treppe` (de, ~1393 and ~1397) to use `{E}`. Touch variants stay.
- [ ] Check that no other consumer shows these 4 strings through `textContent`: `grep -n "tutStepClimb\|tutStepDown" *.js`. Fix any hit with `stripCaps`.
- [ ] Run `node --test tests/keycaps.test.mjs tests/tutorial.test.mjs tests/hints.test.mjs`; fix any test that asserts the old plain "E" text (test expectation updates for the markup only).

### Task 3: Changelog and hand-off

**Files:** `CHANGELOG.md`

- [ ] Add under `[Unreleased]`, newest first, one timestamped entry: the **E key** in the tutorial's stair and door hints is now drawn as a **key cap**, like the arrow keys.
- [ ] Open the PR with title `feat(tutorial): draw every key named in a hint as a key cap`, body `Closes #2301`. No Playwright run; CI covers the page tests.
