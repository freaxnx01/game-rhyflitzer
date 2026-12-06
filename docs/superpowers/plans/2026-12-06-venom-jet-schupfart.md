# The Venom jet at Flugplatz Schupfart (#1419): implementation plan

**Goal:** The Venom J-1648 stands on its three-post mount at game (-1020, 4700), nose south, a fixed solid built in code.

**Spec:** `docs/superpowers/specs/2026-12-06-venom-jet-schupfart-design.md`.

## Global Constraints

- No model or image file. Reference photos (airpick.ch, Google) are link only, never in the repo.
- `game.js` is one module: `grep -n "<name>" game.js` before adding a top-level name or import.
- Tests: `node --test tests/venom.test.mjs`, then only `tests/test_venom.py` and `tests/test_era_toggle.py`, foreground, after pushing. Never the full suite.
- No change to `strings.js` or `landmarks.js` (#1417 owns the jump spot).
- CHANGELOG by hand; never `git cliff -o`.

### Task 1: `venom.js`

**Files:** create `venom.js`, `tests/venom.test.mjs`. Own frame: +x nose, y up from the grass, z across, origin mid-length.

- [ ] **Step 1: failing test** `tests/venom.test.mjs`

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VENOM, podRadius, wingOutline, venomBoxes, mountPosts, ATLAS, tileUV } from '../venom.js';

const STAFFELWEG = [[-1014.6, 4716.9], [-1012.8, 4709.7], [-1006.4, 4698.3], [-995.3, 4690.6]], JUMP = STAFFELWEG[0];   // #1417
const segDist = (x, z, [ax, az], [bx, bz]) => { const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz))); return Math.hypot(ax + t * dx - x, az + t * dz - z); };
const corners = (b) => [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([u, v]) => [b.x + u * b.d / 2, b.z + v * b.w / 2]);   // rot = π/2: w runs along z

