# Zürich PoC: a level road bed so the terrain bank no longer clips the car (#1877)

**Status: planned (2026-12-24).** Plan: `docs/superpowers/plans/2026-12-24-zuerich-road-bed.md`. Code read on `main` at 0dd53d52
(`poc/webgpu-zuerich/js/zuerich-roads.js`, `zuerich-geom.js`, `zuerich-body.js`, `zuerich-car.js`, `zuerich-patrol-checks.js`,
`zuerich-rail-bed.js`, `zuerich-portal-batter.js`, `zuerich-tiled-world.js`). The ten cells and their numbers are the issue's own
measurements; nothing was re-measured for this spec.

## Intent

#1864 rolled the car body to the ground's cross slope, and ten of fifteen cells still put a corner more than `THRESHOLDS.sinking`
(0.25 m) under the drawn ground. The car is not the problem any more: the terrain itself climbs across the carriageway. The 4 m
height grid (`data/tiles/*.zth`) carries the hillside's slope straight through a street, because nothing in the data models a road
bed.

## Cause (code-grounded)

- A road ribbon is lifted vertex by vertex onto the ground, `ground + ROAD_LIFT` (`zuerich-roads.js:26-34`), so it tilts with the
  hillside; nothing levels the ground under it.
- The car stands at the ground height under its centre and is rolled by the ground at +-`CROSS_REACH` (1 m) (`zuerich-car.js:81-100`,
  `zuerich-body.js:27`). A body is a rigid plane; the ground across it is two 4 m triangles with a diagonal, so where the bank
  bends across the car (cross slope 0.3 - 1.45 m per 2 m in the issue's table) one corner stays under it.
- `checkCarBody` (`zuerich-patrol-checks.js:809`) measures that against `view.heightAt` and is right to do so.

## Fix: bake a road bed, the way the rail bed is baked

#2503 solved the same shape of problem for rail (`zuerich-rail-bed.js`, header lines 1-6): a baked file `data/rail-bed.json` of grid
points `[x, z, y]`, written into a tile's heights on load by `gradeTile` (`zuerich-portal-batter.js:188`, called at
`zuerich-tiled-world.js:69`), so the drawn ground, the roads and the car all read the same heights. Do the same for streets.

- **Rule** (`js/zuerich-road-bed.js`, pure): for every drivable ground road, take the seat = the ground along its centre line,
  smoothed over a few 2 m samples. A grid point within `hold` of the centre line (half width + one grid step, so every triangle
  under the ribbon has all three corners on the strip) is set to the seat of its nearest road sample. Beyond `hold` the point
  follows a bank of `slope` m per m, raised on the low side and lowered on the high side, out to `reach`. The centre line keeps its
  height, so the ribbon and the car's `P.y` do not jump.
- **Left alone:** bridges and areas, undrivable classes (`UNDRIVABLE`, `zuerich-geom.js:23`), roads that own a cutting in
  `data/cuttings.json` (walls handle those), samples over a near-surface tube (`tubeOwnsGround`, `zuerich-cuttings.js:117`), and any
  grid point `data/rail-bed.json` already owns. A point that would move by more than `maxMove` is left as it is and the road is
  reported by the bake (a retaining wall is a cutting's job).
- **Bake** (`tools/road-bed.mjs` -> `data/road-bed.json`, format `RDB1`), reading the committed frame like `tools/rail-bed.mjs`. The
  cuttings bake keeps using `bakeHeightAt` (`tools/cuttings.mjs:74`), which does not read the road bed, so `cuttings.json` stays
  valid.
- **Load:** `createTiledWorld({ roadBed })` and `gradeTile(heights, portals, railBed, roadBed)`, applied after the rail bed.

## Patrol check

`roadCrossfall` ("Strasse hängt quer"): see the issue. It is the road-level measure; the car check `sinking` stays as the
end-to-end one. Both must be quiet at the ten cells after the bake.

## Non-goals

Walls, tunnels, bridges, the car body model, the 0.25 m threshold, a real-time road bed.

## Risks

- Buildings and trees near a street read `heightAt` at runtime, so they follow the new ground; a house standing inside the strip
  may sit a little off its old foot. The existing patrol kinds (`houseFloat` etc.) are the detector.
- The strip is wide (hold + bank). Where it would move ground more than `maxMove` the bake skips it and lists the road.
