# A readable Super Cub at Schupfart (#1629): design

## Intent

Since #1430 the Super Cub look-alike stands on the apron at Flugplatz Schupfart, but on a 1280×720 screen it is hard
to read (screenshots 2026-12-09): after <kbd>J</kbd> the car faces it head-on from 10 m, so the plane sits dead centre
behind the hint toasts; in the plane the heli chase camera (16 m back, 6 m up) flattens it into a cream bar; and the
hangar row next to the stand gets the village wall texture with house windows, so it reads as a two-storey house.
This is a look-and-framing pass only: the plane becomes a classic yellow Cub with a black lightning stripe and real
proportions, gets its own close chase camera, <kbd>J</kbd> parks the car diagonally behind the left wingtip, and the
hangar gets a hall facade. Nothing about flying changes.

## Goals

- The plane reads as a Super Cub from the chase view and from the side: high wing with visible thickness, a fuselage
  with a real cross-section taper, cabin greenhouse, cowling, a tall rounded fin, tailplane, tailwheel gear, struts.
- Classic Cub yellow with a black lightning stripe along the fuselage; dark tyres against the grass.
- A plane chase camera about 10 m behind and 3 m up, looking just above the fuselage, growing a little with speed.
- The <kbd>J</kbd> landing puts the plane to the side of the frame, still within <kbd>E</kbd> reach.
- The hangar row (OSM w57688327) looks like a hall, same size and place.

## Non-goals

