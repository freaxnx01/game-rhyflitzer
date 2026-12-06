# The de Havilland Venom at Flugplatz Schupfart (#1419) — design

## Intent

Playtest 2026-12-06: the old Swiss Air Force jet that stands on a display mount beside the restaurant Airpick at
Flugplatz Schupfart (LSZI) should stand in the game too. It is a **de Havilland DH-112 Venom, J-1648**, with a shark
mouth, on three posts. The player sees it from the Staffelweg and from the car park, and cannot drive through it.

## References (link only)

- Restaurant Airpick start page, sunset photo of the jet: <https://www.airpick.ch/>
- Google Maps aerial and Street View at 47.508329, 7.953254 (2017) and 47.508341, 7.952968 (2014)
- swisstopo SWISSIMAGE orthophoto (WMS `ch.swisstopo.swissimage`), used for the measurement below

**None of these images may be copied into the repo.** The photos belong to the restaurant and to Google. The model is
built from numbers and three.js primitives; its decals are drawn on a canvas at runtime.

## Measurements (2026-12-06)

**Position and heading, from SWISSIMAGE.** A 25 m crop at 40 px/m, centred on LV95 E 2638763.8 / N 1262084.6 (world
origin E 2639781.3458 / N 1266787.0805, `data/world_hochrhein.json` `origin`; game x = E − E0, z = N0 − N,
`pipeline/geo.py:3`):

| What | Pixel | Game |
|---|---|---|
| Nose tip | (505, 580) | z 4704.5 |
| Rear edge of the tailplane | (490, 210) | z 4695.2 |
| Wing tips (tip tanks) | x 255 and 740 | 12.1 m apart |
| Middle of the airframe | (498, 395) | **(−1017.6, 4699.9)** |

- The nose points **south** (+z). The axis leans 2° to the east in the image, which is inside the relief error of an
  orthophoto, so the heading is due south.
- Measured span 12.1 m and length 9.25 m; the type's real size is span 12.7 m, length 9.7 m. The model uses the real size.
- The issue's estimate (−1020, 4705) ±15 m is confirmed; the jet is 5 m further north.

**The site in the world file** (`data/world_hochrhein.json`):

| Feature | Id | Where |
|---|---|---|
| Restaurant | building 57688331, `modern` | rect centre (−1027.65, 4664.27), 28.6 × 18.4 m |
| Long hangar | building 57688327, `modern` | rect centre (−1103.56, 4697.28), 99 × 21.6 m |
| Car park | parking 193882524, 25 bays | south-west edge from (−1029.3, 4694.9) to (−1004.0, 4686.3) |
| Staffelweg | road 49288420, 5.5 m wide | (−1014.6, 4716.9) → (−1012.8, 4709.7) → (−1006.4, 4698.3) → (−995.3, 4690.6) |
| Road from the south-east | road 26009140 | ends at the junction (−1014.6, 4716.9) |

- The lawn is not inside any field polygon (nearest: cereal 10.4 m, pasture 13.2 m), so the ground is plain grass.
- The game's Staffelweg runs about 2.2 m west of the real road edge at the jet's east wing tip (real edge x −1008.3,
  game edge x −1010.5). At the measured position the wing-tip box would end 1.1 m from the asphalt.
- The service road that passes west of the jet in reality (Street View 2014) is not in the world file.

**Chosen position: (−1020, 4700), nose south.** That is the measured middle moved 2.4 m west, which keeps 2.0 m of grass
between the east wing tip and the game's Staffelweg (real gap: 3.2 m) and 2.6 m between the tail and the car park.

**From the restaurant photo:** dark grey airframe; clear canopy; red shark mouth with white teeth along the lower nose;
light registration **J-1648** on the boom with a yellow band in front of it; a red square with a white cross on the fin;
a white cross on a red disc **under** the wing; yellow pylon stubs under the wing; red nose cap on the tip tank; a red
point on the boom fairing under the wing root. The mount: an angled light blue-grey post with a V cradle under the nose
wheel, and straight tapered posts with a funnel top that the **main wheels sit in**; each post on a pile of white stones.

## Relation to #1417 (random checkpoint targets)

The #1417 plan (`docs/superpowers/plans/2026-12-06-random-checkpoint-targets.md`, on `main`) gives the landmark
`Flugplatz Schupfart` a `jump: [-1014.6, 4716.9]`, the end of road 26009140 where the Staffelweg starts. J and the random
course draw then put a car there, 17.7 m from the jet's middle.

