# Standings panel: the distance on a second line - Implementation Plan (#1337)

**Goal:** In the multiplayer race standings panel every row gets a second, smaller line under the name that holds the
distance in metres with a regional thousands separator.

**Spec:** `docs/superpowers/specs/2026-12-03-standings-distance-below-design.md` (A1/A2 are confirmed by the issue
owner; do not re-decide them).

**Architecture:** a pure `formatMetres` in `netrace.js` (node-tested); it replaces `oppDist` in `index.html`; a
CSS-only grid change moves `.nb-right` under the name; the phone rule that hid it goes away.

**Global constraints**

- `index.html` is one big ES module: a new top-level name that clashes with an existing one kills the whole page and
  every browser test then times out at 240 s. Before adding any new top-level name, run
  `grep -n "\bNAME\b" index.html netrace.js strings.js loading.js` and pick another if it matches. The only new name
  in this plan is `formatMetres` (in `netrace.js`, imported into `index.html`); `oppDist` is removed, not renamed.
- Run only the affected tests: node for the pure logic, and `tests/test_multiplayer_race_cp.py` once, in the
  foreground. Never the full Playwright suite.
- Add a `CHANGELOG.md` entry under `[Unreleased]`, newest first, written for the player, timestamped with
  `TZ=Europe/Zurich date '+%F %H:%M'`, 1-3 bold keywords.
- Commit with a Conventional Commit message referencing `#1337`.

---

### Task 1: `formatMetres` in `netrace.js` (TDD)

**Files:** `netrace.js`, `tests/netrace.test.mjs`.

- [ ] Write the failing tests first, appended to `tests/netrace.test.mjs` (add `formatMetres` to the import on
  line 4). Derive the expected strings from `Intl` itself so an ICU difference in the separator character cannot
  break them:

```js
// #1337: metres with the thousands separator of the OS region; German without a region counts the Swiss way
test('formatMetres_regionDecidesTheSeparator_notTheUiLanguage', () => {
  const ch = new Intl.NumberFormat('de-CH').format(1250), gb = new Intl.NumberFormat('en-GB').format(1250);
  assert.equal(formatMetres(1250, 'de', 'de'), `${ch} m`);          // de without a region -> de-CH
  assert.equal(formatMetres(1250, 'de', 'de-CH'), `${ch} m`);
  assert.equal(formatMetres(1250, 'en', 'en-GB'), `${gb} m`);
  assert.equal(formatMetres(1250, 'de', 'en-GB'), `${gb} m`);       // the OS region wins over the UI language
  assert.notEqual(ch, gb);
});
test('formatMetres_smallAndLargeValues', () => {
  assert.equal(formatMetres(0, 'en', 'en-GB'), '0 m');
  assert.equal(formatMetres(310, 'en', 'en-GB'), '310 m');
  assert.equal(formatMetres(12345, 'en', 'en-GB'), '12,345 m');
  assert.equal(formatMetres(310.6, 'en', 'en-GB'), '311 m');        // whole metres, as progress() rounds
});
```

- [ ] Run `node --test tests/netrace.test.mjs`; the new tests fail (no export).
- [ ] Implement in `netrace.js`: add `import { numberLocale } from './loading.js';` beside the other imports
  (`netrace.js:5-7`) and, next to `standingsRows`:

```js
// #1337: the metres to a rival's next checkpoint, grouped by the OS region (de without a region: de-CH, "1’250 m")
export function formatMetres(metres, lang, navLang) {
  return `${new Intl.NumberFormat(numberLocale(lang, navLang), { maximumFractionDigits: 0 }).format(metres)} m`;
}
```

- [ ] Run `node --test tests/netrace.test.mjs tests/loading.test.mjs`; all green.
- [ ] Commit: `feat(multiplayer): format the standings distance with the regional thousands separator (#1337)`.

### Task 2: second line in the panel (`index.html`)

**Files:** `index.html`, `CHANGELOG.md`.

- [ ] In the import at `index.html:1107` add `formatMetres` to the `./netrace.js` import list. Grep first:
  `grep -n "\bformatMetres\b" index.html` must show nothing before your edit.
