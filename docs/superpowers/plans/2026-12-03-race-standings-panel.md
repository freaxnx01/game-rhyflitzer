# Race standings panel (#1281) Implementation Plan

**Goal:** in a multiplayer race the top-right plate shows the own place large and one row per player (place, name,
checkpoints x/y, distance), own row highlighted. Spec: `docs/superpowers/specs/2026-12-03-race-standings-panel-design.md`.

**Architecture:** pure `standingsRows` in `netrace.js`; `index.html` renders it into `#tr` (`renderNetBoard`, replaces
`renderNetPos`/`renderNetOpp` at `~:903-924`); strings in `strings.js`; phone layout via `--trdrop`.

**Global Constraints:**

- TDD per task: failing test, red, implement, green. No test edited to go green (A6's format change is by request).
- `index.html` is one ES module: **grep each new top-level name first** (`grep -n "<name>" index.html`) - a clash
  kills the page silently. Names used here, all checked free on 2026-12-03: `standingsRows`, `renderNetBoard`,
  `nbRow`, `nbRight`, `netboard`, `nb-`, `mpPlace`, `mpFinish`, body class `netrace`.
- Stay out of the key handler and the minimap (`drawMap`): #1280 edits those in parallel.
- Browser: only `pytest tests/test_multiplayer_race_cp.py`, foreground, after push. Never the full suite.
- `const`/`let`, names via `textContent`, no new globals besides the `__mm` hook.

### Task 1: `standingsRows` (netrace.js)

**Files:** `netrace.js` (`:157-184`), `tests/netrace.test.mjs`

- [ ] **Step 1: failing tests** (append; `CPS3`, `posOf` as in `opponentRows_runningFinishedDnfNoPose` `:134`)

```js
test('standingsRows_orderPlaceYouAndProgress', () => {
  const rows = [{ id: 0, name: 'Me', times: [1], st: 'run', mask: 1 }, { id: 1, name: 'B', times: [1, 2], st: 'run', mask: 3 },
    { id: 2, name: 'C', times: [], st: 'dnf', mask: 0 }];
  const posOf = (id) => (id === 0 ? { x: 0, z: 0 } : { x: 0, z: 20 });
  const out = standingsRows(rows, 0, CPS3, { x: 0, z: 50 }, posOf);
  assert.deepEqual(out.map((r) => [r.pos, r.id, r.you]), [[1, 1, false], [2, 0, true], [3, 2, false]]);
  assert.deepEqual(out.map((r) => [r.done, r.total]), [[2, 3], [1, 3], [0, 3]]);
  assert.equal(out[1].gap, standings(rows)[1].gap);
  assert.equal(typeof out[0].dist, 'number'); assert.equal(out[2].dist, null);
});
test('standingsRows_single_isYouFirst', () => {
  const out = standingsRows([{ id: 3, name: 'Solo', times: [], st: 'run', mask: 0 }], 3, CPS3, { x: 0, z: 0 }, () => null);
  assert.deepEqual([out.length, out[0].pos, out[0].you, out[0].dist], [1, 1, true, null]);
});
```

Add `standingsRows` to the import line (`:4`).

- [ ] **Step 2:** `node --test tests/netrace.test.mjs` is red (not exported).
- [ ] **Step 3: implement.** Pull the body of `opponentRows`' map into `function progress(r, cps, finish, posOf)`
  returning `{ done, total, dist }`; `opponentRows` returns `{ id, name, st, ...progress(...) }` as before. Add:

```js
// #1281: every player in standings order with place, gap and checkpoint progress; `you` marks the own row
export function standingsRows(rows, you, cps, finish, posOf) {
  return standings(rows).map((r) => ({ id: r.id, name: r.name, pos: r.pos, st: r.st, gap: r.gap, you: r.id === you, ...progress(r, cps, finish, posOf) }));
}
```

- [ ] **Step 4:** `node --test tests/netrace.test.mjs` green, old `opponentRows_*` tests untouched and green.

### Task 2: strings

**Files:** `strings.js` (`:930-932`, `:1860-1862`)

- [ ] **Step 1:** in `tests/strings.test.mjs` add
  `test('mpPlace_ordinals', () => { assert.equal(STRINGS.en.mpPlace(2, 3), '2nd/3'); assert.equal(STRINGS.en.mpPlace(1, 4), '1st/4'); assert.equal(STRINGS.de.mpPlace(2, 3), '2./3'); });`
  - red.
- [ ] **Step 2:** replace `mpPos` and `mpOpp` (both languages) with
  `mpPlace: (p, n) => \`${p}${['th', 'st', 'nd', 'rd'][p] || 'th'}/${n}\`` (en) and `mpPlace: (p, n) => \`${p}./${n}\``
  (de); add `mpFinish: 'Finish'` / `'im Ziel'` to both languages. Keep `mpOppFin`, `mpDnf`. Grep `mpPos|mpOpp\b` in `index.html`: only `:908`, `:915-916` use them (Task 3
  removes those). `node --test tests/strings.test.mjs` green (key parity, arity).

### Task 3: markup, CSS, render (index.html)

**Files:** `index.html` (`:43-44`, `:567-568`, `:896-924`, `:7999-8000`, `:8371`, phone CSS `:339-349`, `:151-158`)

- [ ] **Step 1: markup.** `:568` becomes `<div id="netboard" hidden></div>`.
- [ ] **Step 2: CSS.** Replace `:43-44` with

```css
#netpos{margin-top:4px;font-size:32px;font-weight:800;font-style:italic;line-height:1;color:var(--sun)}   /* #1281: the own place */
#netboard{display:flex;flex-direction:column;gap:2px;margin-top:4px;min-width:200px;font-size:15px;font-weight:600;color:var(--steel-l)}#netboard[hidden]{display:none}
.nb-row{display:grid;grid-template-columns:auto 1fr auto auto;gap:0 8px;align-items:baseline;padding:1px 6px;border-left:4px solid transparent}
.nb-row.you{color:var(--cream);background:rgba(255,198,26,.18);border-left-color:var(--sun)}
.nb-pos{font-weight:800}.nb-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.nb-cp,.nb-right{font-variant-numeric:tabular-nums}
```

  In the `@media (max-width:600px)` block (`:151`): `#netboard{min-width:0;font-size:13px}.nb-right{display:none}#netpos{font-size:24px}`.
- [ ] **Step 3: render.** Replace `renderNetPos`, `oppText`, `renderNetOpp` (`:902-924`) with one function; keep
  `gapText`, `oppDist`. `netApplyBoard` (`:900`) calls `renderNetBoard()` instead of the pair. Import `standingsRows`
  at `:1100`; `opponentRows` may leave the import if unused.

```js
// #1281: the own place, then one row per player in standings order; names via textContent, they come from peers
function nbRight(r) {
  if (r.st === 'fin') return tr('mpFinish');
  if (r.st === 'dnf') return tr('mpDnf');
  return r.you ? gapText(r.gap) : r.dist === null ? '—' : oppDist(r.dist);
}
function nbRow(r) {
  const d = document.createElement('div'); d.className = r.you ? 'nb-row you' : 'nb-row';
  for (const [cls, text] of [['nb-pos', `${r.pos}.`], ['nb-name', r.name], ['nb-cp', `${r.done}/${r.total}`], ['nb-right', nbRight(r)]]) {
    const s = document.createElement('span'); s.className = cls; s.textContent = text; d.appendChild(s);
  }
  return d;
}
function renderNetBoard() {
  const rows = NET.race?.board, pos = $('netpos'), board = $('netboard');
  pos.hidden = board.hidden = !rows;
  document.body.classList.toggle('netrace', !!rows);
  if (!rows) { document.body.style.removeProperty('--trdrop'); return; }
  const posOf = (id) => { const p = NETCARS.get(id)?.track.poses; const q = p && p[p.length - 1]; return q ? { x: q.x, z: q.z } : null; };
  const list = standingsRows(rows, NET.you, CPS, FINISH, posOf), me = list.find((r) => r.you);
  pos.textContent = me ? tr('mpPlace', me.pos, rows.length) : '';
  board.replaceChildren(...list.map(nbRow));
  if (matchMedia('(pointer:coarse)').matches) document.body.style.setProperty('--trdrop', `${$('tr').offsetHeight + 8}px`);   // the minimap and the pause column follow the taller plate (A5)
}
```

- [ ] **Step 4: session end** (`:7999-8000`): `$('netboard').hidden = true;` instead of `netopp`, plus
  `document.body.classList.remove('netrace'); document.body.style.removeProperty('--trdrop');`.
- [ ] **Step 5: hook** (`:8371`): `opp: $('netboard').textContent`, add
  `rows: [...document.querySelectorAll('#netboard .nb-row')].map((d) => ({ you: d.classList.contains('you'), text: d.textContent }))`.
- [ ] **Step 6:** `node --test tests/netrace.test.mjs tests/strings.test.mjs` green; open the page locally, console empty.

### Task 4: browser test

**Files:** `tests/test_multiplayer_race_cp.py` (`:32-50`)

- [ ] **Step 1:** change `:43` to `assert guest.evaluate("() => window.__mm.netRace().pos") in ("1st/2", "1./2")`.
  Add, in the same file, reusing `start_race`/`guest_pass`:

```python
def test_standings_panel_lists_every_player_with_the_own_row_first_after_a_pass(pair):
    """#1281: two rows in standings order, the guest (one pass) first and marked as own on its own page."""
    host, guest, errors = pair
    start_race(host, guest)
    guest.wait_for_function("() => window.__mm.netRace().pos.length > 0", timeout=T)
    guest_pass(host, guest, 0)
    for page in (host, guest):
        page.wait_for_function("() => (window.__mm.netRace().rows || []).length === 2 && window.__mm.netRace().rows[0].text.includes('1/')", timeout=T)
    rows = guest.evaluate("() => window.__mm.netRace().rows")
    assert rows[0]["you"] and not rows[1]["you"] and rows[0]["text"].startswith("1.")
    assert host.evaluate("() => window.__mm.netRace().rows")[1]["you"]
    assert errors == []
```

- [ ] **Step 2:** commit, push the branch, then `pytest tests/test_multiplayer_race_cp.py` in the foreground
  (generous timeout). Green.

### Task 5: changelog

- [ ] `CHANGELOG.md` `[Unreleased]`, newest first, timestamp `TZ=Europe/Zurich date '+%F %H:%M'`:
  "In a multiplayer race the top-right plate shows a **standings table**: your place large, one row per player with
  checkpoints and distance, your row highlighted." (bold 1-3 keywords).