| From the jump spot (−1014.6, 4716.9) to | Distance |
|---|---|
| Nearest corner of the body box (−1018.15, 4704.85) | 12.6 m |
| Nearest corner of the wing box (−1013.65, 4701.6) | 15.3 m |
| Info plaque (−1020, 4706.4), no collider | 11.8 m |
| Nose post foot (−1020, 4702.9) | 15.0 m |

- No box and no post touches the jump spot or either road: every box corner is at least 4.7 m from the Staffelweg's
  axis (asphalt half width 2.75 m), and the road from the south-east ends at the jump spot itself.
- A checkpoint there keeps trees off within 9 m (`free`, `game.js:1328`); the jet is outside that ring.
- **No landing order and no offset is needed.** The two issues share no code file: #1417 edits `courses.js` and
  `landmarks.js`, this one `game.js` and two new modules. Both add a line to `CHANGELOG.md`.
- `tests/venom.test.mjs` pins the 10 m clearance to the jump spot, so a later move of the jet cannot break it unseen.

## Design

Two new modules, the pattern of `manneken.js` / `mannekenmesh.js` (`manneken.js:1-4`) and `shuttle.js` / `shuttlemesh.js`:

- **`venom.js`** — pure numbers, no three.js, no DOM: the `VENOM` constant, the wing outline, the pod profile, the
  collider boxes, the mount posts and the decal atlas layout. Unit-tested with `node --test tests/venom.test.mjs`.
- **`venommesh.js`** — `buildVenom(cfg)` returns a `THREE.Group` in the jet's own frame. Two meshes: the airframe and
  mount as **one merged vertex-coloured mesh** (the fries pattern, `mannekenmesh.js:2`), and all decals as **one merged
  mesh on one canvas atlas**. Two draw calls, one texture, at most 4000 triangles.
- **`game.js`** — `venomBuild()` stands the group on `terrainH` at `VENOM.at`, turns it by `rotation.y = -VENOM.rot`,
  adds it to `ERA.group`, and registers the two boxes with `addOBB` while `ERA_COLLECT` is true. Called from the landmark
  block (`game.js:2696`) when the `flugplatzSchupfart` anchor exists. `window.__mm.venom()` is the debug hook.

### The jet's own frame

+x points to the nose, y is up from the grass, z is across the span. The origin is the middle of the airframe's length,
on the ground. `rot = π/2` turns +x to world +z (south), the convention of `foodTruck` (`game.js:1830`).

### Parts

| Part | Shape | Numbers (m) |
|---|---|---|
| Pod | lathe along x, scaled to 1.3 wide × 1.4 high | x −0.6 … 4.85, belly at y 2.0, profile `podRadius` |
| Canopy | half ellipsoid, pale glass colour | centre x 2.3, 1.7 long, 0.75 wide, 0.5 high |
| Wing | extruded outline, 0.2 thick, at y 2.75 | root chord x −1.3 … 1.6, tip chord x −1.3 … 0.1 at z ±5.85 (16° sweep) |
| Tip tanks | capsule, r 0.28, red front cap 0.45 | z ±6.07, x −1.9 … 0.9 |
| Booms | tapered cylinder, r 0.30 → 0.16, red front cap 0.3 | z ±1.5, y 2.65, x 1.9 … −4.5 |
| Yellow band | ring round each boom, 0.3 wide | x −2.0 |
| Fins | thin box, 1.1 chord | on each boom at x −4.2, y 2.6 … 3.4 |
| Tailplane | thin box, 0.95 chord, 3.7 span | x −4.3, y 3.05 |
| Wing fences | yellow thin box, 1.2 long, 0.12 high | upper wing at z ±3.6 |
| Pylon stubs | yellow box 0.35 × 0.2 × 0.12 | under the wing at z ±3.0 and ±4.2 |
| Nose gear | strut and wheel r 0.22 | x 3.5, wheel bottom at y 1.45 |
| Main gear | strut and wheel r 0.30 | x −0.2, z ±1.7, wheel bottom at y 1.45 |
| Nose post | angled tapered post with a V cradle | foot (2.9, 0), head (3.5, 1.45) |
| Wing posts | straight tapered post with a funnel top (r 0.45, 0.4 high) | x −0.2, z ±1.7, funnel rim at y 1.75 |
| Stone piles | flattened flat-shaded icosahedron, r 0.9, 0.35 high, off-white | one under each post |
| Info plaque | post 0.9 high, plate 0.6 × 0.42 tilted back 35° | x 6.4, in front of the nose |

Every foot is sunk 0.3 m so nothing floats on a slope (`game.js:2903`, the paddock posts).