- No new plane features (no touch button, no cockpit view, no glider), no physics or `CUB` dimension changes.
- No logo, no Piper name, no registration letters (A1 of the #1430 spec, non-commercial rule).
- No change to the runway marks, the 36 Sisslerfeld industrial halls, the world pipeline or the world JSON.
- No hangar doors, no apron texture.

## Design

### 1. Colour and paint

| part | colour | hex |
|---|---|---|
| airframe (fuselage, wing, tailplane, fin) | Cub yellow | `0xf5c518` |
| lightning stripe (fuselage sides) | near-black (pure black would lose all shading) | `0x15161a` |
| glass | as today | `0x334452` |
| metal (struts, gear, spring) | as today | `0x9aa0a6` |
| tyres | darker than today's `0x1b1b1b` | `0x141414` |
| propeller | as today | `0x2a2a2a` |

The yellow and black live in the airframe's vertex colours (`vertexColors: true`), so the airframe stays one mesh and
one material. The old cream `0xf3ecd6`, the red cheat line and the red wingtips go.

### 2. Model (`cubshape.js` pure + `planemesh.js`)

Model frame as before: x forward, y up, z to the right wing, origin = the ground point under the main wheels. `CUB` in
`plane.js` is unchanged (span 10.7, wingY 1.95, mainY 1.2, mainR 0.4, tailX -4.8, tailY 0.28, tailR 0.1, propX 2.1,
propR 0.95; `groundPitch` 0.19 still equals `atan(0.92 / 4.8)`). Five meshes, one material each, `drawCalls <= 5`.

The shape numbers move into a new **pure** module `cubshape.js` (no three.js import, node-testable like `adventtree.js`);
`planemesh.js` turns them into geometry. Node tests cannot import three.js (no `node_modules`, the importmap is
browser-only: `tests/three_version.test.mjs:13`), which is why the look is asserted on the pure tables and the loft.

**Fuselage: a loft over cross-sections** `[x, y0, y1, hw]` (bottom, top, half-width), straight quads between
neighbouring sections, flat caps at both ends, flat normals:

| | x | y0 | y1 | hw | |
|---|---|---|---|---|---|
| S0 | 2.00 | 0.98 | 1.58 | 0.30 | cowling face (the propeller hub sits at `HUB_Y` 1.28, its middle) |
| S1 | 1.30 | 0.90 | 1.68 | 0.36 | firewall, cowling top |
| S2 | 0.90 | 0.88 | 1.40 | 0.38 | windshield foot; the sides stop at the sill, glass above |
| S3 | -0.30 | 0.86 | 1.40 | 0.38 | cabin rear sill |
| S4 | -1.00 | 0.86 | 1.78 | 0.38 | turtle deck start (under the rear window) |
| S5 | -2.50 | 1.00 | 1.66 | 0.27 | rear fuselage |
| S6 | -3.80 | 1.18 | 1.56 | 0.16 | fin root |
| S7 | -4.80 | 1.30 | 1.50 | 0.06 | tail post (the tailwheel spring hangs from (-4.55, 1.32) as today) |

**Lightning stripe** as knots `[x, lo, hi]` on both sides, linear between knots; the loft inserts a row at every
section x and every knot x and paints the side quads between `lo` and `hi` black, everything else yellow:
`[2.00, 1.18, 1.34]`, `[0.60, 1.18, 1.34]`, `[0.00, 0.98, 1.14]`, `[-4.80, 1.38, 1.46]`. So the stripe runs level along
the cowling, drops in one slanted step under the windshield (the "lightning"), then climbs and thins to the tail post.
It stays inside the section at every x (checked: 0.98–1.58 at the nose, 0.86–1.40 at x 0, 1.00–1.66 at -2.5,
1.30–1.50 at the tail).

**Wing:** chord 1.6 (x -1.1..0.5), thickness 0.18 (y wingY ± 0.09), span 10.7; the outer 0.8 m of each half taper the
chord to 1.0 (trailing edge pulled forward to x -0.5) for a rounded-tip read. Yellow, no tip colour.

**Tailplane:** planform root chord x -5.05..-3.95 at z 0, tip chord x -4.90..-4.10 at z ±1.60; y 1.46–1.52 (on the
deck, whose top is 1.50 at the tail post). Yellow.

**Fin and rudder:** one extruded outline, thickness 0.07, centred on z 0, yellow, side-view points (x, y):
(-3.75, 1.56) (-4.30, 2.30) (-4.60, 2.68) (-4.85, 2.74) (-5.05, 2.60) (-5.12, 2.15) (-5.08, 1.62) (-4.85, 1.50).
Top at y 2.74, 1.24 m over the deck (today 0.85). At rest (pitch 0.19) the top stands 1.77 m over the ground, just
under the wing's 1.95, like the real aeroplane.

**Glass (one mesh):** windshield box x 0.60..1.30, y 1.60–1.92, width 0.72, sheared so the top edge sits at x 0.60
and the bottom at x 1.30; cabin sides box x -1.0..0.9, y 1.40–1.88, width 0.80 (a hair wider than the 0.76 fuselage so
it shows). The sill at 1.40 makes the cabin a greenhouse, as on the Cub.

**Metal (one mesh), as today:** two wing struts per side from (0.3 | -0.6, 0.90, ±0.36) to (0.25 | -0.75, wingY-0.08,
±2.9), r 0.035; two gear legs per side to the main wheel at (0, 0.4, ±0.88), r 0.04; tailwheel spring (-4.55, 1.32) →
(-4.8, 1.02), r 0.03.

**Tyres (one mesh):** main wheels r 0.4, width 0.34 (was 0.30) at z ±0.9; tailwheel as today. **Propeller:** as today.

What makes it read: the stripe is a strong graphic along the whole side; the loft gives a nose that is visibly
narrower than the cabin and a tail that comes to a post; the fin is tall and rounded; the wing has thickness and a tip
shape; the tyres are dark against grass and yellow.

### 3. Plane chase camera

`PLANE_CAM` in `plane.js`, passed as `cfg` to the existing `heliChaseFrom` / `heliChaseStep` (`heli.js:92/97`), which
already take `cfg = HELI`; no new camera code:

```js
export const PLANE_CAM = { camDist: 10, camH: 3, camAhead: 4, camUp: 2.2, camRate: 8.5, camSpeedRate: 3 };
```

- 10 m behind the main wheels, 3 m up; the look point 4 m ahead and 2.2 m up, just over the wing (`wingY` 1.95 +
  0.09), so the horizon stays in the upper half and the plane sits in the lower middle.
- `camH` is 3, not the issue's 2.8: `planeCamera` keeps its ground clamp `groundH + 3` (`game.js:6258`), which would
  lift 2.8 to 3 on flat ground anyway; 3 keeps the camera off the clamp at the stand.
- The distance still grows with speed via `chaseGoal`: `10 · (1 + min(0.25, v · 0.01)) + v · 0.1` → 17.5 m at 50 m/s
  (the heli: 16 → 24 at 40 m/s).
- `camRate` / `camSpeedRate` as the heli's. `planeCamera` only changes its two calls to pass `PLANE_CAM`; `PLANE.cam`
  resets as before, so boarding still glides from the car camera.
- At 10 m the rudder (x -5.1) is 4.9 m from the camera and the fin 1.2 m tall: the tail is the readable foreground of
  the chase view, 0.07 m thin on the centre line, so it hides nothing.

### 4. <kbd>J</kbd> arrival: behind the left wingtip

Plane frame at the stand: heading `th` -1.8464 → forward (-0.272, -0.962) (north, a little west), right wing
(0.962, -0.272), left wing (-0.962, 0.272), left wingtip at (-1117.15, 4677.46), tailwheel at (-1110.69, 4680.62).
"Left" is the pilot's left (model +z is the right wing, `drawPlane` turns the group by `-th`).

The car lands **7.0 m behind and 7.5 m left** of the stand and looks at a point **20 m ahead of the plane** on its
heading, so the car stands roughly parallel to the plane, toed in 15.5° towards it:

```js
jump: [-1117.3, 4684.8], look: [-1117.4, 4656.8]   // landmarks.js:37, draw stays [-1014.6, 4716.9]
```

- Distance to the stand 10.26 m: inside `inRunwayKeep`'s 12 m (`plane.js` `KEEP_STAND`, so `jumpTo` lands right
  there instead of snapping to a road, `game.js:4884`), inside `reachCar` 12 (`planeNear`), and
  `tests/test_jump.py:552` "< 12 m" still holds.
