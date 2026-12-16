# No half windows on any building (#2180) — implementation plan

**Goal:** every window the game draws is whole: whole window columns per wall, no row cut by the ground, no row cut by the
eaves — on the flat-roof (`wall`, `hall`, `hallBand`) and gable paths. Spec:
`docs/superpowers/specs/2026-12-16-no-half-windows-design.md`.

**Architecture:** pure layout helpers in `world.js` (node-tested), used by `game.js`'s building draws. No shader, no
WebGPU, no new texture. Ported from the Zürich PoC's `fitBays` / `rowStart` / `wallHigh`.

**Global constraints**
- Add or move no `rr()` / `rnd()` call (the seeded colours of every later building must not shift).
- Pure helpers take `groundAt` as a parameter; no three.js in `world.js`.
- Tests: `node --test tests/world.test.mjs`; the one browser file `tests/test_house_facades.py`, run only with the new
  test selected, on the GPU browser (`PW_CDP_ENDPOINT=http://192.168.1.120:9223`), never SwiftShader, never the full suite.
- CHANGELOG entry under `[Unreleased]` (player wording, timestamp `TZ=Europe/Zurich date '+%F %H:%M'`).

### Task 1: `edgeHigh`, `wallRowStart`, `fitTiles` in world.js
**Files:** `world.js`, `tests/world.test.mjs`

1. Write the failing tests in `tests/world.test.mjs` (import the three names and `FACADE` from `../world.js`):

```js
test('edgeHigh_Slope_ReturnsHighestSample', () => {
  const g = (x, z) => x * 0.1;                        // rises 0.1 m per m along x
  assert.ok(near(edgeHigh([0, 0], [10, 0], g), 1));
  assert.ok(near(edgeHigh([0, 0], [2.5, 0], g, 1), 0.25));   // the end is always sampled
});
test('wallRowStart_FlatGround_FirstRow', () => {
  assert.equal(wallRowStart(facadeRows(0, 6.4, 0), 0), 0);
});
test('wallRowStart_GroundOverFirstSill_SkipsRow', () => {
  const r = facadeRows(0, 6.4, 0);                    // 2 rows, sh 3.2, sill at 0.64 / 3.84
  assert.equal(wallRowStart(r, 0.64), 0);
  assert.equal(wallRowStart(r, 1.09), 1);
  assert.equal(wallRowStart(r, 4), 2);                // no row left: the wall is plain
});
test('wallRowStart_NoRows_ReturnsFloors', () => {
  const r = facadeRows(0, 2, 0); assert.equal(wallRowStart(r, 0), r.floors);
});
test('fitTiles_AnyLength_WholeTiles', () => {
  for (const L of [1.7, 5.1, 12.1, 30]) { const { n, tw } = fitTiles(L, 8); assert.ok(n >= 1); assert.ok(near(n * tw, L)); }
  assert.equal(fitTiles(1.2, 8).n, 0);                // under FACADE.minFace: plain
});
```