Colours: airframe `#4b4f47`, canopy `#a9c4d2`, red `#c8302a`, yellow `#f2c200`, mount `#a9b7c6`, stones `#ecebe6`,
tyres `#1c1c1c`.

### Decals (one 1024 × 512 canvas, drawn at runtime)

| Tile | Pixel rect | Where it goes |
|---|---|---|
| `roundel` | 0, 0, 256, 256 | white cross on a red disc: each wing, top and underside, at z ±4.0 (4 quads, 1.1 m) |
| `fin` | 256, 0, 256, 256 | red square with a white cross: outer side of each fin (2 quads, 0.5 m) |
| `reg` | 512, 0, 512, 128 | white `J-1648`: outer side of each boom at x −2.9 (2 quads, 1.3 × 0.3 m) |
| `n48` | 512, 128, 128, 128 | small red panel with `48`: each side of the pod by the nose gear (2 quads, 0.25 m) |
| `plaque` | 640, 128, 384, 128 | white plate, dark text `De Havilland DH-112 Venom` / `J-1648` |
| `shark` | 0, 256, 1024, 256 | red mouth, two rows of white teeth: each side of the lower nose |

- The shark mouth is not a flat quad: it is a lathe shell of the pod's own profile, 1 cm proud, over x 2.9 … 4.75 and
  the lower side of the nose (10° to 75° below the horizontal), one per side, mirrored so the teeth point forward on both.
- The material uses `alphaTest: 0.5` (no blending, no sorting). Flat quads sit 1 cm off their surface.
- The text is a proper name, the same in `de` and `en`: no entry in `strings.js`.

### Colliders

Two boxes, solid from the ground to the fin tops (base + 3.4 m), registered with `addOBB` so they are car, walker,
helicopter-floor and camera solids like any building (`game.js:1309-1312`):

| Box | Own frame | World |
|---|---|---|
| Body: pod, booms, tail | centre (0, 0), 9.7 long × 3.7 across | centre (−1020, 4700) |
| Wing with tip tanks | centre (−0.15, 0), 3.5 long × 12.7 across | centre (−1020, 4699.85) |

The plaque has no collider. Nothing is knockable.

### 1952

The airfield's buildings are `modern` in the world file, so the airfield is not there in 1952. The jet goes with them:
the group is a child of `ERA.group` and the boxes are filed by `pushOBB` under `ERA_COLLECT` (`game.js:1310`), which is
exactly what `toggleEra` switches (`game.js:8516`).

## Acceptance criteria

1. In today's Hochrhein world the jet stands at game (−1020, 4700) on the lawn between the Airpick car park and the
   Staffelweg, nose pointing south.
2. It reads as the Venom: one pod with a canopy, two tail booms with fins and a tailplane between them, swept wing with
   tip tanks, dark olive-grey.
3. It carries the shark mouth on both sides of the nose, `J-1648` with a yellow band on both booms, the Swiss cross
   roundel on both wings (top and underside) and on both fins, yellow wing fences, red caps on the tip tanks and the booms.
4. It stands on its display mount: three light blue-grey posts, each on a pile of white stones; the nose post is angled
   with a cradle, the two wing posts are straight with a funnel top; the pod's underside is 2.0 m above the grass.
5. A small slanted info plaque on a post stands in front of the nose.
6. The jet is a fixed solid: a car driven at it is stopped, nothing moves or falls, and no tree stands in it.
7. In 1952 (Ctrl+Y) the jet is not shown and not solid; back in today it is both again.
8. No model file, no third-party image and no new credit: the jet is code, its decals are drawn on a canvas.
9. Cost: at most 4000 triangles, two draw calls, one texture.
10. `node --test tests/venom.test.mjs` and `tests/test_venom.py` pass; the page loads with an empty console.
11. `CHANGELOG.md` has a timestamped entry under `[Unreleased]`.

## Assumptions

