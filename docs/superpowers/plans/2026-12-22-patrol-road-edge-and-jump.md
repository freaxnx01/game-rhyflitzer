# Patrol road-edge check and clickable findings (#2504) — Implementation Plan

**Goal:** the patrol reports floating/buried road edges (the ground grid's measurement, map-wide), and a click on a
finding takes the car there with the debug panel and the ground grid on.

**Architecture:** a pure `edgeFindings(edges)` in `patrolchecks.js` turns `groundgap.js`'s `edgeGaps` output into one
finding per 24 m cell. `game.js`'s `scanAround` runs `edgeGaps` in a 12 m square around the car every 8 m driven, with
the ground grid's own `GGRID_H`. The panel rows become buttons; a click calls `goToFinding`.

**Spec:** `docs/superpowers/specs/2026-12-22-patrol-road-edge-and-jump-design.md`

**Global constraints:** game.js has long single lines: comments on them are `/* */`, never `//`. New import names must
not collide with an existing top-level name (grep first). CHANGELOG entry timestamped with
`TZ=Europe/Zurich date '+%F %H:%M'`, de text plus an `  - en:` line. Playwright: run only the tests named here.

### Task 1: `edgeFindings` in patrolchecks.js
**Files:** `patrolchecks.js`, `tests/patrolchecks.test.mjs`

- [ ] **Write the failing test** (append to `tests/patrolchecks.test.mjs`, add `edgeFindings` to the import, and
  update `patrolLimits_coverEveryKindInPanelOrder` to the new order):

```js
test('patrolLimits_coverEveryKindInPanelOrder', () => {
  assert.deepEqual(PATROL_KINDS, ['house', 'water', 'deck', 'road', 'edge', 'fall', 'sunk', 'stuck']);
  assert.equal(PATROL_LIMITS.road, SCAN.tol);
  assert.ok(PATROL_KINDS.filter((k) => k !== 'stuck').every((k) => Number.isFinite(PATROL_LIMITS[k])));
});

test('edgeFindings_floatingAndBuriedEdges_oneWorstPerCell', () => {
  const edges = [
    { x: 1, z: 1, gap: 0.5 }, { x: 2, z: 1, gap: 0.9 },      // one cell: the worst (0.9) is kept
    { x: 30, z: 1, gap: -0.6 },                              // another cell: ground over the edge
    { x: 60, z: 1, gap: 0.2 }, { x: 61, z: 1, gap: -0.25 },  // within the limit: nothing
  ];
  const found = edgeFindings(edges);
  assert.equal(found.length, 2);
  const [a, b] = found;
  assert.deepEqual({ kind: a.kind, id: a.id, x: a.x, value: a.value }, { kind: 'edge', id: cellId(2, 1), x: 2, value: 0.9 });
  assert.deepEqual({ kind: b.kind, id: b.id, value: b.value }, { kind: 'edge', id: cellId(30, 1), value: -0.6 });
  assert.deepEqual(edgeFindings([]), []);
});
```

- [ ] Run `node --test tests/patrolchecks.test.mjs`: fails (no export, old kind list).
- [ ] **Implement** in `patrolchecks.js`: `import { GAP_WARN } from './groundgap.js';`, `PATROL_KINDS` becomes
  `['house', 'water', 'deck', 'road', 'edge', 'fall', 'sunk', 'stuck']`, `PATROL_LIMITS.edge = GAP_WARN` (comment:
  m a road edge stands over or under the ground beside it, the ground grid's red), and:

```js
/** #2504: the ground grid's road edges (groundgap.js edgeGaps) as findings: one per PATROL_CELL, its worst edge. */
export function edgeFindings(edges) {
  const worst = new Map();
  for (const e of edges) {
    if (Math.abs(e.gap) <= PATROL_LIMITS.edge) continue;
    const id = cellId(e.x, e.z), seen = worst.get(id);
    if (!seen || Math.abs(e.gap) > Math.abs(seen.value)) worst.set(id, finding('edge', id, e.x, e.z, e.gap));
  }
  return [...worst.values()];
}
```

- [ ] Run `node --test tests/patrolchecks.test.mjs tests/patrolreport.test.mjs tests/groundgap.test.mjs`: pass.
- [ ] Commit `feat(patrol): edge findings from the ground grid's road edges (#2504)` and push.

### Task 2: the patrol measures the edges as it drives
**Files:** `game.js`, `strings.js`

- [ ] `game.js:98` import: add `edgeFindings` (grep `edgeFindings` first: must be new).
- [ ] Near the other `PATROL_*` constants (~`game.js:5838`): `const PATROL_EDGE_R = 12;` (m: half the square around
  the car whose road edges are measured) and `const PATROL_EDGE_STEP = 8;` (m driven between two edge scans).
  `PATROL` gets `edgeAt: null`; `startPatrol` resets `PATROL.edgeAt = null`.
- [ ] `PATROL_LABEL_KEYS` gets `edge: 'patrolEdge'`; `strings.js` en `patrolEdge: 'Road edge off the ground'`, de
  `patrolEdge: 'Fahrbahnrand nicht am Boden'` (next to `patrolRoad`).
- [ ] In `scanAround`, after the probes line:

```js
  if (WV.levels.isSurface() && !(PATROL.edgeAt && Math.hypot(P.x - PATROL.edgeAt[0], P.z - PATROL.edgeAt[1]) < PATROL_EDGE_STEP)) {
    PATROL.edgeAt = [P.x, P.z];
    for (const f of edgeFindings(edgeGaps(P.x, P.z, PATROL_EDGE_R, 0.5, GGRID_H))) note(f);   // #2504: what the ground grid draws red or blue
  }
```

  `GGRID_H` is declared further down (`game.js` ~11063); `scanAround` only runs after the page has loaded, so this is
  no TDZ access.
- [ ] Run `node --test tests/patrolchecks.test.mjs`; commit `feat(patrol): measure the road edges around the car (#2504)` and push.

### Task 3: clickable findings
**Files:** `game.js`, `index.html`, `tests/test_patrol_mode.py`

- [ ] **Write the failing test** in `tests/test_patrol_mode.py` (same launch/seeding pattern as
  `test_findings_survive_a_reload_are_copied_as_a_report_and_cleared_on_request`), and in
  `test_patrol_url_drives_the_loops_without_input_and_a_driving_key_takes_over` add
  `assert "edge" in second["counts"], second` after the progress asserts:

```python
@needs_world
def test_a_click_on_a_finding_takes_the_car_there_with_debug_and_ground_grid_on(server):
    with sync_playwright() as p:
        b = p.chromium.launch(args=ARGS)
        page = b.new_page(viewport={"width": 1280, "height": 720}, locale="en-US")
        page.set_default_timeout(300000)
        page.route(MMH_ROUTE, lambda r: r.fulfill(status=404, body=""))
        try:
            page.goto(f"{server}/index.html?patrol=0")
            page.wait_for_function("() => window.__mm && window.__mm.sim", timeout=240000)
            page.evaluate("(stored) => { localStorage.setItem('mm.patrolFindings', stored); localStorage.setItem('mm.debug', '0'); localStorage.setItem('mm.debugGrid', '0'); }", json.dumps([SEEDED]))
            page.reload()
            page.wait_for_function("() => window.__mm && window.__mm.sim", timeout=240000)
            page.click("#startbtn")
            assert page.evaluate("() => window.__mm.debug().on") is False
            page.click("#patrolrows .patrolrow")
            state = page.evaluate("() => ({ running: window.__mm.patrol.running, debug: window.__mm.debug().on, grid: window.__mm.groundGrid().on, car: window.__mm.car() })")
            assert state["running"] is False, state
            assert state["debug"] is True and state["grid"] is True, state
            assert ((state["car"]["x"] - SEEDED["x"]) ** 2 + (state["car"]["z"] - SEEDED["z"]) ** 2) ** 0.5 < 60, state
            assert page.evaluate("() => document.activeElement?.classList.contains('patrolrow')") is False
        finally:
            b.close()
```

- [ ] Run `pytest tests/test_patrol_mode.py -k click` (GPU browser via `PW_CDP_ENDPOINT` where the conftest offers
  it): fails (no `.patrolrow`).
- [ ] **Implement** in `game.js`: `renderPatrol` rows become
  `` `<button type="button" class="patrolrow" data-i="${i}">${esc(findingLine(f, labels[f.kind]))}</button>` `` (map
  with `(f, i)`). New function next to `copyPatrol`:

```js
// #2504: a finding's row takes the car to the nearest road there and turns the debug panel and the ground grid on
function goToFinding(f) {
  if (!f) return;
  stopPatrol('off');
  const best = nearestJumpable(f.x, f.z);
  if (!best) return;
  placeOnRoad(best.x, best.z, best.th, tr(PATROL_LABEL_KEYS[f.kind]));
  if (!DEBUG.on) toggleDebug();
  setGroundGrid(true);
}
```

  Wire it next to `$('patrolend').onclick` (`game.js` ~12039):
  `$('patrolrows').addEventListener('click', (e) => { const row = e.target.closest('.patrolrow'); if (!row) return; row.blur(); goToFinding(PATROL.findings.list()[+row.dataset.i]); });`
  and add `goTo: (i) => goToFinding(PATROL.findings.list()[i]),` to `window.__mm.patrol`.
- [ ] `index.html`, after the `#patrolrows{…}` rule (~line 115):
  `#patrolrows .patrolrow{display:block;width:100%;text-align:left;background:none;border:0;padding:1px 0;margin:0;font:inherit;color:inherit;cursor:pointer}#patrolrows .patrolrow:hover,#patrolrows .patrolrow:focus-visible{text-decoration:underline}`
- [ ] Run `pytest tests/test_patrol_mode.py` (all three tests) and `node --test tests/patrolchecks.test.mjs`: pass.
- [ ] Commit `feat(patrol): a click on a finding jumps there with debug and ground grid on (#2504)` and push.

### Task 4: CHANGELOG
**Files:** `CHANGELOG.md`

- [ ] Under `## [Unreleased]` → `### Added`, newest first:
  ``- `<stamp>` Die **Patrouille** meldet jetzt auch **Fahrbahnränder**, die über oder unter dem Boden liegen (wie das rote und blaue Bodengitter), und ein Klick auf einen Fund fährt das Auto hin und schaltet **Debug-Panel** und **Bodengitter** ein.``
  ``  - en: The **patrol** now also reports **road edges** standing over or under the ground (the ground grid's red and blue), and a click on a finding takes the car there with the **debug panel** and **ground grid** on.``
- [ ] Commit `docs(changelog): patrol road edges and clickable findings (#2504)` and push.