- 7.3 m from the left wingtip, 7.8 m from the tailwheel; 5.1 m from the hangar face (the stand is 12.0 m from it;
  the car points away from the hangar, so its rear is about 2.8 m clear).
- Framing: car heading -1.5755; from the car camera (6.9 m behind the car, `game.js:3378`) the plane centre is 19.9°
  right of the axis; at 62° vertical fov on 16:9 the horizontal half-angle is 47°, so the plane sits in the right third,
  its left wingtip near the centre, and the top-centre toasts (`#tc`) no longer cover it.

### 5. Hangar: a hall facade by OSM id

The hangar is OSM w57688327 in `data/world_hochrhein.json` (`h 5.1, roof flat, palette village, modern true,
rect [-1103.56, 4697.28, 99.04, 21.58, -0.2904], hsrc dsm`): height and place are measured and right. It draws in
`osmBuildingDraw`'s flat branch (`game.js:1568–1574`), which picks `'hallBand'` for industrial, `'hall'` with tile
`[8, wallH]` for village buildings over 8 m and `'wall'` (plaster with house windows, tile `[4, 3]`) for the rest, so
the 5.1 m hangar gets two rows of house windows.

**Mechanism: a game-side rule by id in the pure `facadetiles.js`** (already the module that classifies buildings by
id-stable rules; game.js imports it at line 24):

```js
export const HALL_IDS = new Set([57688327]);   // #1629: the Schupfart hangar row, a hall under 8 m
export function flatWallRole(b) { return b.palette === 'industrial' ? 'hallBand' : Math.max(b.h, 3) > 8 || HALL_IDS.has(b.id) ? 'hall' : 'wall'; }
export function flatWallTile(role, wallH) { return role === 'hall' ? [8, wallH] : [4, 3]; }
```

`game.js:1574` becomes `const role = flatWallRole(b); extrudeFootprint(b.ring, base, wallH, b.fc ? col(b.fc) : wc,
role, <roof colour as today>, flatWallTile(role, wallH));` — every other building gets exactly today's role and tile.

- `TEX.hall` (`game.js:248`) is grey vertical cladding with a dark plinth and one window strip; at `[8, wallH]` the
  strip sits once at about 3.8–4.3 m, so the hangar reads as a single-storey hall. The branch's one `rr()` draw
  (`PLASTER` tint, `game.js:1569`) is untouched, so no later building changes colour; the tint over the grey cladding
  is what the >8 m village halls already get.