- **A1** [confirmed] How the model is made and what it can do. Answer: "Im Code gebaut, fest": built procedurally in
  code like the Vasa (#421) or the Shuttle (#811), with shark mouth, J-1648 and the display mount; a fixed solid the car
  collides with. No third-party model, so no licence question. Not knockable.
- **A2** [high] Position (−1020, 4700), nose due south. Rejected: the issue's estimate (−1020, 4705) and the raw
  measurement (−1017.6, 4699.9). SWISSIMAGE shows the airframe's middle at (−1017.6, 4699.9); the game's Staffelweg
  (road 49288420 in `data/world_hochrhein.json`) runs 2.2 m west of the real road edge there, so the jet moves 2.4 m
  west to keep the grass strip.
- **A3** [high] The jet is hidden and not solid in 1952. Rejected: always shown. Buildings 57688327 and 57688331 at the
  airfield are `modern` in the world file, and `toggleEra` already hides modern things (`game.js:8516`).
- **A4** [med] The colliders are two boxes that are solid from the ground up, so the car cannot drive under the wings
  or the pod, although both are 2 m and more above the grass. Rejected: colliders only for the three posts. A solid has
  a top but no underside (`game.js:1309-1312`), and the confirmed answer says "a fixed solid the car collides with".
- **A5** [med] The registration is white. Rejected: black, as the issue comment says. The restaurant's photo shows light
  letters on the dark boom, and black letters would not be readable on `#4b4f47`.
- **A6** [med] The jet gets no entry of its own in the J dialog. Rejected: a new landmark `Venom J-1648` under
  Schupfart. The issue asks for the model only; a new entry changes the counts in `tests/landmarks.test.mjs:72` and
  `tests/test_jump.py:39,549`. Today J → "Flugplatz Schupfart" (`landmarks.js:36`) lands about 210 m from the jet; once
  #1417 has landed it lands 12 m in front of the nose, which makes an own entry unnecessary.
- **A7** [med] The plaque shows `De Havilland DH-112 Venom` and `J-1648`. Rejected: the real plaque's wording (not
  readable in any reference) and an empty plate. The text is the same in both languages.
- **A8** [high] Each post stands on its own pile of white stones; there is no gravel bed. Rejected: the gravel bed of
  the first issue comment. The second comment and the restaurant's photo both show separate piles on grass.
- **A9** [high] The main gear is down and its wheels sit in the funnels of the wing posts. Rejected: gear retracted, as
  the first comment guessed ("retracted or hidden by the pylons"). The restaurant's photo shows the wheel in the funnel.
- **A10** [high] Heights: pod underside 2.0 m, wing plane 2.75 m, fin tops 3.4 m. Rejected: wing at 3.0 m. The
  comment gives "about 2 m" and "about 3 m"; on a level mid-wing airframe with a 1.4 m deep pod both cannot hold, so the
  2 m figure is kept and the wing follows from the type's proportions.
- **A11** [high] The model uses the type's real size (span 12.7 m, length 9.7 m). Rejected: the orthophoto's 12.1 m and
  9.25 m, which are short by the image's own lean and blur.
- **A12** [high] The two boxes go through `addOBB`, so the minimap draws them like a building. Rejected: `addSolid`
  without a minimap box. `foodTruck` does the same (`game.js:1841`), and `__mm.era().pastModernBoxes` and
  `__mm.mapBoxes()` stay equal (`game.js:5656`, `tests/test_era_toggle.py:440`).
- **A13** [high] No interaction: no hint, no entering, no sound, no text in `strings.js`. Rejected: a hint or an info
  toast at the plaque. The issue asks for a static model.
- **A14** [high] The "red caps of the two tail booms" are the pointed front ends of the boom fairings under the wing
  root. Rejected: the bullet fairings at the fins. The restaurant's photo shows a red point low under the wing root.
- **A15** [high] The jet is built only when the world has the `flugplatzSchupfart` anchor. Rejected: a region-id check.
  The speed display hangs on its neighbour anchor the same way (`game.js:2703`).

- **A16** [high] The jet keeps its position with #1417's jump spot at (−1014.6, 4716.9) on the lawn's south corner.
  Rejected: moving the jet north or asking for a landing order. The nearest solid corner is 12.6 m from the spot (table
  above), more than the 9 m a checkpoint keeps clear (`game.js:1328`).

## Consequences

- The tree scatter keeps clear of every solid by the box's half diagonal (`free`, `game.js:1328`), so no tree grows
  within about 7 m of the jet. In reality trees stand right behind it.
- The minimap shows a small cross at the airfield.
- On foot the player cannot walk under the jet either; the helicopter can land on the boxes at 3.4 m.
- `__mm.era().pastModernBoxes` and `__mm.mapBoxes()` each grow by 2.
- The plaque can be driven through.
- After #1417, J → "Flugplatz Schupfart" and a random-course checkpoint land 12 m south of the nose, with the jet in view.
- The service road west of the jet is still missing in the world, so the lawn is larger than in reality.

## Out of scope

- A J-dialog entry, a hint, a photo viewpoint or a sound for the jet.
- The missing service road and the real trees around the lawn.
- Any other aircraft at the airfield.