- [ ] Delete `const oppDist = ...` (`index.html:7913`) and in `nbRight` (`:7915-7920`) return
  `r.you ? gapText(r.gap) : r.dist === null ? '—' : formatMetres(r.dist, window.GG_LANG, navigator.language)`.
  Then `grep -n "oppDist" index.html` must show nothing (no orphan).
- [ ] CSS, desktop, `index.html:46-48`: three columns, `.nb-right` under the name:

```css
.nb-row{display:grid;grid-template-columns:auto 1fr auto;gap:0 8px;align-items:baseline;padding:1px 6px;border-left:4px solid transparent}
.nb-right{grid-column:2 / -1;grid-row:2;font-size:12px;font-weight:600;color:var(--steel)}
.nb-row.you .nb-right{color:var(--cream)}
```

  Keep `.nb-pos`, `.nb-name`, `.nb-cp` and the `tabular-nums` rule as they are.
- [ ] CSS, phone, `index.html:163`: remove `.nb-right{display:none}`, add `.nb-right{font-size:11px}`; keep
  `#netboard{min-width:0;font-size:13px}#netpos{font-size:24px}`. Update the comment above it (it says "no distance
  column") to say the distance sits on a second line.
- [ ] Test hook, `index.html:8455`: in the `rows:` map add `right: d.querySelector('.nb-right')?.textContent ?? null`
  next to `text`.
- [ ] Confirm the desktop overlap premise: `grep -n "#navi{" index.html`, and check `#navi` is not open while
  `NET.race` runs. If it can be, stop and report instead of moving it.
- [ ] Add the changelog entry under `[Unreleased]` in the player's words, in the language of the existing entries,
  e.g. "The race table now shows the **distance** to each rival's next checkpoint on a second line, with a
  **thousands separator** (1’250 m)".
- [ ] Commit: `feat(multiplayer): standings panel shows the distance on a second line (#1337)`.

### Task 3: Playwright assertion (`tests/test_multiplayer_race_cp.py`)

**Files:** `tests/test_multiplayer_race_cp.py`.

- [ ] The existing text assertions (`pos` "1st/2"/"1./2" at `:43`, `opp.includes('/' + cps)` at `:46-48`,
  `rows[0].text.startswith("1.")` at `:64`) hold unchanged because the spans keep their DOM order. Do not edit them.
- [ ] In `test_standings_panel_lists_every_player_with_the_own_row_first_after_a_pass` (`:52`), after the existing
  `rows` assertions add the second-line check using the new `right` field. The own row shows a gap or "—", an
  opponent a metre figure or "—" (its pose may still be unknown):

```python
    import re
    assert all(r["right"] for r in rows), rows                      # every row has its second line (#1337)
    assert re.fullmatch(r"[\d.,’'   ]+ m|—", rows[1]["right"]), rows[1]
```

- [ ] Run once, foreground, generous timeout:
  `pytest tests/test_multiplayer_race_cp.py -k "standings_panel or guest_pass_counts"`; expect pass.
- [ ] Phone check, measured once, not committed as a test: emulate `pointer:coarse` at 844x390 on the pair fixture (four
  players if it allows, else two) and read `getComputedStyle(.nb-right).display` (must not be `none`) and
  `#tr` `getBoundingClientRect().bottom`. Put the numbers in the PR. If `#tr` bottom + 8 + 136 + the radio panel
  height exceeds 390 px with four players, say so in the PR instead of changing layout: that is a follow-up, not a
  reason to hide the line.
- [ ] Commit: `test(multiplayer): standings rows carry a second line (#1337)`.

### Task 4: Final check

- [ ] `node --test tests/netrace.test.mjs tests/strings.test.mjs tests/loading.test.mjs`
- [ ] `git diff --stat` shows only `netrace.js`, `index.html`, `CHANGELOG.md` and the two test files.
- [ ] Open the PR (`feat(multiplayer): standings panel shows the distance on a second line (#1337)`), body `Closes #1337`.
