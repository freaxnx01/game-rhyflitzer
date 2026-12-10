# A much bigger, visibly decorated Christmas tree (#1726)

## Why

Playtest 2026-12-10 (`docs/ai-notes/feedback/2026-12-10-xmas-schanze.md`, entry 1): „baum soll viel grösser und
geschmückt sein." The #1422 tree is an 18 m plain cone (`adventtree.js:7`, `ConeGeometry(TREE.r, TREE.h, 12)` at
`game.js:1378`) with 120 baubles of r 0.35 m and 160 lights of r 0.12 m scattered at random (`game.js:1381-1384`).
From the car, a few dozen metres off, the decorations are below one pixel: the tree reads as an undecorated green cone.

## Confirmed answers (from the user, 2026-12-10)

- **Size** — „Wie gross soll der Weihnachtsbaum werden (heute 18 m)?" → **„ca. 30 m"**: visible from far, towers over
  the depot, still a tree and not a tower.
- **Decoration** — „Wie soll der Baum geschmückt sein?" → **„Voll geschmückt"**: a tiered crown instead of one cone,
  big baubles, light strings as garlands spiralling around that glow at night, a bigger star.

## Design

Everything stays in the two files that own the tree today: `adventtree.js` (pure numbers, node-testable) and
`buildAdventTree()` in `game.js:1375-1394` (three.js glue). `advent.js` gets the site numbers that scale with the tree.
The draw-call count stays at **6** (crown, trunk, baubles, lights, star, boxes); `tests/test_advent.py:71` asserts
`drawCalls <= 6` and keeps doing so.

### Numbers (`adventtree.js`)

```js
export const TREE = { h: 30, r: 6, trunkR: 1, trunkH: 3, baubles: 200, lights: 420, boxes: 8, boxR: 7, solid: 3,
  tiers: [[1, 0, 0.34], [0.84, 0.2, 0.32], [0.66, 0.4, 0.3], [0.46, 0.6, 0.28], [0.26, 0.8, 0.2]], segments: 14,
  garlandTurns: 7 };
export const BAUBLE_R = 0.8, LIGHT_R = 0.28;
export const STAR = { outer: 3, inner: 1.3, points: 5 };
```

