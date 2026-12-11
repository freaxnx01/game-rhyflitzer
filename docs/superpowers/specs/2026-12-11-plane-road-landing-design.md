# Super Cub: land and take off on roads and motorways (#1868)

## Goal

Today a touchdown only counts on the Schupfart strip (`onStrip`, `plane.js:97-101`); anywhere else
`touchdown()` returns `'crash'` (`plane.js:119-122`, called at `game.js:8897-8900`). The Super Cub
should also land on, and take off from, every road: the wider the road, the easier the touchdown.
Traffic, signs and bridges on the way damage the plane like they damage the car.

## Assumptions

- **A1** [confirmed] "Alle Strassen, je breiter desto einfacher": every road counts; the touchdown
  tolerance scales with road width; a motorway is easy, a narrow road needs precision. Schupfart
  stays valid.
- **A2** [confirmed] "Zusammenstoss gibt Schaden": traffic, signs and bridges damage the plane like
  the car.
- **A3** [high] "Every road" means every segment in the road grid (`hochrhein-roads.js:18`, each
  `{ r, i }` with `r.pts`, `r.w`, `r.layer`), except tunnel segments (`r.layer < 0`): the plane's
  ground is what a ray from the sky hits (`game.js:8842`), so it can never be on a tunnel road.
  Rejected: a class whitelist (motorway/primary only), which the confirmed answer rules out.
- **A4** [high] A road touchdown is judged on the segment nearest the plane: the plane's centre
  must lie on the pavement (`|cross| <= w / 2`) and its heading must be within `headTol(w)` of the
  segment's direction, either way along it. `headTol(w) = clamp(0.05 + 0.015 * w, 0.08, 0.35)` rad:
  a 4 m service road allows ~6°, a 5.5 m residential road ~7.5°, a 9 m main road ~11°, a 14 m
  motorway carriageway 15°. Rejected: a lateral-only test (a plane landing across a road would
  count). Width stats from `data/world_hochrhein.json`: motorway 14 m (62 ways), primary 9 m,
  secondary 8 m, residential 5.5 m, service 4 m.
- **A5** [high] A road that counts is passed to `touchdown()` as its existing `strip` argument; the
  sink, roll and pitch rules (`landed` / `hard` / `crash`) stay exactly as on the strip. A
  misaligned or off-pavement touchdown is a crash back to the stand, as off-strip is today
  (`game.js:8888`). Rejected: a new "rough landing" verdict.
- **A6** [high] Take-off needs no change: `stepGround` already rolls and lifts off anywhere on the
  ground (`plane.js:46-54`); once landed on a road the plane takes off from it.
- **A7** [med] The plane gets its own damage, `PLANE.dmg` (0..1), shown in the existing damage bar
  while boarded (`showDamage`, `game.js:9875`), reset whenever the plane is put on its stand
  (`planeToStand`, `game.js:8868`). At 1 the plane crashes back to the stand (`planeCrash`).
  Rejected: adding the plane's hits to the parked car's `P.dmg`, which would wreck a car nobody
  drove.
- **A8** [med] "Like the car": one hit deals `impactDamage(impactStrength(v), PLANE.mass)`
  (`wreck.js:21`, `impact.js:7`), the formula the car's wall and traffic hits use (`game.js:5035`,
  `6560`), with the plane's speed `v` as the closing speed and `mass: 1`. A hit plays
  `SFX.crash(strength)`. Repeat hits on the same obstacle wait `hitCooldown` (0.5 s).
- **A9** [med] Which hits damage and which still crash: on the ground every collider hit damages
  and stops the plane (today a hit above 8 m/s crashes, `game.js:8903-8905`). In the air, road
  obstacles damage: PostAuto buses (`o.postauto`, `postauto.js:363-364`), bridge parapets
  (`o.bridge` with a `y0`, solid from `y0` to `y0 + railTop` = 3 m) and solid street props (lamps,
  hydrants, newly tagged `o.prop` at `game.js:2289`); the plane keeps flying at half speed. Every
  other airborne hit (buildings, trees, terrain walls) still crashes as today. Rejected: damage for
  every airborne hit, which would turn flying into a house into a scrape.
