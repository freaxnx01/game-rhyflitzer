# A nicer Super Cub cockpit: low cream panel, live gauges, skylight (#1866)

## Goal

The cockpit view (<kbd>C</kbd>, #1676) should look like sitting in a Piper Super Cub: a low cream instrument panel with four round gauges whose needles move, the yellow nose and the spinner ahead under the propeller, thin yellow frame tubes, a fabric cabin, and overhead a skylight through which the yellow wing roots and their ribs show. Lots of sky.

What is wrong today (tester screenshot 2026-12-11, near Obermumpf):

| Symptom | Cause (`cubshape.js` `COCKPIT`, `planemesh.js` `cockpit()`, `game.js` `planeEyeCamera`) |
|---|---|
| A black box over almost half the picture | the panel is `PAINT.prop` (0x2a2a2a) from y 0.90 to 1.56 (`cubshape.js:48`) with the eye at y 1.68 (`CUB_EYE`, `cubshape.js:34`): its top is only 12 cm under the eye line 1 m ahead, i.e. 6.5° below the horizon, which in a 62° view (`game.js:3032`) is the bottom 40% of the picture |
| A thick brown bar across the whole top | the wing box `wing: { x0: -0.1, x1: 0.5 }` (`cubshape.js:53`) is seen from 18 cm below; the camera's near plane of 0.5 m (`CAM_NEAR.out`, `game.js:5986`) cuts the part over the head, the rest spans 12°-36° above the horizon and is lit from below (dark) |
| Blind grey dials | two `PAINT.metal` discs, no needles (`cubshape.js:54`) |
| Loose yellow sticks | windshield posts and sills are bars with nothing between them: no walls, no floor, no cowling (the hull is hidden in this view, `showCockpit`) |
| A town label on the panel | the `VILLAGE_SIGNS` sprites draw with `depthTest: false` (`game.js:3023`), over everything. Not a cockpit bug, see Consequences |

Geometry rule used throughout: the horizon is the picture's centre in level flight; a point `dy` under the eye line at `dx` ahead sits at NDC y = -(dy/dx) / tan 31° = -(dy/dx) / 0.601. Bottom of the picture is -1, top +1.

## Assumptions

- **A1** [confirmed] "Tiefes Panel, viel Himmel": a low, narrow panel; through the windshield you see the nose, the propeller and the landscape. Answer quoted: "Tiefes Panel, viel Himmel".
- **A2** [confirmed] "Ja, mit Zeigern": 3-4 round gauges with moving needles (airspeed, altitude, rpm, compass if it fits), driven by live plane state. Answer quoted: "Ja, mit Zeigern". All four fit (panel width 0.76 m, four 14 cm dials).
- **A3** [confirmed] "Dachfenster mit gelbem Flügel": a transparent skylight showing the yellow wing and its ribs, with a thin window frame. Answer quoted: "Dachfenster mit gelbem Flügel".
- **A4** [confirmed] Process: Fable plans, the pipeline builds with Opus. Answer quoted: "Fable plans, the pipeline builds with Opus". The plan stays under 10k chars with `### Task N` headings.
- **A5** [high] `CUB_EYE` stays at (-0.35, 1.68, 0). The panel comes down (top y 1.38, 15° under the eye line → NDC -0.48, the bottom 26% of the picture) and the cockpit's own roof goes up: the cabin roof, skylight and wing roots sit at y 1.96 (`ROOF_LIFT` 0.10 over the exterior wing's underside at 1.86), 28 cm over the eye, so the windshield top rail is 18° up (NDC 0.55). The exterior is hidden in this view, so the lift is invisible; the struts' upper ends are lifted by the same 0.10 so they still meet the wing. Rejected: moving the eye down (the deck at x -0.35 is y 1.43, `SECTIONS` `cubshape.js:11`, and the sills at 1.42 would reach the eye); raising the eye (the cowl and the spinner would drop out of sight).
- **A6** [med] The camera near plane is **0.2 m in the cockpit view** (`CAM_NEAR.cockpit`), 0.5 everywhere else, set in `planeCamera` the way `footCamera` sets `CAM_NEAR.indoors` (`game.js:5988`). The roof is 28 cm over the eye: at 0.5 m everything overhead and beside the seat is cut away, and a drag-look up (#1700) shows a hole instead of the skylight frame; at 0.2 the whole cabin is drawn. Rejected: 0.5 (today's bar, no roof when looking up), 0.05 (depth precision over the 4.2 km far plane; indoors has no far scenery).
- **A7** [med] Gauge scales: airspeed 0-200 km/h over a 270° sweep (0 at 7 o'clock, 200 at 5 o'clock); altimeter one needle turn per 1000 m, metres above sea level via `altitudeAsl(s.y, REAL.hdr.base)` (`altitude.js:8`), metres above ground when there is no base; rpm 600 + 2000 × throttle on a 0-3000 scale over 270°; compass a needle that points north on a fixed card (bearing as `game.js:9681`). Rejected: a rotating compass card with letters (needs a text texture; a needle reads at 84 px).
- **A8** [high] No windshield pane: the view ahead stays untinted. Only the skylight gets a glass pane (tinted, 22% opaque) so it reads as a window. Rejected: a tinted windshield over the whole picture.
- **A9** [med] Colours (hex, sRGB): panel face cream `0xe6d9b4`; glareshield and floor matt black `0x2b2a26`; cabin fabric `0xcdb97a`; frame tubes, cowling and wing roots `PAINT.yellow` (0xf5c518); ribs `0xd9a90f`; spars and bezels `PAINT.metal`; dial faces `0x15161a`; ticks and needles `0xf4f4f0`, the compass needle `0xe0322d`; skylight glass `0x9fc3d6`. Rejected: a yellow panel (the gauges and the yellow frame would merge).
- **A10** [high] Build: one merged vertex-coloured mesh for everything opaque (the existing `painted`/`box`/`bar`/`merged` helpers), one glass mesh for the skylight pane, four needle meshes (unlit `MeshBasicMaterial`, one per gauge, rotated each plane step). With the propeller that is 7 draw calls in the cockpit view (today 2). Rejected: canvas textures for the dials (a new asset path, blurry at 84 px; the house style is procedural geometry).
- **A11** [high] The town labels over the panel are the `VILLAGE_SIGNS` sprites (`depthTest: false`, `game.js:3023`): out of scope here, recorded under Consequences.
- **A12** [high] No new strings, no new keys, no change to the look-around (#1700): `lookApply()` runs after `planeEyeCamera()` as today (`game.js:6645`).

## Design

Model frame as in `planemesh.js`: x forward, y up, z to the right; metres. The eye is `CUB_EYE = { x: -0.35, y: 1.68, z: 0 }` (unchanged). All numbers live in `COCKPIT` (`cubshape.js`, pure, node-tested); `planemesh.js` only turns them into geometry. `ROOF = CUB.wingY - WING.t / 2 + 0.10` = 1.96.

### The cabin (opaque mesh, vertex colours)

| Key | Shape | Colour |
|---|---|---|
| `panel` | box x 0.75..0.95, y 0.90..1.38, w 0.76; the face at x 0.75 looks at the pilot | cream 0xe6d9b4 |
| `coaming` (glareshield) | box x 0.55..1.00, y 1.38..1.42, w 0.80; its rear top edge (0.55, 1.42) is the highest point of the panel: NDC -0.48 | 0x2b2a26 |
| `cowl` (the nose deck, replaces the hidden hull) | box x 1.00..2.00; top y 1.42 at x 1.00 tapering to 1.36 at x 2.00, bottom y 0.98; w 0.76 at x 1.00 to 0.60 at x 2.00 (pull the front vertices in like `halfPanel`). The cowl end is at NDC -0.23; the spinner (`CUB.propX` 2.1, cone x 2.06..2.38, hub y 1.28, r 0.17) peeks over it, the propeller (r 0.95) sweeps from 10° below to 13° above the horizon | `PAINT.yellow` |
| `floor` | box x -1.00..0.75, y 0.88..0.90, w 0.76 | 0x2b2a26 |
| `walls` | two boxes x -1.00..0.75, y 0.90..1.42, z 0.37..0.39 and -0.39..-0.37 (fabric sides, seen when looking around) | 0xcdb97a |
| `bars` (r 0.025) | windshield posts [1.00, 1.42, ±0.38]→[0.50, ROOF, ±0.38]; top rail [0.50, ROOF, -0.38]→[0.50, ROOF, 0.38] (NDC 0.55); sills [0.95, 1.42, ±0.39]→[0.25, 1.42, ±0.39]; skylight side rails [0.50, ROOF, ±0.38]→[-0.70, ROOF, ±0.38]; rear rail [-0.70, ROOF, -0.38]→[-0.70, ROOF, 0.38] | `PAINT.yellow` |
| `spars` (r 0.03) | front [0.35, ROOF + 0.04, -0.42]→[0.35, ROOF + 0.04, 0.42] (NDC 0.76, inside the picture), rear the same at x -0.60 (seen when looking up) | `PAINT.metal` |
| `wing` roots | two boxes, x `WING.x0`..`WING.x1` (-1.1..0.5), y ROOF..ROOF + `WING.t` (1.96..2.14), z 0.40..2.90 and mirrored: the centre over the cabin is open, that is the skylight. In the upper corners of the picture (from 25° sideways out) | `PAINT.yellow` |
| `ribs` | per side, at \|z\| = 0.40, 0.70, 1.00, 1.30, 1.60, 1.90: box x -1.05..0.45, y ROOF - 0.014..ROOF, w 0.02 (a hair proud under the wing) | 0xd9a90f |
| `struts` | `wingStruts` cut at `STRUT_SHOWS_FROM` as today, the upper end lifted by 0.10 (`b[1] + 0.10`), r 0.035 | `PAINT.metal` |

### The skylight (glass mesh)

`skylight: { x0: -0.70, x1: 0.50, y: ROOF, w: 0.76 }` → a box 0.01 thick at y ROOF - 0.005..ROOF + 0.005. `MeshStandardMaterial({ color: 0x9fc3d6, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide, roughness: 0.15 })`. Through it: sky, the front spar, and at the sides the wing roots with their ribs. In the forward view the band from the top rail (NDC 0.55) to the top of the picture is skylight (it meets the top edge at x 0.12); a drag-look up shows the rest with the rear spar and rear rail.

### The gauges (on the panel face, x 0.75)

`gauges`: four entries `{ k, x: 0.75, y: 1.22, z, r: 0.07 }` with `k` / `z` = `airspeed` / -0.27, `altitude` / -0.09, `rpm` / 0.09, `compass` / 0.27 (centres at NDC -0.70, diameter 12% of the picture height, about 84 px at 720p). Each is, in the opaque mesh: a bezel disc r 0.08 (x 0.750..0.760, `PAINT.metal`), the face disc r 0.07 (x 0.744..0.756, 0x15161a), eight ticks (boxes 0.004 × 0.012 × 0.004, centred at radius 0.058, every 45°, 0xf4f4f0). The needle is its own mesh: a box 0.006 wide (z), 0.060 long (y, from the hub to the tip, pointing to 12 o'clock at rotation 0; translate the box by +0.030 in y before adding it so it pivots on the hub), 0.004 thick (x), positioned at (0.740, y, z), `MeshBasicMaterial` 0xf4f4f0 (compass 0xe0322d), stored on `group.userData.needles[k]`.

Pure mapping in `cubshape.js`, degrees clockwise from 12 o'clock as the pilot sees it (the pilot looks along +x with +z to the right, so a three.js `rotation.x` of +angle in radians turns +y toward +z, i.e. clockwise):

```js
export const GAUGE = { sweep: 270, vMax: 200, altPerTurn: 1000, rpmIdle: 600, rpmRange: 2000, rpmMax: 3000 };
// in: { v (m/s), altitude (m), throttle 0..1, th (rad, 0 = +x east) }; out: { airspeed, altitude, rpm, compass } in degrees
export function gaugeAngles({ v, altitude, throttle, th }) { ... }
```

- `airspeed = -135 + 270 × clamp(v × 3.6 / 200, 0, 1)`
- `altitude = 360 × (((altitude mod 1000) + 1000) mod 1000) / 1000`; a non-finite altitude reads 0
- `rpm = -135 + 270 × clamp((600 + 2000 × throttle) / 3000, 0, 1)`
- `compass = -bearing`, `bearing = (atan2(cos th, -sin th) × 180/π + 360) mod 360` (north 0, east 90, as `game.js:9681`); the needle points north: flying east it points to 9 o'clock, i.e. -90.

`planemesh.js` exports `tickCockpit(group, angles)`: sets `needles[k].rotation.x = angles[k] × π/180` for each gauge; a group without needles is a no-op. `game.js` calls it at the end of `stepPlaneMode` next to the propeller spin (`game.js:8908`) with `gaugeAngles({ v: s.v, altitude: altitudeAsl(s.y, REAL?.hdr.base) ?? heliAltitude(s.y, planeGround(s.x, s.z)).agl, throttle: s.throttle, th: s.th })` (`altitudeAsl`, `heliAltitude` and `REAL` already exist in `game.js`).

### Camera

`CAM_NEAR` gets `cockpit: 0.2`. `planeCamera` calls `setCameraNear(v.eye ? CAM_NEAR.cockpit : CAM_NEAR.out)` before branching; `endPlane` (`game.js:8880`) calls `setCameraNear(CAM_NEAR.out)`. Eye, look point and bank as today.

### Debug hooks

`window.__mm.plane()` gains `gauges`: the four needle angles in degrees read back from the meshes' `rotation.x` (`null` without a group). New `window.__mm.cockpitNdc()`: projects the glareshield's rear top edge (0.55, 1.42, 0), the windshield top rail (0.50, ROOF, 0) and the cowl end (2.00, 1.36, 0) from the plane group's local frame with `camera` and returns `{ panelTop, topRail, cowlEnd }` as NDC y, so a test can assert the layout without pixels. `__mm.cam().near` already exists.

### Expected picture (level flight, no look offset, 16:9)

From the bottom: cream panel with four black dials and white needles (bottom 26%), the black glareshield line, the yellow nose deck narrowing to the spinner just under the horizon, the propeller disc sweeping through the horizon, landscape and sky; the yellow top rail at NDC 0.55; above it the tinted skylight with the front spar crossing and the yellow wing roots with ribs in both upper corners. Struts outside the posts. Nothing closer than 0.2 m to the eye.

## Consequences

- The cockpit view draws 7 meshes instead of 2 (`drawCalls` in `test_c_cycles_the_plane_views...` changes from 2 to 7).
- Depth precision over far scenery is a little lower while in the cockpit view (near 0.2 instead of 0.5); the road decals keep their polygon offset. If shimmering shows at distance, 0.25 is the fallback with the geometry unchanged.
- The needles move every plane step even in the other views (four rotations, cheap); the meshes are hidden with the cabin.
- Discovery, not in scope: the village name sprites (`VILLAGE_SIGNS`, `depthTest: false`) still draw over the panel, as they draw over the car's dashboard. A separate issue if wanted.
- The altimeter reads above sea level in the Hochrhein world (base 284) and above ground in a world without a terrain base.

## Acceptance Criteria

- [ ] In the cockpit view the instrument panel is cream (`0xe6d9b4`) and occupies at most the bottom third of the picture: `__mm.cockpitNdc().panelTop < -0.35` in level flight with no look offset.
- [ ] The windshield top rail sits in the upper half: `0.4 < __mm.cockpitNdc().topRail < 0.75`; the cowl end sits just under the horizon: `-0.35 < cowlEnd < -0.1`.
- [ ] Four round gauges (airspeed, altitude, rpm, compass) with needles; `gaugeAngles` is pure and node-tested; the needle angles reported by `__mm.plane().gauges` change with speed and heading.
- [ ] Overhead: a tinted transparent skylight pane with thin frame rails, the spars and the yellow wing roots with ribs on both sides; the centre over the cabin (|z| < 0.38) holds no opaque box between x -0.70 and 0.50 (node-tested on `COCKPIT`).
- [ ] The nose cowl ends at x 2.00 under the spinner; the propeller stays visible.
- [ ] `camera.near` is 0.2 in the cockpit view and 0.5 in every other plane view and after leaving the plane.
- [ ] Node tests pass: `node --test tests/cubshape.test.mjs`; the targeted Playwright tests pass: `pytest tests/test_plane.py -k cockpit` in the foreground.
- [ ] `CHANGELOG.md` `[Unreleased]` entry, timestamped (`TZ=Europe/Zurich date '+%F %H:%M'`).
