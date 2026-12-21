# Bus-stop segment grid Implementation Plan (#2190)

**Goal:** `roadEdgeDist` answers from a spatial grid instead of scanning all 13,628 road segments per query, with bit-identical results.
**Spec:** `docs/superpowers/specs/2026-12-16-busstop-segment-grid-design.md`
**Global constraints:** buildless vanilla JS; pure logic, verify with `node --test tests/busstop.test.mjs` (plus `node --test tests/world.test.mjs`); never hard-code results; do not touch `tests/test_world_fingerprint.py` or its baselines; no new dependency, no `package.json`; run node under `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0`.

### Task 1: Equality tests first

**Files:** `tests/busstop.test.mjs`

- [ ] Add an oracle (the current linear scan, copied verbatim as the reference) and these tests after the existing `roadEdgeDist` test. They pass on the current code (it is the oracle) and must stay green after Task 2:

```js
// the pre-#2190 linear scan, kept as the oracle
function refSegDist(x, z, a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1], L2 = dx * dx + dz * dz;
  const t = L2 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / L2)) : 0;
  return Math.hypot(x - a[0] - t * dx, z - a[1] - t * dz);
}
function refRoadEdgeDist(x, z, roads) {
  let m = Infinity;
  for (const r of roads) { const p = r.pts; for (let i = 0; i < p.length - 1; i++) { const d = refSegDist(x, z, p[i], p[i + 1]) - r.w / 2; if (d < m) m = d; } }
  return m;
}
const lcg = (seed) => () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;

test('roadEdgeDist_RandomRoadsAndPoints_BitIdenticalToLinearScan', () => {
  const rnd = lcg(2190);
  const roads = Array.from({ length: 60 }, () => {
    const n = 2 + Math.floor(rnd() * 6), pts = [[rnd() * 1000, rnd() * 1000]];
    for (let k = 1; k < n; k++) pts.push([pts[k - 1][0] + (rnd() - 0.5) * 120, pts[k - 1][1] + (rnd() - 0.5) * 120]);
    return road(pts, [3, 6, 20][Math.floor(rnd() * 3)]);
  });
  for (let q = 0; q < 3000; q++) {
    const x = rnd() * 1300 - 150, z = rnd() * 1300 - 150;   // inside, on the edge and far outside the roads
    assert.ok(Object.is(roadEdgeDist(x, z, roads), refRoadEdgeDist(x, z, roads)), `point ${x},${z}`);
  }
});

test('roadEdgeDist_FarPointsAndDegenerateSegments_FallBackToTheFullScan', () => {
  const roads = [road([[0, 0], [0, 0], [10, 0]], 20), road([[500, 500], [500, 500]], 6)];   // zero-length segments, a 20 m wide road
  for (const [x, z] of [[5, 0], [5, 900], [-4000, 4000], [500, 500], [31.9, 0], [32.1, 0], [10, 33], [10, 43]]) {
    assert.ok(Object.is(roadEdgeDist(x, z, roads), refRoadEdgeDist(x, z, roads)), `point ${x},${z}`);
  }
  assert.equal(roadEdgeDist(1, 1, []), Infinity);
});

test('roadEdgeDist_RoadsArrayGrows_SeesTheNewRoad', () => {
  const roads = [road([[0, 0], [50, 0]])];
  assert.ok(Object.is(roadEdgeDist(25, 40, roads), refRoadEdgeDist(25, 40, roads)));
  roads.push(road([[0, 40], [50, 40]]));
  assert.ok(Object.is(roadEdgeDist(25, 40, roads), refRoadEdgeDist(25, 40, roads)));
});

test('world_hochrhein: roadEdgeDist is bit-identical to the linear scan at every stop pole and shelter corner (#2190)', { skip: !fs.existsSync(WORLD) }, () => {
  const L = JSON.parse(fs.readFileSync(WORLD, 'utf8'));
  const G = buildGraph(L.roads), byKey = new Map();
  for (const br of L.busRoutes) { const R = busRoute(br, L.roads, G); for (const st of R.stops) { const k = stopKey(st); if (!byKey.has(k)) byKey.set(k, { st, poses: [] }); byKey.get(k).poses.push(busPose(R, st.s)); } }
  let checked = 0;
  for (const { st, poses } of byKey.values()) {
    const lay = stopLayout(st, poses, L.roads);
    for (const p of [lay.pole, ...(lay.shelter ? lay.shelter.corners : [])]) { assert.ok(Object.is(roadEdgeDist(...p, L.roads), refRoadEdgeDist(...p, L.roads)), `${st.name}`); checked++; }
  }
  assert.ok(checked > 100);
});
```

