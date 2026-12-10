# Cable car: the ropes end in a sheave at the top station (#1684)

## Problem

In the future mode (#582) the Seilbahn Sisslerfeld's two steel ropes on the German bank "lead into nothing". The issue
asks: is the top station missing, or do the rope meshes run past the last support?

## Finding (measured, 2026-12-10)

Neither. Headless Chromium, `?mode=future`, `window.__mm.cablecar()` and `terrainAt()`:

- `cablecar()` reports `visible: true`, `stations: 2`, `towers: 2`, `solidsOn: 4`. The top hall is built.
- `stationSpots()` puts the top hall's centre at `(1046, -728)`: the hall covers z -712 (open south front) to -744
  (open north end), 13 m wide, 13 m high. Terrain there is 12.34 m (support `g` = 12.3): the hall stands on the ground.
- The rope does not overshoot. `ropeAt(1)` returns exactly `TOP` (z -726, y 16.9); `rope()` in `cablecarmesh.js` samples
  `i / 240` for `i = 0..240`, and a Catmull-Rom curve through those points stays on the last point.
- At the hall's south front (z -712) the rope is about 22.9 m high, under the roof slab (underside 24.5 m), so the rope
  does enter the hall.

So the cause is the **top station's interior**. The two ropes end in mid-air 14 m inside the hall at z -726 and nothing
holds them: there is no sheave (bull wheel), no anchor. The hall is open at both ends with 55 % transparent glass
walls, so a player on the German bank looks through 18 m of empty hall (z -726..-744) past two rope ends that stop
for no reason. A screenshot could not be taken: swiftshader timed out on `page.screenshot` in the world with terrain.
The numbers above carry the diagnosis; the implementer confirms visually on the GPU browser (see AC 5).

## Design

Both ropes loop round a horizontal **bull wheel** in the top hall, the way a real gondola terminal turns the haul rope.

- The two ropes run `gauge` = 5.4 m apart (offset +-2.7 m from the line). A wheel of radius `gauge / 2` centred on the
  line at the top support has its two tangent points exactly at the rope ends `(top.x +- 2.7 across, top.z)`, so each
  rope ends on the wheel's rim and the wheel's far half (north of the top support) is where the rope wraps round.
- Wheel: a flat steel cylinder (radius 2.7 m, 0.5 m thick) at the rope height `top.y`, plus a dark rim ring so it reads
  as a wheel from a distance, on a steel pillar down to the hall floor. Pure numbers (`centre`, `radius`) come from a
  new function in `cablecar.js`, so a node test pins them; the mesh code only draws them.
- The hall, ropes, cabins, solids and the ride are unchanged. The wheel stands inside the existing hall solid.

## Out of scope (discoveries, not tasks)

- The valley end: the rope starts at z -182 near the valley hall's open south front and has the same "rope just starts"
  look. Park it; do the top first.
- Scenery cabins jump from the up rope to the down rope at the top; they could follow the wheel's arc. Not asked.

## Assumptions

- **A1** [high] The top hall is present and visible; only its interior lacks a rope terminus. Rejected: a missing hall.
  `cablecarmesh.js:82` builds both halls, `cablecarmesh.js:21-25` places the top one around
  the support, and the browser measurement above shows `stations: 2`, terrain 12.34 m under it.
- **A2** [high] The rope mesh does not run past the last support. Rejected: an overshoot. `cablecar.js:65-75`
  (`ropeAt(1)` is `TOP`) and `cablecarmesh.js:51-53` (sampling stops at `i = 240`).
- **A3** [med] A wheel is the right terminus (rejected: a back wall or an anchor block only). The issue asks for "a visible
  top station sheave", and a bull wheel between the two ropes is geometrically exact for a 5.4 m gauge.
- **A4** [high] Do not touch the valley end in this change. Rejected: symmetric wheel in the valley hall; the issue says
  German side only and the boarding cabin sits at the valley rope start.

## Consequences

- One more mesh group per build in `FUTURE.group`; negligible draw cost (two cylinders, one pillar).
- Anyone looking down the top hall from the south now sees the wheel at the end of the ropes.

## Acceptance criteria

See the issue body.
