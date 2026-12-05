# index.html Split Phase 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The inline `<script type="module">` of `index.html` moves byte for byte into `game.js`; `index.html` loads it with one tag at the same place.

**Architecture:** A throwaway Python script cuts the block out by its tags (not by line numbers) and writes `game.js` at the repo root. Five tests that read the game's text read `index.html` + `game.js` instead. No other code changes.

**Tech Stack:** vanilla JS (no build), node:test, Python 3, pytest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-05-index-split-phase1-design.md`

## Global Constraints

- Verbatim: no rename, reformat, header comment, new import or reordering in `game.js`.
- The new tag `<script type="module" src="./game.js"></script>` replaces the block at its old place, right after the importmap.
- Never change an assertion. Only the file a test reads its text from changes.
- Scripts go in your own `mktemp -d`, never in the repo. Commit and push after each task.
- No CHANGELOG entry (nothing changes for the player).
- #1375 (three r187) is already on main: fine, the cut takes whatever the block holds.

## Review Focus

- Round-trip check (Task 1 Step 3) passes against the merge base.
- The three negative checks (`serviceWorker`, contact addresses, `steinChurch`) now also scan `game.js`.
- `test_credits.py` is untouched on purpose: its `data-i18n` needles are markup that stays in `index.html`.

## Rebase rule

If main changes `index.html` while this PR is open, do not resolve the conflict by hand. Run `git checkout origin/main -- index.html && git rm -qf game.js`, re-run Task 1 Steps 2-4, and commit again.

---

### Task 1: Move the block

**Files:**
- Modify: `index.html`
- Create: `game.js`

- [ ] **Step 1: Preconditions.** `git ls-files game.js` prints nothing. `grep -c '<script type="module"' index.html` prints `1`.

- [ ] **Step 2: Cut.** Write `$TMP/cut.py` and run `python3 $TMP/cut.py` from the repo root:

```python
import pathlib
OPEN, CLOSE = '<script type="module">\n', '</script>'
TAG = '<script type="module" src="./game.js"></script>'
page, game = pathlib.Path('index.html'), pathlib.Path('game.js')
s = page.read_bytes().decode('utf-8')          # bytes: keep line endings as they are
assert s.count('<script type="module"') == 1 and s.count(OPEN) == 1
assert not game.exists()
a = s.index(OPEN); b = s.index(CLOSE, a)
assert s[a - 1] == '\n' and s[b - 1] == '\n'    # tags on their own lines
body = s[a + len(OPEN):b]
assert '</script' not in body and '<!--' not in body
game.write_bytes(body.encode('utf-8'))
page.write_bytes((s[:a] + TAG + s[b + len(CLOSE):]).encode('utf-8'))
print('K =', s[:a].count('\n') + 1, '| game.js lines:', body.count('\n'))
```

Note `K` (the old open tag's line, 1097 today) for Task 3.

- [ ] **Step 3: Verbatim check.** Write `$TMP/verbatim.py`:

```python
import pathlib, subprocess
base = subprocess.run(['git', 'merge-base', 'origin/main', 'HEAD'], capture_output=True, text=True, check=True).stdout.strip()
old = subprocess.run(['git', 'show', f'{base}:index.html'], capture_output=True, check=True).stdout
new, js = pathlib.Path('index.html').read_bytes(), pathlib.Path('game.js').read_bytes()
TAG = b'<script type="module" src="./game.js"></script>'
assert new.count(TAG) == 1 and b'<script type="module">' not in new
assert new.replace(TAG, b'<script type="module">\n' + js + b'</script>') == old, 'not verbatim'
print(f'verbatim OK against {base[:8]}: game.js {len(js)} bytes, index.html {len(old)} -> {len(new)} bytes')
```

Run `git fetch origin main && python3 $TMP/verbatim.py`. Expected: `verbatim OK ...`. Keep the output line for the PR.

- [ ] **Step 4: Static checks.**
  - `node --check game.js` exits 0 (`package.json` has `"type": "module"`; this catches a duplicate top-level name).
  - `grep -n 'script type="importmap"\|script type="module"' index.html` shows the importmap line, then the new tag on the next line.
  - `grep -c '^import ' game.js` equals the count in the old block: `git show $(git merge-base origin/main HEAD):index.html | grep -c '^import '`.
  - `git diff --stat` shows only `index.html` and `game.js`.

- [ ] **Step 5: Commit and push** `refactor(game): move the inline module of index.html to game.js verbatim (#631)`. Body: the verbatim line from Step 3. Expect `toast`, `xss` and the negative tests to be stale until Task 2.

### Task 2: Re-point the tests that read the game's text

**Files:**
- Create: `tests/source.mjs`, `tests/page.test.mjs`
- Modify: `tests/toast.test.mjs:9`, `tests/pwa.test.mjs:7`, `tests/about.test.mjs:77`, `tests/test_xss.py:228`, `tests/test_ch_landmarks.py:126`

**Interfaces:**
- Produces: `export const PAGE_SOURCE` in `tests/source.mjs` = `index.html` text + `'\n'` + `game.js` text.

- [ ] **Step 1: Helper** `tests/source.mjs`:

```js
// #631: the game's own text: the page plus the module it loads (inline in index.html until the split).
// Tests that grep the game read this, so a negative check still covers every line of game code.
import { readFileSync } from 'node:fs';
const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
export const PAGE_SOURCE = `${read('index.html')}\n${read('game.js')}`;
```

- [ ] **Step 2: Guard test** `tests/page.test.mjs`:

```js
// #631: index.html stays markup + importmap + one module tag, so a second page (#1376) can load the same game.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
test('page_moduleScripts_onlyGameJsAndNoInlineModule', () => {
  assert.deepEqual(html.match(/<script type="module"[^>]*>/g), ['<script type="module" src="./game.js">']);
  assert.match(html, /<script type="importmap">[^\n]*<\/script>\n<script type="module" src="\.\/game\.js"><\/script>/);
});
```

- [ ] **Step 3: Node tests.** Replace only the read, keep the variable name:
  - `toast.test.mjs:9`: `const HTML = PAGE_SOURCE;` with `import { PAGE_SOURCE } from './source.mjs';`.
  - `pwa.test.mjs:7`: `const html = PAGE_SOURCE;` plus the import.
  - `about.test.mjs:77`: `const html = PAGE_SOURCE;` plus the import at the top.
  - Drop a `readFileSync` import only if nothing else in that file uses it (`pwa` still does).

- [ ] **Step 4: Python tests.** Replace the single read with both files:
  - `test_xss.py:228`: `root = Path(__file__).parents[1]` then `source = "".join((root / f).read_text(encoding="utf-8") for f in ("index.html", "game.js"))`; assert `"from './escape.js'" in source`.
  - `test_ch_landmarks.py:126`: same `source`; assert `"steinChurch" not in source`.
  - Update the `test_xss.py:227` docstring to "the game must actually import escape.js".

- [ ] **Step 5: Run** `node --test tests/*.test.mjs` (all), then `python -m pytest tests/test_xss.py tests/test_ch_landmarks.py tests/test_select_tests.py -q` (foreground, timeout 900 s). Expected: PASS.
  - Mutation check (no `git stash`): copy `game.js` to `$TMP`, append `navigator.serviceWorker;` to `game.js`, run `node --test tests/pwa.test.mjs` (expect FAIL), copy the original back, `git diff --stat game.js` empty.

- [ ] **Step 6: Commit and push** `test(game): read the game's text from index.html and game.js (#631)`.

### Task 3: Docs

**Files:**
- Modify: `AGENT-NOTES.md`, `README.md:69`

- [ ] **Step 1:** Append to `AGENT-NOTES.md`:

```markdown
## Game code lives in game.js (#631)

`index.html` is markup, the importmap and one `<script type="module" src="./game.js">`. The game code that used to
be the inline module is in `game.js`, byte for byte (phase 1 of #631). Edit game code there, not in `index.html`.

- An `index.html:N` reference in a comment, spec or plan written before the split, with `N` > K, means
  `game.js:(N - K)`, K = <K from Task 1>. Old references are not rewritten.
- `git blame -C game.js` follows the lines back into `index.html`.
- Tests that grep the game's text read `tests/source.mjs` (`PAGE_SOURCE`) or both files, never `index.html` alone.
```

- [ ] **Step 2:** `README.md:69`: change "(single file, buildless)" to "(buildless; markup in `index.html`, game code in `game.js` and the root ES modules)". Rest of the line unchanged.

- [ ] **Step 3: Commit and push** `docs: game code lives in game.js (#631)`.

### Task 4: Browser verification and PR

- [ ] **Step 1: Boot.** Serve `python3 -m http.server 8000` (background server, foreground checks). With Playwright, collect `pageerror` and `console` errors, load `/index.html`, wait for `#mmhstatus.real` (timeout 180 s). Expected: no page error; the request log contains `game.js` and `trees.js`.

- [ ] **Step 2: Selected tests** (foreground, timeout 1800 s): `python -m pytest "tests/test_smoke.py::test_bundled_terrain_loads_without_upload" "tests/test_smoke.py::test_camera_cycles_with_c" "tests/test_smoke.py::test_nitro_and_jump_menu" tests/test_build_time.py -v`. Expected: PASS. If all time out at 240 s, capture `pageerror` (see AGENT-NOTES gotchas: TDZ, name collision) before anything else.

- [ ] **Step 3: Re-run** `python3 $TMP/verbatim.py` on the final branch. Expected: `verbatim OK`.

- [ ] **Step 4: PR** `refactor(game): move the inline module of index.html to game.js (#631)`. Body: Summary (phase 1 only, verbatim); the verbatim line and the script from Task 1 Step 3; `git blame -C game.js`; K; the five re-pointed tests and why (three negative checks); no CHANGELOG entry; the proposed follow-up list from the spec; `Closes #631` (later phases are new issues).