- Rejected: `palette: 'industrial'` in the JSON. Same `rr()` count (one draw per branch), zero code, but `'hallBand'`
  at tile `[4, 3]` is the DSM look with a strip-window row and blue band every 3 m: two rows on 5.1 m, a small office,
  not a hangar. It would also be lost at the next pipeline rebuild unless `pipeline/anchors.json` `areas.industrial`
  listed the way too, and `facadeType` would turn `'industrial'`, pulling in industrial photo tiles later.
- Rejected: a new JSON field (`hall: true`) — needs the pipeline to emit it; the world file is one minified line.
- Era: `modern: true` is already in the JSON (`pipeline/era_1952.py` ran at build time; its industrial clause is
  irrelevant here), so the hangar stays hidden in 1952 as before. `facadeType` still says `'low'` for it; should
  `'low'` photo tiles arrive (#1396), the tile path at `game.js:1573` would win over `flatWallRole` — noted as a
  consequence, not handled now.

## Assumptions

- **A1** [high] Only the look changes: `CUB`, `PLANE`, wheel contact points, `groundPitch` and the flight model stay.
  Evidence: issue decisions; `tests/plane.test.mjs:159` asserts the rest attitude from `CUB`.
- **A2** [high] Yellow `0xf5c518`, stripe `0x15161a`, both as vertex colours of the one airframe mesh; five meshes.
  Evidence: `planemesh.js:12` `painted()`, `tests/test_plane.py` `drawCalls <= 5`.
- **A3** [med] The shape tables and the fuselage loft live in a new pure `cubshape.js` so node can assert them; node
  cannot import three.js. Rejected: Playwright-only checks (minutes per TDD cycle). Evidence: `package.json` (no deps),
  `tests/adventtree.test.mjs:2` (pure-geometry precedent), `tests/three_version.test.mjs:13`.
- **A4** [med] The stripe is painted into the loft's side quads by inserting rows at the knot heights, not as
  separate boxes (no z-fighting, follows the taper). Evidence: `planemesh.js:24` `taper()` already edits vertices.
- **A5** [med] `camH` 3 instead of 2.8 because of the +3 ground clamp. Evidence: `game.js:6258`.
- **A6** [high] The plane camera is a config object for `heliChaseFrom/heliChaseStep`, no new camera code.
  Evidence: `heli.js:86–101` (`chaseGoal(th, speed, cfg)` reads only `cfg.cam*`).
- **A7** [med] J point 7 m back / 7.5 m left, look 20 m ahead of the plane; 10.26 m from the stand keeps every 12 m
  rule. Rejected: looking straight at the plane (centres it again), parking abeam the wingtip (inside the wing's
  footprint or outside 12 m). Evidence: `game.js:4884` (`inRunwayKeep(p.j)`), `plane.js` `KEEP_STAND`, `reachCar`.
- **A8** [med] The hangar rule lives in `facadetiles.js` by OSM id. Rejected: JSON palette flip (DSM two-row look,
  lost on rebuild), new JSON field. Evidence: `game.js:1568–1574`, `game.js:248–250` (`TEX.hall`/`TEX.hallBand`),
  `pipeline/world_buildings.py:195` (palette from `areas.industrial` only).
- **A9** [high] Both flat-branch palettes draw exactly one `rr()`, and the rule does not touch that line, so no seeded
  colour shifts. Evidence: `game.js:1569`.
- **A10** [low] The wider tyres (0.34) and darker rubber are enough contrast; no hub colour (would need a sixth
  material). Evidence: `planemesh.js:95` (one tyre material).

## Consequences

- New `cubshape.js` (pure tables + loft) and `tests/cubshape.test.mjs`; `planemesh.js` rebuilt around it.
- `plane.js` gains `PLANE_CAM`; `game.js` `planeCamera` passes it (import name `PLANE_CAM`, grep first).
- `landmarks.js:37` new `jump`/`look`; `tests/landmarks.test.mjs:317` and a tighter landing check in
  `tests/test_plane.py` change on purpose; `tests/test_jump.py:552` stays.
- `facadetiles.js` gains `HALL_IDS`, `flatWallRole`, `flatWallTile`; `game.js:24` import and `:1574` call change.
- Follow-ups to file, not done here: hangar doors on the apron face, `'low'` photo tiles vs `HALL_IDS`, a hub cap
  colour if the wheels still read flat.
