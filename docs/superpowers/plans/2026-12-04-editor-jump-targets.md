# Editor jump targets (#1313) Implementation Plan

**Goal:** A player lists address targets in the region editor; they travel in the share link and show up by name in the game's J search.

**Architecture:** A pure `jumptargets.js` (parse, encode, resolve) shared by editor and game. Targets ride in `?jt=` and `localStorage`; the build service is untouched. The game resolves them against `deliveryPool()` on the first J open.

**Tech Stack:** Vanilla JS ES modules, node `--test`, one Playwright file per surface (foreground only).

**Spec:** `docs/superpowers/specs/2026-12-04-editor-jump-targets-design.md`

## Global Constraints

- Use Test-Driven Development for every task: write a failing test first, watch it fail, implement minimally to pass, verify green.
- Buildless: no package.json deps, no framework. Render with textContent only.
- No change under `service/`; `POST /api/jobs` body stays `{lv95}` / `{lv95, altcha}`.
- No target text to Umami (#1094). Strings in en and de.
- Tests must not press Build (altcha fails off localhost).
- Playwright: foreground only, only the new file.

## Review Focus

- `jt` is untrusted input: every decode path goes through `decodeTargets`.
- The Umami jump event for kind `address` carries only `address`.
- Resolution is lazy and once.

### Task 1: jumptargets.js

**Files:** Create `jumptargets.js`, `tests/jumptargets.test.mjs`

**Interfaces:**
- `parseTarget(text) -> {street, no} | null`
- `encodeTargets(list) -> string`, `decodeTargets(str) -> list` (max `MAX_TARGETS = 10`)
- `resolveTargets(targets, addresses) -> {found, missing}`
- `targetsKey(id) -> 'mm.jt.' + id`

- [ ] **Step 1: failing test**

```js
import { test } from 'node:test'; import assert from 'node:assert/strict';
import { parseTarget, encodeTargets, decodeTargets, resolveTargets, targetsKey, MAX_TARGETS } from '../jumptargets.js';
test('parseTarget accepts street + plain number only', () => {
  assert.deepEqual(parseTarget('Bahnhofstrasse 12'), { street: 'Bahnhofstrasse', no: '12' });
  assert.equal(parseTarget('Hauptstr. 36A').no, '36A');
  for (const bad of ['Bahnhofstrasse 6a-6d', 'Weg 65/1', 'Bahnhofstrasse', 'X 1', `${'a'.repeat(61)} 1`, '<b>x</b> 1']) assert.equal(parseTarget(bad), null, bad);
});
test('encode/decode round-trips, drops junk and duplicates, caps at 10', () => {
  const l = [{ street: 'Bahnhofstrasse', no: '12' }, { street: 'Dorfweg', no: '3' }];
  assert.deepEqual(decodeTargets(encodeTargets(l)), l);
  assert.deepEqual(decodeTargets('Dorfweg 3|Dorfweg 3|<x> 1||Weg'), [{ street: 'Dorfweg', no: '3' }]);
  assert.equal(decodeTargets(Array.from({ length: 30 }, (_, i) => `Weg ${i + 1}`).join('|')).length, MAX_TARGETS);
});
test('resolveTargets matches street loosely, number exactly', () => {
  const addr = [{ street: 'Bahnhofstrasse', no: '12', x: 5, z: 6 }, { street: 'Bahnhofstrasse', no: '14', x: 9, z: 9 }];
  const r = resolveTargets([{ street: 'bahnhofstr.', no: '12' }, { street: 'Bahnhofstrasse', no: '99' }], addr);
  assert.deepEqual(r.found, [{ n: 'Bahnhofstrasse 12', g: null, x: 5, z: 6, kind: 'address' }]);
  assert.deepEqual(r.missing, [{ street: 'Bahnhofstrasse', no: '99' }]);
  assert.equal(targetsKey('0123456789ab'), 'mm.jt.0123456789ab');
});
```

- [ ] **Step 2:** `node --test tests/jumptargets.test.mjs` expect FAIL: `Cannot find module '../jumptargets.js'`.
- [ ] **Step 3:** Implement the four functions plus a private `normStreet` (lowercase, NFD without diacritics, `str.`/`strasse` equal, collapsed spaces); import `parseHouse` from `./delivery.js`.
- [ ] **Step 4:** Same command, expect `# pass 3`, `# fail 0`.
- [ ] **Step 5:** `git add jumptargets.js tests/jumptargets.test.mjs && git commit -m "feat(editor): jump target parsing and resolving (#1313)"`

### Task 2: Links and Umami name

**Files:** Modify `editor/api.js`, `analytics.js`; Test `tests/editor-api.test.mjs`, `tests/analytics.test.mjs`

**Interfaces:**
- `shareUrl(id, targets = [])`, `driveUrl(id, targets = [])`: append `jt=encodeTargets(targets)` only when non-empty.
- `jumpData(name, kind)`: kind `'address'` -> `{target: 'address'}`.

- [ ] **Step 1: failing tests** (append; find the existing analytics test file with `ls tests | grep analytics`)

```js
test('share and drive links carry the targets only when there are some', () => {
  const t = [{ street: 'Bahnhofstrasse', no: '12' }];
  assert.equal(new URL(shareUrl(ID, t)).searchParams.get('jt'), 'Bahnhofstrasse 12');
  assert.equal(new URLSearchParams(driveUrl(ID, t).split('?')[1]).get('world'), ID);
  assert.equal(shareUrl(ID, []), `https://rhyflitzer.ch/?world=${ID}`);
});
test('an address jump reports only the constant', () => {
  assert.deepEqual(jumpData('Bahnhofstrasse 12', 'address'), { target: 'address' });
  assert.deepEqual(jumpData('Kirche'), { target: 'Kirche' });
});
```

- [ ] **Step 2:** `node --test tests/editor-api.test.mjs tests/analytics.test.mjs` expect FAIL (`jt` is null; target is the street).
- [ ] **Step 3:** Implement both; import `encodeTargets` in `editor/api.js`.
- [ ] **Step 4:** Same command, expect all pass.
- [ ] **Step 5:** Commit `feat(editor): targets in share links, address jumps anonymous in Umami (#1313)`.

### Task 3: Editor card

**Files:** Modify `editor/index.html` (card in the edit panel before `#buildbtn`), `editor/editor.js`, `editor/strings.js`, `editor/editor.css`; Create `tests/test_editor_targets.py`

**Interfaces:**
- `S.targets` (list); `addTarget(text)`, `removeTarget(i)`, `renderTargets()` in editor.js; element ids `tinput`, `tadd`, `tlist`, `terr`.
- Strings: `targetsTitle`, `targetsHint` (links show the addresses), `targetAdd`, `targetRemove(label)`, `targetInvalid`, `targetsFull`, `targetsPlaceholder`, en and de.

- [ ] **Step 1: failing test** `tests/test_editor_targets.py` (`server` fixture as in `tests/test_editor.py`; never click Build):

```python
def test_targets_add_remove_limit(server):
    with sync_playwright() as p:
        b = p.chromium.launch(); page = b.new_page()
        page.goto(f"{server}/editor.html", wait_until="networkidle")
        page.fill("#tinput", "Bahnhofstrasse 12"); page.click("#tadd")
        assert page.locator("#tlist li").count() == 1
        assert "Bahnhofstrasse 12" in page.locator("#tlist li").first.inner_text()
        page.fill("#tinput", "nonsense"); page.click("#tadd")
        assert page.locator("#terr").is_visible() and page.locator("#tlist li").count() == 1
        page.locator("#tlist li button").first.click()
        assert page.locator("#tlist li").count() == 0
        for i in range(1, 12):
            page.fill("#tinput", f"Dorfweg {i}"); page.click("#tadd")
        assert page.locator("#tlist li").count() == 10
        b.close()
```

- [ ] **Step 2:** `python -m pytest tests/test_editor_targets.py -x -q` expect FAIL (selector `#tinput` not found, timeout).
- [ ] **Step 3:** Implement the card; `showResult` sets `drivebtn.href = driveUrl(id, S.targets)` and `sharein.value = shareUrl(id, S.targets)`. Do not touch `submit()`; no `track()` call gets targets. Add en/de strings; `tests/editor-strings.test.mjs` checks parity.
- [ ] **Step 4:** Run `node --test tests/editor-strings.test.mjs tests/editor-api.test.mjs` (pass) and the pytest file (expect `1 passed`).
- [ ] **Step 5:** Commit `feat(editor): jump targets card (#1313)`.

### Task 4: Game resolves targets into J

**Files:** Modify `index.html` (boot read near `WORLD_ID`; `jumpRows`, `jumpTo`/`placeOnRoad`), `strings.js` (`jumpTargetsMissing(n)`, en and de); Create `tests/test_jump_targets.py`

**Interfaces:**
- `loadTargets(search, storage, id) -> list` (add to `jumptargets.js`; reads `jt`, else storage; saves a link value; wrapped in try/catch)
- `ensureTargets()` (index.html): once, `resolveTargets(TARGETS, deliveryPool() || [])`, push `found` onto `JUMP_ENTRIES`, toast `jumpTargetsMissing(missing.length)` when > 0.
- `placeOnRoad(x, z, th, name, tracked = name)`; `jumpTo` passes `jumpData` kind through, so address entries track as `address`.

- [ ] **Step 1: failing tests.** Node, append to `tests/jumptargets.test.mjs`:

```js
test('loadTargets prefers the link, saves it, falls back to storage', () => {
  const store = new Map(), s = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  assert.deepEqual(loadTargets('?world=x&jt=Dorfweg%203', s, 'x'), [{ street: 'Dorfweg', no: '3' }]);
  assert.deepEqual(loadTargets('?world=x', s, 'x'), [{ street: 'Dorfweg', no: '3' }]);
  assert.deepEqual(loadTargets('?world=x', { getItem() { throw new Error('blocked'); } }, 'x'), []);
});
```

Playwright `tests/test_jump_targets.py`: reuse `boot`, `make_world`, `world_host` from `tests/test_analytics.py` / `tests/conftest.py`; the fixture world needs a building with `addr: "12"` and `st: "Testweg"` next to a named road.

```python
def test_jt_target_is_listed_in_J_and_missing_is_toasted(server, world_host):
    url, root = world_host; make_world(root, WID, name="Testdorf")
    with sync_playwright() as p:
        b, page, errors = boot(p, server, f"?worldhost={url}&world={WID}&jt=Testweg%2012%7CNirgendwo%209")
        page.keyboard.press("j")
        assert "Testweg 12" in page.locator("#jumplist").inner_text()
        assert "1" in page.locator("#toast").inner_text()   # one target missing
        b.close()
    assert not errors
```

- [ ] **Step 2:** `node --test tests/jumptargets.test.mjs` expect FAIL (`loadTargets` is not a function); the pytest file fails at the J assertion.
- [ ] **Step 3:** Implement. Hochrhein/Ehrendingen: `ensureTargets` returns at once unless `REGION.generated`.
- [ ] **Step 4:** `node --test tests/jumptargets.test.mjs tests/analytics.test.mjs` (pass); `python -m pytest tests/test_jump_targets.py -x -q` (`1 passed`); `python -m pytest tests/test_analytics.py -k generated -q` (still passes).
- [ ] **Step 5:** Add a `[Unreleased]` CHANGELOG line (`TZ=Europe/Zurich date '+%F %H:%M'`), commit `feat(jump): address targets from the editor in J (#1313)`.