2. Run `node --test tests/world.test.mjs` — the new tests fail (not exported).
3. In `world.js` add `sill: 0.2` to `FACADE` (comment: TEX.facade's frame bottom, 154/192 of a storey) and, below
   `facadeColumns`:

```js
// #2180: the highest ground along a wall a..b, sampled every step m, both ends included (PoC wallHigh)
export function edgeHigh(a, b, groundAt, step = 1) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(L / step));
  let hi = -Infinity;
  for (let k = 0; k <= n; k++) hi = Math.max(hi, groundAt(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n));
  return hi;
}
// #2180: the first facadeRows row whose window bottom clears `high` (PoC rowStart): a row the ground covers is left out,
// never cut; rows.floors when none is left
export function wallRowStart(rows, high) {
  for (let k = 0; k < rows.floors; k++) if (rows.floor0 + (k + FACADE.sill) * rows.sh >= high - 1e-9) return k;
  return rows.floors;
}
// #2180: whole tiles of about tileW stretched to len (PoC fitBays); n 0 on a sliver wall
export function fitTiles(len, tileW) {
  if (len < FACADE.minFace) return { n: 0, tw: len };
  const n = Math.max(1, Math.round(len / tileW)); return { n, tw: len / n };
}
```

4. `node --test tests/world.test.mjs` — all pass. Commit `feat(world): whole-window layout helpers (#2180)`.

### Task 2: split the flat roof out of `extrudeFootprint`
**Files:** `game.js`

1. Move the roof part of `extrudeFootprint` (from `const shape = ring.map(…)` to `rawGeo(…, 'roofFlat')`) into
   `function flatRoof(ring, top, roofC)`; `extrudeFootprint` calls `flatRoof(ring, base + h, roofC)`. Also split the
   winding fix into `function outwardRing(ring)` (reverse when `area > 0`) and use it in `extrudeFootprint`.
2. Behaviour unchanged. `node --test tests/world.test.mjs` still passes. Commit
   `refactor(world): split flatRoof and outwardRing out of extrudeFootprint (#2180)`.

### Task 3: flat `wall` role: whole bays, rows over the ground, none cut by the eaves
**Files:** `game.js`

1. Add `const FACADE_LAYOUT = new Map();` next to `HOUSE_DOORS` and the hook next to `__mm.houseDoor`:
   `window.__mm.facadeLayout = (id) => FACADE_LAYOUT.get(id) || null;   // #2180`.
2. Add `flatFacadeWalls(b, base, wallH, c, roofC)`:
   - `ring = outwardRing(b.ring)`, `concave = concaveCorners(ring)`, `rows = facadeRows(base, wallH, base)` (one grid for
     all edges), `edges = []`.
   - Per edge `a → e` (skip `L < 0.05`): `{ n, cw } = facadeColumns(L)`, `high = edgeHigh(a, e, terrainH)`,
     `k0 = wallRowStart(rows, high)`, `y0 = rows.floor0 + k0 * rows.sh`, `ca/cb` from `concave`.
   - `n > 0 && k0 < rows.floors`: `wallQuads([{ a, b: e, ca, cb }], base, y0 - base, c, 'plaster', [4, 3])` (2 m skirt
     below), then `wallQuads([{ a, b: e, ca, cb }], y0, (rows.floors - k0) * rows.sh, c, 'wall', [2 * cw, rows.sh], 0)`,
     then plaster from `rows.bandTop` to `base + wallH` when over 0.01 m (below 0). Otherwise one plaster piece
     `base .. base + wallH` (2 m skirt).
   - Push `{ len: L, n, cw, floor0: rows.floor0, sh: rows.sh, floors: rows.floors, k0, high, top: base + wallH }` to
     `edges`; at the end `FACADE_LAYOUT.set(b.id, edges)` and `flatRoof(ring, base + wallH, roofC)`.
3. In `osmBuildingDraw`'s flat branch (`else { const role = flatWallRole(b); … }`): when `role === 'wall'` call
   `flatFacadeWalls(b, base, wallH, b.fc ? col(b.fc) : wc, b.rc ? col(b.rc) : col('#8f8a84'))`; other roles keep
   `extrudeFootprint` until Task 4.
4. `node --test tests/world.test.mjs` passes. Commit `fix(world): flat houses show whole windows only (#2180)`.

### Task 4: halls: whole tiles per wall
**Files:** `game.js`

1. Add `fittedHallWalls(ring, base, h, c, role, tileW, roofC)`: `outwardRing`, `concaveCorners`; per edge
   `{ n, tw } = fitTiles(L, tileW)`; `wallQuads([{ a, b: e, ca, cb }], base, h, c, role, [n ? tw : tileW, h])` (u starts
   at 0 on every edge); then `flatRoof(ring, base + h, roofC)`.
2. In the flat branch, roles `hall` and `hallBand` call it with `tileW = 8` and the same colours as today (wall height
   `wallH`, so `flatWallTile`'s `[8, wallH]` vertical mapping is kept).
3. Commit `fix(world): hall windows end whole at every corner (#2180)`.

### Task 5: gable path: no row under the ground
**Files:** `game.js`

1. In `gableHouseWalls`' face loop: `k0 = wallRowStart(rows, edgeHigh(a, e, terrainH))`, `y0 = rows.floor0 + k0 * rows.sh`.
2. Non-door faces: when `k0 > 0` add plaster `rows.floor0 .. y0` and draw the window piece from `y0`, height
   `(rows.floors - k0) * rows.sh`, `dy: 0`; `k0 >= rows.floors` → the face's plain-plaster branch.
3. Door face: the side pieces (`a .. at(j·fcw)` and `at((j+1)·fcw) .. e`) start at `y0` like a non-door face; the door
   column keeps the door and plaster in row 0 and its windows start at row `max(1, k0)`.
4. Record the same per-face layout into `FACADE_LAYOUT` (`top: base + h`).
5. Commit `fix(world): gable houses leave out rows the ground covers (#2180)`.

### Task 6: browser check
**Files:** `tests/test_house_facades.py`

1. Add `test_no_half_windows(server)`: open the page once (`open_page`); assert `__mm.facadeLayout(171822676)` has 10
   edges; then for every building of the world file with a layout and every edge with `n > 0 and k0 < floors`:
   `abs(n * cw - len) < 1e-3`; `floor0 + (k0 + 0.2) * sh >= high - 1e-3`; `floor0 + floors * sh <= top + 1e-3`.
   Report the first ten failures with id and edge index.
2. Run it alone on the GPU browser:
   `PW_CDP_ENDPOINT=http://192.168.1.120:9223 python3 -m pytest tests/test_house_facades.py -k no_half_windows -x`
   (foreground, generous timeout). Commit `test(world): no half windows on flat and gable houses (#2180)`.

### Task 7: changelog
**Files:** `CHANGELOG.md`

1. Under `[Unreleased]`: ``- `<timestamp>` Houses show **whole windows** only: no window cut by a corner, the ground or
   the roof edge.`` Commit `docs(changelog): whole windows (#2180)`.