`WORLD` is declared at `tests/busstop.test.mjs:112`; put the last test after that declaration. Run `node --test tests/busstop.test.mjs`: all green (the oracle equals the current code).

### Task 2: Grid-backed roadEdgeDist

**Files:** `busstop.js`

- [ ] Grep first: `grep -n "\.pts\.push\|\.pts = \|\.w = " game.js` for in-place writes to the roads' `.pts` / `.w` that happen after the first `stopLayout` (`buildBusStops()`, `game.js:10812`). If a road changes after that, do not leave a stale cache: say so in the PR and key the cache accordingly.
- [ ] Import `makeGrid, gridAdd, gridQuery` from `./world.js` (`world.js` is already imported by pure node tests).
- [ ] Before `roadEdgeDist`, add `const REACH = 32;`, `const INDEX = new WeakMap();` and `function roadIndex(roads)`: return the cached entry when `INDEX.get(roads)?.len === roads.length`, else build `makeGrid(32)`, call `gridAdd(grid, Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz), { a, b, hw: r.w / 2 })` for every segment `p[i], p[i + 1]` of every road, track `maxHalf = Math.max(maxHalf, r.w / 2)`, store `{ len, grid, maxHalf }` and return it.
- [ ] Rewrite `roadEdgeDist(x, z, roads)`: `if (!roads.length) return Infinity`; `idx = roadIndex(roads)`; `m = Infinity`; for each `s` of `gridQuery(idx.grid, x, z, REACH + 1)`: `const d = segDist(x, z, s.a, s.b) - s.hw; if (d < m) m = d;`; `if (m <= REACH - idx.maxHalf) return m;` otherwise return `linearRoadEdgeDist(x, z, roads)`, the old loop moved unchanged into a small private function. `segDist` stays unchanged.
- [ ] Run `node --test tests/busstop.test.mjs` and `node --test tests/world.test.mjs`: all green, no existing test edited. Time the 2,349 real calls with a throwaway node script outside the repo (before: about 2.4 s for the 50 `stopLayout` calls) and put the before and after numbers in the PR.

### Task 3: Changelog and final check

**Files:** `CHANGELOG.md`

- [ ] Under `## [Unreleased]`, add an entry in German with an indented English line, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`, 1-3 bold keywords, written for the player, under `### Changed` (create the heading above `### Fixed` if it is missing):

```markdown
- `<timestamp>` Das Spiel **lädt schneller**: die **Postauto-Haltestellen** suchen die nächste Strasse nur noch in der Nähe statt in der ganzen Karte, das spart etwa 1-2 Sekunden beim Start.
  - en: The game **loads faster**: the **Postauto stops** look for the nearest road only nearby instead of across the whole map, saving about 1-2 seconds at start.
```

- [ ] Run `node --test tests/busstop.test.mjs tests/world.test.mjs tests/postauto.test.mjs` once more. Do not run or edit `tests/test_world_fingerprint.py`: it runs in CI on the PR and must pass unchanged.
- [ ] PR description: the node before/after timing of the 2,349 calls, the grep result of Task 2, and "GPU-browser paint-stage before/after: to be added in an interactive session".