test('VENOM_RealSize_NoseSouth_AtTheMeasuredSpot', () => {
  assert.deepEqual(VENOM.at, [-1020, 4700]); assert.equal(VENOM.rot, Math.PI / 2);
  assert.deepEqual([VENOM.length, VENOM.span, VENOM.belly, VENOM.top], [9.7, 12.7, 2.0, 3.4]);
});
test('podRadius_FullAmidships_PointedNose', () => {
  assert.ok(podRadius(VENOM.pod.x1) < 0.05 && Math.abs(podRadius(1.3) - VENOM.pod.w / 2) < 0.02);
});
test('wingOutline_SweptLeadingEdge_StraightTrailingEdge', () => {
  assert.deepEqual(wingOutline(), [[0.1, -5.85], [1.6, 0], [0.1, 5.85], [-1.3, 5.85], [-1.3, -5.85]]);
});
test('venomBoxes_ClearOfTheStaffelweg_TheCarPark_AndTheJumpSpot', () => {
  const [body, wing] = venomBoxes();
  assert.deepEqual(body, { x: -1020, z: 4700, w: 9.7, d: 3.7, rot: Math.PI / 2 });
  assert.ok(Math.abs(wing.x + 1020) < 1e-9 && Math.abs(wing.z - 4699.85) < 1e-9); assert.deepEqual([wing.w, wing.d], [3.5, 12.7]);
  for (const b of [body, wing]) for (const [x, z] of corners(b)) {
    assert.ok(Math.min(...STAFFELWEG.slice(1).map((p, i) => segDist(x, z, STAFFELWEG[i], p))) >= 2.75 + 1.5, 'off the asphalt');
    assert.ok(z > 4694.9, 'south of the car park'); assert.ok(Math.hypot(x - JUMP[0], z - JUMP[1]) >= 10, 'clear of the J landing');
  }
  assert.ok(Math.hypot(VENOM.at[0] - JUMP[0], VENOM.at[1] + VENOM.plaque.x - JUMP[1]) >= 10, 'plaque');
});
test('mountPosts_ThreePostsUnderTheWheels', () => {
  const P = mountPosts();
  assert.deepEqual(P[0], { kind: 'nose', foot: [2.9, 0], head: [3.5, 1.45, 0] });
  assert.deepEqual(P.slice(1).map(p => p.head), [[-0.2, 1.75, 1.7], [-0.2, 1.75, -1.7]]);
});
test('ATLAS_SixTilesInsideTheCanvas', () => {
  assert.deepEqual(Object.keys(ATLAS.tiles), ['roundel', 'fin', 'reg', 'n48', 'plaque', 'shark']);
  for (const [x, y, w, h] of Object.values(ATLAS.tiles)) assert.ok(x >= 0 && y >= 0 && x + w <= ATLAS.w && y + h <= ATLAS.h);
  assert.deepEqual(tileUV('shark'), { u0: 0, v0: 0, u1: 1, v1: 0.5 });   // canvas y runs down, v up
});
```

- [ ] **Step 2: watch it fail, then `venom.js`**

```js
export const VENOM = {
  at: [-1020, 4700], rot: Math.PI / 2, length: 9.7, span: 12.7, belly: 2.0, top: 3.4,
  pod: { x0: -0.6, x1: 4.85, w: 1.3, h: 1.4, profile: [[0, 0.45], [0.15, 0.85], [0.35, 1], [0.6, 0.97], [0.8, 0.72], [0.93, 0.38], [1, 0.05]] },   // [t, r / (w/2)]
  canopy: { x: 2.3, len: 1.7, w: 0.75, h: 0.5 },
  wing: { y: 2.75, t: 0.2, half: 5.85, root: [1.6, -1.3], tip: [0.1, -1.3] },   // [leading x, trailing x]
  tank: { z: 6.07, r: 0.28, x0: -1.9, x1: 0.9, cap: 0.45 },
  boom: { z: 1.5, y: 2.65, r0: 0.3, r1: 0.16, x0: 1.9, x1: -4.5, cap: 0.3, band: { x: -2.0, w: 0.3 }, reg: { x: -2.9, w: 1.3, h: 0.3 } },
  fin: { x: -4.2, chord: 1.1, y0: 2.6, y1: 3.4, t: 0.08, flash: 0.5 },
  tailplane: { x: -4.3, chord: 0.95, span: 3.7, y: 3.05, t: 0.08 },
  fence: { z: 3.6, len: 1.2, h: 0.12 }, stubs: { z: [3.0, 4.2], size: [0.35, 0.2, 0.12] }, roundel: { z: 4.0, size: 1.1 },
  gear: { wheelY: 1.45, nose: { x: 3.5, r: 0.22 }, main: { x: -0.2, z: 1.7, r: 0.3 } },
  mount: { r0: 0.16, r1: 0.1, noseFoot: 2.9, funnel: { r: 0.45, h: 0.4 }, pile: { r: 0.9, h: 0.35 }, sink: 0.3 },
  plaque: { x: 6.4, post: 0.9, w: 0.6, h: 0.42, tilt: 35 },
  shark: { x0: 2.9, x1: 4.75, from: 10, to: 75 },   // ° below horizontal
  colours: { body: '#4b4f47', canopy: '#a9c4d2', red: '#c8302a', yellow: '#f2c200', mount: '#a9b7c6', stone: '#ecebe6', tyre: '#1c1c1c' },
};
export const ATLAS = { w: 1024, h: 512, tiles: { roundel: [0, 0, 256, 256], fin: [256, 0, 256, 256], reg: [512, 0, 512, 128], n48: [512, 128, 128, 128], plaque: [640, 128, 384, 128], shark: [0, 256, 1024, 256] } };
```

- `podRadius(x, cfg = VENOM)`: linear interpolation of `pod.profile` × `w / 2`, 0 outside the pod; `wingOutline(cfg)`: the test's five points from `wing`.
- `venomBoxes(cfg)`: body `{ w: length, d: tailplane.span }` at `at`; wing `{ w: wing.root[0] - tank.x0, d: span }` centred at own x `(wing.root[0] + tank.x0) / 2`; world = `at` + own (x, z) turned by `rot`.
- `mountPosts(cfg)`: nose `{ foot: [noseFoot, 0], head: [gear.nose.x, wheelY, 0] }`; two `main` posts, foot under the head, head `[gear.main.x, wheelY + gear.main.r, ±gear.main.z]`.
- `tileUV(name)`: `{ u0: x / W, v0: 1 - (y + h) / H, u1: (x + w) / W, v1: 1 - y / H }`.

- [ ] **Step 3:** green. Commit `feat(world): Venom jet numbers (#1419)`.

### Task 2: `venommesh.js`

**Interface:** `export function buildVenom(cfg = VENOM)` → `THREE.Group` in the own frame, `userData.tris` set; two children: body (`MeshLambertMaterial({ vertexColors: true })`, `castShadow`) and decals (`MeshLambertMaterial({ map, alphaTest: 0.5, side: THREE.DoubleSide })`).

- [ ] **Step 1:** body: helpers as `mannekenmesh.js:29-35`, but a `color` attribute per geometry and **one** merged geometry. Build every row of the spec's parts table from `cfg`. Pod: `LatheGeometry` over `podRadius` along x, y scaled by `pod.h / pod.w`, centre `belly + pod.h / 2`. Wing: `ExtrudeGeometry` of `wingOutline`. Posts from `mountPosts`, feet sunk by `mount.sink`. Piles: flattened `IcosahedronGeometry(pile.r, 1)`.
- [ ] **Step 2:** decals: `drawAtlas()` paints the six tiles (spec, Decals) on one canvas (`SRGBColorSpace`); quads with `tileUV`, 1 cm proud, merged into one geometry. Shark mouth: a lathe shell of `podRadius + 0.01` over `shark.x0..x1`, `shark.from..to`, one per side, mirrored in u.
- [ ] **Step 3:** commit `feat(world): Venom jet mesh (#1419)`.

### Task 3: place it in the world

**Files:** `game.js`; create `tests/test_venom.py`.

- [ ] **Step 1: failing test** (copy `open_page`, `needs_world` and imports from `tests/test_ostriches.py:1-31`, waiting on `window.__mm.venom`):

```python
VENOM_JS = "() => window.__mm.venom()"

@needs_world
def test_venom_stands_on_the_lawn_stops_the_car_and_is_gone_in_1952(server):
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        d = page.evaluate(VENOM_JS)
        free = page.evaluate("() => window.__mm.free(-1020, 4700, 1)")
        r = page.evaluate("() => window.__mm.sim(-1020, 4716, -Math.PI / 2, 12, 3)")   # north, at the nose
        page.keyboard.press("Control+y"); page.wait_for_function("() => window.__mm.era().on", timeout=60000)
        past = page.evaluate(VENOM_JS)
        b.close()
    assert (d["x"], d["z"]) == (-1020, 4700) and abs(d["rot"] - math.pi / 2) < 1e-9, d
    assert d["visible"] and d["colliders"] == 2 and d["solidsOff"] == 0, d
    assert 0 < d["tris"] <= 4000 and d["drawCalls"] == 2, d
    assert free is False and r["z"] > 4703, (free, r)
    assert past["visible"] is False and past["solidsOff"] == 2, past
    assert not errors, errors
```

- [ ] **Step 2: `game.js`.** Import `VENOM, venomBoxes` and `buildVenom` beside the Manneken's (`game.js:37`). Next to `foodTruck` (`game.js:1829`):

```js
let VENOM_S = null;   // #1419: the Venom J-1648 at Flugplatz Schupfart
function venomBuild() {
  const [x, z] = VENOM.at, b = terrainH(x, z), g = buildVenom(VENOM), n0 = ERA.solids.length;
  g.position.set(x, b, z); g.rotation.y = -VENOM.rot; ERA.group.add(g);
  for (const o of venomBoxes(VENOM)) addOBB(o.x, o.z, o.w, o.d, o.rot, b + VENOM.top);
  VENOM_S = { x, z, rot: VENOM.rot, tris: g.userData.tris, drawCalls: g.children.length, solids: ERA.solids.slice(n0) };
}
```

  Landmark block, after the food truck (`game.js:2701`): `if (at('flugplatzSchupfart')) { ERA_COLLECT = true; venomBuild(); ERA_COLLECT = false; }   // #1419: not there in 1952`

  Beside `window.__mm.manneken` (`game.js:4333`): `window.__mm.venom = () => VENOM_S && { ...VENOM_S, colliders: VENOM_S.solids.length, solidsOff: VENOM_S.solids.filter(o => o.off).length, visible: ERA.group.visible };`

- [ ] **Step 3:** node test green; commit `feat(world): the Venom jet at Flugplatz Schupfart (#1419)` with Task 4; push.
- [ ] **Step 4:** run `tests/test_venom.py` and `tests/test_era_toggle.py`. Take one screenshot from `__mm.place(-1008, 4712)`: it must read as a Venom (twin booms, tip tanks, shark mouth, `J-1648`).

### Task 4: changelog (before Task 3's commit)

- [ ] `CHANGELOG.md`, `[Unreleased]` → `### Added`, on top, stamp `TZ=Europe/Zurich date '+%F %H:%M'`:
  `` - `<stamp>` The old Swiss Air Force jet **Venom J-1648** with its **shark mouth** now stands on its mount beside the restaurant at **Flugplatz Schupfart**. ``