- **A10** [high] "Signs" means what the car collides with: road signs are not solid for the car
  (only `PROP_SOLID` lamps and hydrants are, `game.js:2192`), so they are not solid for the plane
  either.
- **A11** [high] Traffic is the PostAuto buses (`POSTAUTO.colliders`): the plane cannot be boarded
  in a network session (`planeNear`, `game.js:8862`), so there are no network cars to meet.

## Design

### Pure rules (`plane.js`)

- `ROAD_LAND = { headBase: 0.05, headPerM: 0.015, headMin: 0.08, headMax: 0.35, reach: 2 }`
- `headTol(w, cfg)`: the heading tolerance for a road of width `w`.
- `onRoad(segs, x, z, th, cfg)`: the first segment in `segs` (road-grid entries) the plane may land
  on, or `null`; skips `r.layer < 0`.
- `planeHitBox(boxes, x, z, y, cfg)`: the first box hit, or `null`. Same footprint test as today;
  bridge boxes with a `y0` are solid between `y0` and `y0 + cfg.railTop`, without `y0` they stay
  ignored. `planeHits` becomes `!!planeHitBox(...)`.
- `hitOutcome(box, ground)`: `'damage'` on the ground, or in the air for `postauto` / `bridge` /
  `prop`; else `'crash'`.
- `hitDamage(v, cfg)`: `impactDamage(impactStrength(v), cfg.mass)`.
- `PLANE` gains `mass: 1, railTop: 3, hitCooldown: 0.5`.

### Wiring (`game.js`)

- Touchdown: `touchdown(s, onStrip(s.x, s.z) || !!onRoad(WV.roadSegmentsNear(s.x, s.z, ROAD_LAND.reach), s.x, s.z, s.th))`.
- Obstacles: `planeHitBox([...WV.collidersNear(...), ...POSTAUTO.colliders], ...)`; a `'crash'`
  outcome calls `planeCrash()`, a `'damage'` one adds `hitDamage` to `PLANE.dmg` (past the
  cooldown), plays the crash sound, puts the plane back to `prev.x/z` and sets `v` to 0 on the
  ground or halves it in the air; `PLANE.dmg >= 1` calls `planeCrash()`.
- `PLANE` gains `dmg: 0, hitT: 0`; `planeToStand` resets both. `showDamage` reads `PLANE.dmg` while
  `PLANE.on`. `window.__mm.plane()` reports `dmg`.
- Props: the lamp/hydrant collider at `game.js:2289` gets `prop: true`.

## Acceptance criteria

- A soft, aligned touchdown on a motorway carriageway lands (`last === 'landed'`).
- A soft touchdown on a motorway at 45° to it crashes back to the stand.
- On a 5.5 m road a touchdown 4 m off its centreline crashes; on the centreline, aligned, it lands.
- After a road landing, full throttle takes the plane off again.
- Schupfart strip landings behave as before.
- Hitting a bus, a bridge parapet or a lamp damages the plane (damage bar rises) instead of
  crashing outright; reaching 100 % crashes back to the stand.
- Flying into a building still crashes back to the stand.
- `node --test tests/plane.test.mjs` passes; `tests/test_plane_roads.py` passes.

## Consequences

- E after a road landing gets out into the car parked at Schupfart (`endPlane`, `game.js:8878-8884`)
  and the plane jumps back to its stand: there is no getting out on the road.
- Taxiing off the pavement after a road landing is allowed, as on the meadow at Schupfart.
- A ground hit with a house at speed no longer crashes; it damages and stops the plane.
- Two motorway carriageways side by side give a wider landing area than one 14 m way.
- Roads on bridges count if the sky-ground there is the deck; no extra deck check.
- The damage bar shows the plane's damage while boarded and the car's again after getting out.
- File overlap with #1867 (plane nitro): both change `plane.js` (the `PLANE` table) and
  `game.js` (`stepPlaneMode`, the `PLANE` state). Do not run them in the same wave.
