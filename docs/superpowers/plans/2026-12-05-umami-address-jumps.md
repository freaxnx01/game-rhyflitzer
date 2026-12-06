# Address-free jump events Implementation Plan

> For agentic workers: use superpowers:subagent-driven-development or superpowers:executing-plans.

**Goal:** No `jump` event sends a street + house number as `target`; address-shaped names report `address`.

**Architecture:** Pure `entryKind(entry)` in `jumptargets.js`; `jumpTo` passes it to `placeOnRoad`, which already feeds `jumpData(name, kind)`.

**Tech Stack:** Vanilla JS, node `--test`, one Playwright test.

**Spec:** `docs/superpowers/specs/2026-12-05-umami-address-jumps-design.md`

**Global Constraints:**
- Use Test-Driven Development for every task: write a failing test first, watch it fail, implement minimally to pass, verify green.
- No cleanup of stored Umami data (manual maintainer step, spec A5).
- Buildless; run only the named Playwright test, never the full suite.
- CHANGELOG timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`.

**Review Focus:** `entryKind` false negatives (an address reaching Umami), other `placeOnRoad` callers untouched, README wording.

### Task 1: entryKind

**Files:** Modify `jumptargets.js`; Test `tests/jumptargets.test.mjs`, `tests/analytics.test.mjs`

**Interfaces:** `export const entryKind = (entry: { n: string, kind?: string }) => string | undefined`

- [ ] **Step 1: Failing tests.** Add `entryKind` to the import in `tests/jumptargets.test.mjs` and append:

```js
test('entryKind: address-shaped names and editor targets are addresses, others keep their kind', () => {
  assert.equal(entryKind({ n: 'Bodenackerstrasse 6' }), 'address');
  assert.equal(entryKind({ n: 'x', kind: 'address' }), 'address');
  assert.equal(entryKind({ n: 'Bahnhof Mumpf' }), undefined);
  assert.equal(entryKind({ n: 'Plattform Sisslerfeld' }), undefined);
  assert.equal(entryKind({ n: 'Hauptstrasse', kind: 'village' }), 'village');
});
```

In `tests/analytics.test.mjs` add `import { entryKind } from '../jumptargets.js';` and append:

```js
test('jumpData with entryKind: an address-shaped landmark reports only the constant', () => {
  assert.deepEqual(jumpData('Bodenackerstrasse 6', entryKind({ n: 'Bodenackerstrasse 6' })), { target: 'address' });
  assert.deepEqual(jumpData('Bahnhof Mumpf', entryKind({ n: 'Bahnhof Mumpf' })), { target: 'Bahnhof Mumpf' });
});
```

- [ ] **Step 2: Run, expect FAIL.** `node --test tests/jumptargets.test.mjs tests/analytics.test.mjs` -> import error: no export named `entryKind`.
- [ ] **Step 3: Implement** in `jumptargets.js` after `parseTarget`:

```js
// #1094: one rule for "is this destination an address": an editor target, or any name that parses as street + number
export const entryKind = (entry) => (entry.kind === 'address' || parseTarget(entry.n) ? 'address' : entry.kind);
```

- [ ] **Step 4: Run, expect PASS.** Same command; `# fail 0`.
- [ ] **Step 5: Commit.** `git add jumptargets.js tests/jumptargets.test.mjs tests/analytics.test.mjs && git commit -m "fix(analytics): classify address-shaped jump names as address (#1094)"`

### Task 2: Wire jumpTo

**Files:** Modify `index.html` (the `jumptargets.js` import line; `jumpTo`, ~line 5547); Test `tests/test_analytics.py`

**Interfaces:** `jumpTo(p)` calls `placeOnRoad(best.x, best.z, jumpHeading(p, best), p.n, entryKind(p))`.

- [ ] **Step 1: Failing test.** Append to `tests/test_analytics.py`, reusing `boot`, `named` and the J keys from `tests/test_jump.py:80`:

```python
def test_a_jump_to_an_address_named_landmark_sends_only_address(server):
    with sync_playwright() as p:
        b, page, errors = boot(p, server, real_world=True)
        page.click("#startbtn", timeout=180000)
        page.keyboard.press("KeyJ")
        page.keyboard.type("Bodenackerstrasse 6")
        page.keyboard.press("Enter")
        page.wait_for_function("() => window.__umami.some((c) => c.name === 'jump')", timeout=30000)
        jumps = named(page, "jump")
        b.close()
    assert jumps == [{"target": "address"}] and not errors
```

- [ ] **Step 2: Run, expect FAIL.** `python -m pytest tests/test_analytics.py -k address_named -x` -> `assert [{'target': 'Bodenackerstrasse 6'}] == [{'target': 'address'}]`.
- [ ] **Step 3: Implement.** Add `entryKind` to the existing `./jumptargets.js` import in `index.html`; in `jumpTo` replace the last argument `p.kind` by `entryKind(p)`.
- [ ] **Step 4: Run, expect PASS.** Same command, `1 passed`; then `node --test tests/*.test.mjs` shows `# fail 0`.
- [ ] **Step 5: Commit.** `git add index.html tests/test_analytics.py && git commit -m "fix(analytics): jumpTo reports address-shaped names as address (#1094)"`

### Task 3: README and CHANGELOG

**Files:** Modify `README.md` (Umami paragraph, ~line 111), `CHANGELOG.md`

- [ ] **Step 1:** In the README Umami paragraph change "jump targets" to "jump targets (a destination that is a street address with a house number is counted only as „address“)".
- [ ] **Step 2:** Run `TZ=Europe/Zurich date '+%F %H:%M'`. Under `## [Unreleased]` in a `### Fixed` section (create it above or below `### Added` if missing) add, newest first:
  ``- `<timestamp>` Sprünge zu einer **Adresse** zählt die **Statistik** nur noch als „Adresse“, nie mit Strasse und Hausnummer, auch wenn Du das Ziel mit <kbd>J</kbd> wählst.``
- [ ] **Step 3: Verify.** `grep -n "als „Adresse“" CHANGELOG.md README.md` lists both; `node --test tests/*.test.mjs` shows `# fail 0`.
- [ ] **Step 4: Commit.** `git add README.md CHANGELOG.md && git commit -m "docs(analytics): document address-free jump events (#1094)"`