- `h`/`r`: crown 30 m tall, 12 m wide at the foot (30 : 12 = the old 18 : 7 proportion, still a spruce). The trunk is
  3 m tall and 1 m thick, so the car still drives under the lowest branches (the #1422 idea).
- `tiers`: `[r, y0, h]` in the unit frame of `tieredCone(tiers, segments)` (`treegeo.js:60`), five stacked open
  cones, like `SPRUCE_TIERS.fine` (`treegeo.js:9`) but five instead of three so a 30 m crown reads as a Christmas
  tree, not a traffic cone. `segments` 14 (a round silhouette at 12 m width). 5 × 14 = 70 triangles.
- `solid`: the trunk collider's full width (`addOBB(x, z, w, d, …)`, `game.js:1340` halves it) grows with the trunk.

### Crown silhouette for the decorations

```js
export function crownRadiusAt(y, cfg = TREE)   // world height above the ground -> the crown's outer radius there
```

The widest tier at that height: for each tier with `y0·h ≤ y − trunkH ≤ (y0 + hT)·h`, radius
`r·rT·(1 − (y − trunkH − y0·h) / (hT·h))`; the maximum over the tiers, 0 above the tip. `conePoints` uses it
instead of the straight-cone `radiusAt` (`adventtree.js:14`), so no bauble floats in the notch between two tiers.

### Baubles (one `InstancedMesh`)

`conePoints(TREE.baubles, TREE, rng)` as today, 200 points on the tiered skin, `IcosahedronGeometry(BAUBLE_R, 1)`
(0.8 m, detail 1 so a 0.8 m ball is round, 80 tris × 200 instances), the four `GIFT_COLOURS` (`game.js:3456`) as
today. 0.8 m at 100 m is ~5 px at 1080p: the baubles read from the road.

### Lights as spiralling garlands (one `InstancedMesh`)

```js
export function garlandPoints(n, cfg = TREE)   // n lights on a helix from the foot to the tip, cfg.garlandTurns turns
```

Point `i` of `n`: `t = (i + 0.5) / n`, `y = trunkH + FOOT + t·(h − FOOT − TIP)`, `a = t·turns·2π`,
`rad = crownRadiusAt(y)·INSET + LIGHT_R` (the bulb sits on the skin, half outside), `[cos a · rad, y, sin a · rad]`.
Deterministic, no RNG. With 420 lights over ~7 turns the bulbs sit ~0.3 m apart (helix length ≈ 135 m): a continuous string, not scattered
dots. `IcosahedronGeometry(LIGHT_R, 0)`, `MeshBasicMaterial` warm yellow as today (`game.js:1383`): **unlit**, so it
glows in every look. The breathing in `stepAdvent` (`game.js:1436`) stays; its floor rises from 0.75 to 0.85 so the
string never dims to amber.

The game has no day/night cycle (no night look in `STYLES`, `game.js:3904`; „a night sky" is a #1422 non-goal), so
„glow at night" means: the lights are self-lit and bright at all times, which an unlit material gives.

### Star

`STAR` doubles and a half: outer 3 m, inner 1.3 m, the same `starShape` outline, `ShapeGeometry`, gold
`MeshBasicMaterial`, double-sided, turning as today. Sits at `trunkH + h + 1`.

### Gift boxes

`boxRing(TREE)`: 8 boxes on r 7 m (the crown's foot is r 6 m at 3 m height, so the boxes stand under the lowest
branches yet outside the foot's shadow, visible from the road). Box 2.0 × 1.7 × 2.0 m, ribbon 0.4 m wide, four
`GIFT_COLOURS` + gold ribbon, merged into one mesh as today (`game.js:1389-1390`).

### Site (`advent.js:7`)

`ADVENT = { x: 490, z: 170, reach: 18, near: 60, keep: 16, sparkleEvery: 0.4 }`:

- `keep` 12 → 16: `free()` (`game.js:1364`) holds trees and props off `keep + rad + 3`; the crown's foot now reaches
  r 6 and the boxes r 8, so the apron grows by the same 4 m. The site stays clear of everything else: the depot's east
  end (`DEPOT` x 335..465 + 3 m apron, `depot.js:10`) is 22 m off, the service road at x ≈ 512 is 22 m off, no building
  within 40 m (#1422 spec). A 16 m keep touches neither.
- `reach` 14 → 18: the player stops farther from a 12 m wide crown; <kbd>E</kbd> is still offered. The J landing on the
  service road is 23 m off the trunk (`tests/test_advent.py:52`), so `near` stays false there and the test's
  `place(502, 170)` (12 m) stays inside reach.
- `near` 60 unchanged: the hint is about approaching, not seeing.

## Assumptions

- **A1** [confirmed] Height ≈ 30 m: „ca. 30 m" — visible from far, towers over the depot, still a tree and not a tower.
- **A2** [confirmed] „Voll geschmückt": tiered crown instead of one cone, big baubles, light strings as spiralling
  garlands that glow at night, a bigger star.
- **A3** [high] Foot width 12 m (`r: 6`) keeps the old 18 : 7 proportion. Rejected: a slimmer 30 : 9 tower-like
  spruce — the answer to A1 says „still a tree and not a tower".
- **A4** [high] Five tiers, 14 segments, from `tieredCone` (`treegeo.js:60`). Rejected: a new crown builder; the
  forest's `SPRUCE_TIERS` (`treegeo.js:9`) already proves the look, only the tier table differs.
- **A5** [med] „Glow at night" = unlit bright bulbs at all times; the game has no day/night cycle (`STYLES` at
  `game.js:3904` has only `original` and `smooth`; the #1422 spec lists a night sky as a non-goal). Rejected: adding a
  night look or emissive bloom for the tree alone — out of #1726's scope.
- **A6** [med] One light colour (warm yellow, as today). Rejected: multi-coloured strings — the baubles already carry
  the four colours, two colour sets would clash; and the user's answer says „Lichterketten", not „bunte Lichter".
- **A7** [med] `keep` 12 → 16 and `reach` 14 → 18; `near` unchanged. Rejected: leaving all three — a 12 m crown with
  forest trees allowed 15 m off its trunk would have branches touching.
- **A8** [high] Draw calls stay 6, bauble detail 1 (80 tris × 200 = 16k) and 420 instanced lights (20 tris × 420 =
  8.4k): well under one forest LOD tier's budget (`CROWN_BUDGET`, `treegeo.js:7`, 80 tris × hundreds of trees).
  Rejected: a shadow-casting or bloom pass — nothing else in the world has one.
- **A9** [high] 8 gift boxes on r 7, 2 m wide. Rejected: keeping r 4 — under a 12 m crown the boxes would hide in
  the foot's dark.

## Consequences

- The tree is seen from the Rhine and the motorway; in `smooth` fog (`FogExp2` 0.00095, `game.js:3910`) a 30 m object
  at 300 m keeps ~92 % contrast.
- `tests/adventtree.test.mjs` changes: its local straight-cone `radiusAt` helper goes, the on-skin check uses
  `crownRadiusAt`, and the hard-coded `120` and `1.2/0.5` move to `TREE.baubles` / `STAR`.
- `free()` keeps a 4 m wider circle free of trees and props; with the depot apron and the road 22 m off, no other
  object moves.
- The collider under the branches grows 2.6 → 3.0 m wide; the car still drives under the crown between the boxes.
- `#1727` (gift chips) also edits `game.js`, `tests/test_advent.py` and `CHANGELOG.md` — different regions (the dialog
  vs. the tree mesh), so no code conflict, but do not run both pipeline waves at the same time.

## Non-goals

- A night cycle, bloom, emissive glow maps, shadows from the tree.
- Snow on the branches beyond the existing `snowTreeHSL` tint.
- Changing the calendar, the gifts or the dialog (#1727 does the chips).
- Sound, a hub card or a screenshot change.

## Acceptance Criteria

- [ ] `TREE.h === 30`, `TREE.r === 6`, `TREE.trunkH === 3`; `crownRadiusAt(TREE.trunkH) === 6`,
      `crownRadiusAt(TREE.trunkH + TREE.h) < 1e-9`, and at the foot of the second tier (`trunkH + 0.2·h`) the radius is
      the second tier's `0.84·6`, wider than the first tier's remnant there.
- [ ] `conePoints(TREE.baubles, TREE, mulberry32(1422))` returns 200 points, each within `crownRadiusAt(y) + 0.05` of
      the axis and between `trunkH + 0.5` and `trunkH + h − 1` high; same seed → same points.
- [ ] `garlandPoints(TREE.lights, TREE)` returns 420 points with strictly increasing `y`, each within
      `crownRadiusAt(y) + LIGHT_R + 0.05` of the axis, and the azimuth winds `TREE.garlandTurns` full turns
      (unwrapped angle of the last point ≥ `(turns − 0.1)·2π`).
- [ ] `starShape()` alternates radii 3 and 1.3; `boxRing(TREE)` has 8 distinct boxes on r 7.
- [ ] `window.__mm.advent().tree.drawCalls <= 6` still holds (`tests/test_advent.py:71`); the calendar test passes
      unchanged (J landing 23 m off → `near` false; `place(502, 170)` → `near` true).
- [ ] `ADVENT.keep === 16`, `ADVENT.reach === 18`, `inAdventSite(490 + 15.9, 170)` true, `inAdventSite(490 + 16.1, 170)`
      false.
- [ ] `node --test tests/adventtree.test.mjs tests/advent.test.mjs` green; a CHANGELOG `[Unreleased]` entry.
