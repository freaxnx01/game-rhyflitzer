# Bus Interior with Seats Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Regional Bus (`assets/bus.glb`: player bus and every Postauto) gets a driver's seat and 25 passenger seats inside, visible through the windows.

**Architecture:** A pure module `busseats.js` holds the seat layout as data and turns it into box geometry (flat arrays). `game.js` adds two meshes (`Seat`, `SeatFrame`) to the cached bus scene in `prepareGltfScene`, before its traverse, so every clone shares them and the triangle count, car sky map and eviction cover them unchanged.

**Tech Stack:** Vanilla ES modules, three.js (vendored), `node --test` for pure modules, Playwright (pytest) for browser checks.

**Spec:** `docs/superpowers/specs/2026-12-07-bus-interior-seats-design.md`

## Global Constraints

- No change to `assets/bus.glb`, no new npm dependency, no `BufferGeometryUtils` import: geometry comes from `boxGeometry` in `busseats.js`.
- Model metres: x forward, y up, z right (the door side, +z). Wheels at x 3.36 / −2.66, arch radius 0.9; floor y 0.24; inner wall |z| 1.2.
- Seat: cushion 0.44 × 0.10 × 0.42 (x × y × z), cushion top 0.44 m above the row's floor; back 0.08 × 0.50 × 0.42 at the cushion's rear (−x) edge, spanning y from cushion top − 0.10 to cushion top + 0.40; one pedestal (frame, 0.06 thick in x) per row and side under the cushions, from the floor to cushion top − 0.10.
- 26 seats: driver x 4.9 z −0.75; rows x 2.0 / 1.25 / 0.5 and −4.1 / −4.85 at z −0.97, −0.51, 0.51, 0.97; rear bench x −5.55 at z −0.92, −0.46, 0, 0.46, 0.92.
- Clearance ≥ 0.05 m from each arch span `[x − r, x + r]` (both sides) and each door span (on +z only).
- Materials: `Seat` `0x2b3a55` roughness 0.9, `SeatFrame` `0x8a8f96` roughness 0.5, both `MeshStandardMaterial`, metalness 0.
- Primitives fallback bus (`buildBus`) gets no seats. Glass tint unchanged.
- Browser tests run in the foreground, never `run_in_background`. Commit and push before slow verification.
- CHANGELOG entry under `[Unreleased]` → `### Added`, timestamp `TZ=Europe/Zurich date '+%F %H:%M'`, 1–3 bold keywords.

## Review Focus

