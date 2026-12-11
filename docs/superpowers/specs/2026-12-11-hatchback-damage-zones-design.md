# Hatchback damage zones, popping hood, falling front bumper — design (#1386)

## Intent

Today a car has one damage value (`P.dmg`, 0–1, HUD plate) and one visible effect: the wreck at 100 %
(`wreck.js`, #105). A front hit looks like a side hit. This step adds **damage per zone** and **visible
damage before the wreck**, on the start car `hatchback` only. If it looks good, the other cars follow in
their own issues.

## Goals

- Every directional hit lands in one zone of the car: `front`, `rear`, `left`, `right`, each 0–1.
- `P.dmg`, the HUD plate and the wreck at 100 % stay exactly as they are; the zones run beside them.
- The hatchback shows front damage: the hood pops up, the front bumper hangs, then falls off as debris.
- Everything resets when `P.dmg` resets (wreck respawn, race start, repair gift, surprise repair, delivery start).

## Non-goals (follow-ups, listed in the PR)

Dents (morph targets or vertex dents), cracked glass, broken headlights, handling effects per zone,
multiplayer sync of zones and parts, the other cars.

## Constraints

- Buildless game, no new packages; pure logic in node-testable modules (`node --test tests/*.test.mjs`).
- `assets/hatchback.glb` keeps its contract (`tools/prepare-hatchback.mjs`, `tests/hatchback_asset.test.mjs`):
  one `body` node with one primitive per material, four `wheel_*` nodes, ≤ 8 materials, 15–25k triangles.
- Game code lives in `game.js` (AGENT-NOTES, #631).

## Approaches

1. **Split the glb in Blender** (what the issue suggests). The hatchback is *not* a Blender file: it is built
   by `tools/prepare-hatchback.mjs` (gltf-transform + meshopt) from a 17 MB Sketchfab original that is not in
   the repo. A Blender round trip would need that original, a Blender install in the pipeline, and a new
   glb contract. Rejected.
2. **Split the glb with a new gltf-transform step** (`hood`, `bumper_front` nodes in the file). Keeps the
   runtime simple, but the pipeline agent must install npm packages in a scratch dir and re-encode meshopt;
   the asset test and licence notes change. Workable, more moving parts.
3. **Carve the parts at load time** (chosen). When the hatchback model is loaded, `prepareGltfScene` splits the
   body's triangles by region boxes listed in `HATCHBACK.parts` into named groups `hood` and `bumper_front`
   (pivot at their hinge). The file stays untouched, the split is a pure, unit-tested function, and the region
   boxes are data next to the wheels. Cost: ~12k triangles scanned once per load, jagged part edges where a
   triangle straddles a box border (invisible at game distance; tunable by box).

## Design

### Zones (`carzones.js`, pure)

- `zoneOf(dirX, dirZ, th)`: world direction from the car towards the hit → `'front' | 'rear' | 'left' | 'right'`,
  `null` for a zero vector. Car frame as in `wreck.js`: forward `(cos th, sin th)`, right `(-sin th, cos th)`.
  The larger of |along| and |side| wins; a tie goes to front/rear.
- `emptyZones()`, `zoneDamage(zones, zone, amount)` (returns a new object, clamped to 1, `null` zone → unchanged).
- `partPose(zones, cfg = PARTS)` → `{ hood, bumper, tilt }`:
  - `hood`: 0 below `hoodFrom` (0.40 front), then `hoodMin` 4° rising linearly to `hoodMax` 22° at front 1.
  - `bumper`: `'on'` below `bumperHang` (0.25), `'hang'` from 0.25, `'off'` from `bumperOff` (0.75).
  - `tilt`: `±hangTilt` (14°) while hanging, the right end drops unless the left zone took more damage.

### Hit direction at the call sites (`game.js`)

- `crashHit(strength, dirX = 0, dirZ = 0)` → `hurt(impactDamage(...), zoneOf(dirX, dirZ, P.th))`.
- `hurt(amount, zone = null)` adds `amount` to `P.dmg` (as today) and the same amount to `P.zones[zone]`.
- Wall hit in `collide()`: the push normal `(wx, wz)` points from the obstacle to the car, so the hit is at
  `(-wx, -wz)`. Net bumps: own contact `(-hit.nx, -hit.nz)`, relayed hit `(-n.x, -n.z)`.
- Landing (`landHit`) and tip-over landing: no direction → total only, no zone.

### Reset

One helper `repairCar()` sets `P.dmg = 0`, `P.zones = emptyZones()` and restores the parts. Every existing
game-side `P.dmg = 0` write (repair gift, `startRace`, `applySurprise` repair, delivery start, `endWreck`)
calls it instead. Test-hook writes that save and restore `P.dmg` (`pushAt`, `spotBlocked`, `raceNow`) are left
alone. `R` without a wreck keeps the damage today (`test_r_without_a_wreck_keeps_the_damage`), so it keeps the
zones and the visible parts too.

A car change builds a fresh clone (`buildCar`); the new car is posed from the current zones on the next frame.
A bumper that is `'off'` on a car that has no debris of its own is simply hidden.

### Visible parts

- `HATCHBACK.parts` (in `hatchback.js`): per part the materials it takes, a region box in model metres, and for
  the hood a minimum up-facing normal so the inner wheel arches stay in the body.
- `carparts.js` (pure): `splitTriangles(positions, index, parts, materialName)` → `{ rest, <part>: [...] }`
  index arrays; a triangle goes to the first part whose material list holds the mesh's material, whose box holds
  its centroid, and (if `up` is set) whose face normal has `ny ≥ up`.
- `game.js` `carveParts(root, parts)` runs once in `prepareGltfScene` when `def.parts` exists: each body mesh
  keeps the rest, every part becomes a `THREE.Group` named after it under the model root, holding one mesh per
  material (geometry clone with the part's index, translated so the group's origin is its pivot, `sharedGeo`).
  Pivots come from the carved geometry: hood = `(min x, max y, 0)` (its rear edge at the windscreen — a popped
  hood lifts at the front, the hinges are at the back), bumper = its box centre, `halfWidth` = half its z size.
- `drawParts()` each frame (next to `drawWheels`): hood `rotation.z = pose.hood`; bumper `rotation.x = tilt`,
  `position.y = home.y - sin(|tilt|) * halfWidth` so the high end stays put.
- Bumper `'off'`: `scene.attach(bumper)`, debris state from a new pure `detachPart` in `wreck.js` (car velocity
  plus 1.5 m/s forward and 2 m/s up), stepped by the existing `stepDebris` without spin. It lies where it
  stops until `repairCar()` puts it back on the car.

### Test hooks

`__mm.damage()` gains `zones` and `parts: { hood, bumper, bumperOnCar, hoodTris, bumperTris }`.
`__mm.slideSim(x, z, th, vx, vz, secs)` steps the car with a velocity off its heading (for a side hit).

## Left to the builder

- Tune the two region boxes with a probe render so the hood is the hood panel and the bumper is the bumper
  cover (Paint + Trim, below the headlights). Numbers in the plan are first guesses from the accessor bounds.
- The crash positions and speeds in the Playwright test (start from `tests/test_wreck.py`'s island at x 1217.4).