- The flank must still show only yellow `Body` (the #723 regression): pinned by the existing `test_bus_is_yellow_outside_and_has_a_floor_inside`, run in Task 2.
- The rear floor may be raised (podium) in the model: a seat at y 0.24 would sink into it. Task 1 Step 1 measures; rows carry `floorY`.
- A seat in a door span blocks the doorway visibly: pinned by the door-span rays in Task 2.
- Postautos clone the cached scene: seats must appear on them without per-clone work — Task 2's `test_postauto_has_seats`.
- The triangle budget (≤ 45 000) still holds with seats: asserted in Task 2.

---

### Task 1: Seat layout and geometry (pure module)

**Files:**
- Create: `busseats.js`
- Test: `tests/busseats.test.mjs`

**Interfaces:**
- Produces:
  - `export const SEAT = { floorY: 0.24, lift: 0.44, cushion: [0.44, 0.1, 0.42], back: [0.08, 0.5, 0.42], pedestal: 0.06 }`
  - `export const BUS_SEATS = { innerZ: 1.2, arches: [{ x: 3.36, r: 0.9 }, { x: -2.66, r: 0.9 }], doors: [[3.97, 5.55], [-1.83, -0.24]], rows: [{ x, seats: [z…], floorY? }…] }` (rows exactly as in Global Constraints; `floorY` only where Step 1 measured a raised floor)
  - `export function seatCount(layout) -> number`
  - `export function seatBoxes(layout) -> Array<{ part: 'seat' | 'frame', size: [w, h, d], at: [x, y, z] }>` (cushion + back per seat are `'seat'`; pedestals are `'frame'`; side = `z < 0` left, else right)
  - `export function seatClashes(layout, boxes) -> string[]` — one readable line per clash: a box whose x-extent comes within 0.05 of an arch span, a box on +z (any part of its z-extent > 0) within 0.05 of a door span, a box whose |z| extent exceeds `innerZ`
  - `export function boxGeometry(boxes) -> { position: Float32Array, normal: Float32Array, index: Uint32Array }` — 24 vertices and 36 indices per box, counter-clockwise seen from outside, normals pointing out

- [ ] **Step 1: Measure the doors and the floor (data probe, no commit)**

Serve the repo (`python3 -m http.server 8000`) and, in a Playwright page with `?vehicle=bus` once `window.__mm.gltfVehicle('bus').state === 'ready'`:
- doors: for x from −6 to 6 in 0.05 steps, `window.__mm.carRay([x, 1.0, 4], [0, 0, -1])[0].material` — the door spans are the runs where it is not `Body`/`Stripe` between the arches' outside.
- floor: for each row x of the layout, `window.__mm.carRay([x, 2.2, ±0.75], [0, -1, 0])[0].y`.

Put the measured door spans in `BUS_SEATS.doors` (rounded to 0.01) and a `floorY` on every row whose floor reads above 0.3. If a measured door span now clashes with a row, move that row's x by the smallest step that clears it, keeping 0.75 pitch to its neighbours. Record the measured numbers in a comment above `BUS_SEATS`.

- [ ] **Step 2: Write the failing tests**

```js
// #759: the bus's seats. Pure module, no browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SEAT, BUS_SEATS, seatCount, seatBoxes, seatClashes, boxGeometry } from '../busseats.js';

test('seatCount_BusLayout_Has26Seats', () => { assert.equal(seatCount(BUS_SEATS), 26); });
test('seatClashes_BusLayout_HasNone', () => { assert.deepEqual(seatClashes(BUS_SEATS, seatBoxes(BUS_SEATS)), []); });
test('seatBoxes_OneSeat_CushionBackAndPedestal', () => {
  const b = seatBoxes({ ...BUS_SEATS, rows: [{ x: 1, seats: [0.5] }] });
  assert.equal(b.filter((x) => x.part === 'seat').length, 2);
  assert.equal(b.filter((x) => x.part === 'frame').length, 1);
  const top = Math.max(...b.filter((x) => x.part === 'seat').map((x) => x.at[1] + x.size[1] / 2));
  assert.ok(Math.abs(top - (SEAT.floorY + SEAT.lift + 0.4)) < 1e-9);   // the back's top
  const frame = b.find((x) => x.part === 'frame');
  assert.ok(Math.abs(frame.at[1] - frame.size[1] / 2 - SEAT.floorY) < 1e-9);   // stands on the floor
});
test('seatBoxes_RaisedRow_StandsOnItsOwnFloor', () => {
  const f = seatBoxes({ ...BUS_SEATS, rows: [{ x: -4.1, seats: [0.5], floorY: 0.5 }] }).find((x) => x.part === 'frame');
  assert.ok(Math.abs(f.at[1] - f.size[1] / 2 - 0.5) < 1e-9);
});
test('seatBoxes_PairOnOneSide_SharesOnePedestal', () => {
  const b = seatBoxes({ ...BUS_SEATS, rows: [{ x: 1, seats: [-0.97, -0.51, 0.51, 0.97] }] });
  assert.equal(b.filter((x) => x.part === 'frame').length, 2);
});
test('seatClashes_SeatInFrontArch_IsReported', () => {
  const l = { ...BUS_SEATS, rows: [{ x: 3.36, seats: [-0.97] }] };
  assert.equal(seatClashes(l, seatBoxes(l)).length > 0, true);
});
test('seatClashes_SeatInFrontDoorOnDoorSide_IsReported', () => {
  const l = { ...BUS_SEATS, rows: [{ x: (BUS_SEATS.doors[0][0] + BUS_SEATS.doors[0][1]) / 2, seats: [0.97] }] };
  assert.equal(seatClashes(l, seatBoxes(l)).length > 0, true);
});
test('seatClashes_SeatOppositeTheDoor_IsFine', () => {
  const l = { ...BUS_SEATS, rows: [{ x: 4.9, seats: [-0.75] }] };
  assert.deepEqual(seatClashes(l, seatBoxes(l)), []);
});
test('seatClashes_SeatThroughTheWall_IsReported', () => {
  const l = { ...BUS_SEATS, rows: [{ x: 1, seats: [1.1] }] };
  assert.equal(seatClashes(l, seatBoxes(l)).length > 0, true);
});
test('boxGeometry_TwoBoxes_24VerticesAnd36IndicesEach', () => {
  const g = boxGeometry([{ part: 'seat', size: [1, 1, 1], at: [0, 0, 0] }, { part: 'seat', size: [2, 1, 1], at: [5, 0, 0] }]);
  assert.equal(g.position.length, 48 * 3); assert.equal(g.normal.length, 48 * 3); assert.equal(g.index.length, 72);
  assert.ok(Math.max(...g.index) < 48);
});
test('boxGeometry_Faces_WindOutward', () => {
  const { position: p, index: ix } = boxGeometry([{ part: 'seat', size: [1, 2, 3], at: [1, 1, 1] }]);
  for (let t = 0; t < ix.length; t += 3) {
    const v = [0, 1, 2].map((k) => [0, 1, 2].map((c) => p[3 * ix[t + k] + c]));
    const u = v[1].map((x, c) => x - v[0][c]), w = v[2].map((x, c) => x - v[0][c]);
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const m = [0, 1, 2].map((c) => (v[0][c] + v[1][c] + v[2][c]) / 3 - 1);   // centroid minus the box centre
    assert.ok(n[0] * m[0] + n[1] * m[1] + n[2] * m[2] > 0, `face ${t / 3} winds inward`);
  }
});
```

- [ ] **Step 3: Run to verify they fail**

Run: `node --test tests/busseats.test.mjs`
Expected: FAIL — `Cannot find module '../busseats.js'`

- [ ] **Step 4: Implement `busseats.js`** with the Interfaces above. Header comment: `// #759: the bus's interior -- seats for the driver and the passengers. Pure module, node --test only.` Small functions, guard clauses, no `var`.

- [ ] **Step 5: Run to verify they pass, then the whole node suite**

Run: `node --test tests/busseats.test.mjs && node --test tests/*.test.mjs`
Expected: all PASS

- [ ] **Step 6: Commit**

```bash
git add busseats.js tests/busseats.test.mjs
git commit -m "feat(bus): seat layout and box geometry for the bus interior (#759)"
```

### Task 2: Seats in the bus scene

**Files:**
- Modify: `game.js` (import near line 151; `VEHICLES.bus.gltf` at line 3392; new `addSeats` next to `addFloorFromAbove` ~line 3641; `prepareGltfScene` ~line 3632)
- Modify: `CHANGELOG.md`
- Test: `tests/test_bus_model.py`, `tests/test_postauto.py`

**Interfaces:**
- Consumes: `BUS_SEATS`, `seatBoxes`, `boxGeometry` from Task 1.
- Produces: `addSeats(root: THREE.Object3D, layout) -> void` in `game.js`; meshes named `seats_seat` / `seats_frame`; materials named `Seat` / `SeatFrame`.

- [ ] **Step 1: Write the failing browser tests** (append to `tests/test_bus_model.py`)

```python
def test_bus_has_seats_inside(server):
    """#759: rays down onto a front seat, the driver's seat and a rear seat meet Seat first; the aisle and both door spans
    meet the floor; the flank still shows only Body; seats fit the triangle budget."""
    down = [0, -1, 0]
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        g = load_bus(page)
        ray = lambda f: page.evaluate("([f, d]) => window.__mm.carRay(f, d)", [f, down])
        seats = {k: ray(f) for k, f in {"front": [2.0, 2.2, 0.97], "driver": [4.9, 2.2, -0.75], "rear": [-4.1, 2.2, -0.51]}.items()}
        free = {k: ray(f) for k, f in {"aisle": [1.25, 2.2, 0], "front door": [4.76, 2.2, 1.0], "middle door": [-1.0, 2.2, 1.0]}.items()}
        flank = page.evaluate("() => window.__mm.carRay([0, 0.7, 4], [0, 0, -1])")
        stats = page.evaluate(STATS_JS)
        b.close()
    assert "Seat" in g["materials"] and "SeatFrame" in g["materials"], g
    for name, h in seats.items():
        assert h and h[0]["material"] == "Seat", (name, h)
    for name, h in free.items():
        assert h and h[0]["material"] == "Plain_7" and h[0]["y"] < 0.5, (name, h)
    assert flank and [h["material"] for h in flank if h["d"] < flank[0]["d"] + 0.01] == ["Body"], flank
    assert stats["triangles"] <= 45000, stats
    assert not errors, errors
```

If Task 1 Step 1 moved a door span or a row, use the measured centres in these ray origins (door centre x, row x) — the assertions stay as written.

In `tests/test_postauto.py`, add `test_postauto_has_seats`: once a Postauto is built (reuse that file's existing setup helper for a spawned Postauto), traverse its group in `page.evaluate` and assert a mesh named `seats_seat` exists and shares its `geometry` with the cached `GLTF_CARS.bus.scene`'s `seats_seat` (same `uuid`). Add a read-only debug hook only if the file has none that reaches a Postauto group — follow its existing hooks.

- [ ] **Step 2: Run to verify they fail**

Run: `pytest tests/test_bus_model.py::test_bus_has_seats_inside tests/test_postauto.py::test_postauto_has_seats -v` (foreground, generous timeout)
Expected: FAIL — `Seat` not in materials / no `seats_seat` mesh

- [ ] **Step 3: Implement**

- Import `{ BUS_SEATS, seatBoxes, boxGeometry }` from `./busseats.js` in `game.js`.
- Add `seats: BUS_SEATS` to `VEHICLES.bus.gltf` (`game.js:3392`), and a short `// #759:` note in that line's trailing comment.
- `addSeats(root, layout)`: for each `[part, name, color, roughness]` of `['seat', 'Seat', 0x2b3a55, 0.9]` and `['frame', 'SeatFrame', 0x8a8f96, 0.5]`, build a `THREE.BufferGeometry` from `boxGeometry(seatBoxes(layout).filter(b => b.part === part))` (position, normal, index), a `MeshStandardMaterial({ name, color, metalness: 0, roughness })`, a mesh named `seats_${part}`, and `root.add` it. Comment: `// #759: the bus interior -- seats added once to the cached scene, so the player's bus and every Postauto clone share them`.
- `prepareGltfScene`: first line `if (def.gltf.seats) addSeats(root, def.gltf.seats);` — before the traverse, so triangle count, `sharedGeo`, `CAR_ENV_MATS` and eviction (`evictVehicleModel`) cover the seats.

- [ ] **Step 4: Run to verify they pass, then the bus and Postauto suites**

Run: `pytest tests/test_bus_model.py tests/test_postauto.py -v && node --test tests/*.test.mjs` (foreground)
Expected: all PASS, including `test_bus_is_yellow_outside_and_has_a_floor_inside` and `test_bus_wheels_are_covered_from_inside_the_cabin`

- [ ] **Step 5: CHANGELOG** — under `## [Unreleased]` → `### Added`, newest first:

```markdown
- `<TZ=Europe/Zurich date '+%F %H:%M'>` The **bus** and every **Postauto** now have **seats** inside: a driver's seat and rows of passenger seats show through the windows and the windscreen.
```

- [ ] **Step 6: Commit and push**

```bash
git add game.js tests/test_bus_model.py tests/test_postauto.py CHANGELOG.md
git commit -m "feat(bus): seats inside the bus and every Postauto (#759)"
git push
```

- [ ] **Step 7: Visual check (foreground Playwright)** — with `?vehicle=bus`, screenshot the bus from the right side at window height and from the front through the windscreen; confirm seats are visible, none stands in a doorway, none pokes through the yellow flank, and the console is empty. Attach the screenshots to the PR.
