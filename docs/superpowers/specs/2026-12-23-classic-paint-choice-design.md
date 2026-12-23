# Classic cars can also take the other paints (#2248)

## Intent

Thirteen vehicles carry `paint: false`: DeLorean, Mini, Bus, Model T, Rally, Tumbler, Bulldog, Mixer, Fizz, Knight, Blaze,
Tanker and Boxer. Car select shows "fixed" and a greyed-out palette for them. The player should get all fifteen paints there
too, with the classic look kept as one more choice.

## Goals

- On these cars the palette is live: a **Classic** swatch first, then the fifteen `PAINTS`.
- A paint changes the car's body colour only. Flames, numbers, stripes, trim, chassis, lamps, glass, rims and tyres stay.
- Classic gives back exactly the look of today.
- The pick is remembered per classic car. An untouched classic car stays classic.
- Other players see the picked paint in multiplayer.

## Non-goals and anti-goals

- No change to the paintable cars, their default paints or the #236 rule (a chosen paint follows the player across them).
- No new paints, no free colour picker, no regenerated GLB files.
- The Postauto service, the Intro's vehicles, the depot's parked cars and the rally hall's podium cars never take the
  player's colour.

## How it works today

- `paintable(def)` (`carselect.js:66`) is false for `paint: false`, and `renderCarSel` (`game.js:8143`) disables the swatches.
- `applyPaint` (`game.js:4367`) recolours `carMats.body` and every material with `userData.paint`. The thirteen GLBs have none.
- Seven bodies are plain materials (Bus, Blaze, Boxer, Model T, Tanker, Fizz, DeLorean). Five have the colour in a texture
  (Mini, Knight, Bulldog, Rally, Tumbler). The Mixer has both.
- A tint cannot work on the textures: black stays black, and the decor would be tinted too.
- `GLTF_CARS[id].scene` shares its materials with every clone. The Postauto buses (`game.js:5700`) and the Intro
  (`game.js:11499`) use that scene directly.
- `dressGullwing` (`game.js:4139`) replaces the DeLorean's `Steel` with the shared `carMats.steel`.

## Approaches

1. **Rules table plus recolouring at runtime (picked).** One pure module says, per vehicle, which materials are body colour
   and how to find that colour in a texture. The player's car wears its own copies of those materials. No asset changes, and
   the rules are testable in node.
2. **Paint masks baked into the GLBs.** Cleanest edges, but the prepare tools need the original downloads, which are not in
   the repo, and every file grows.
3. **Tint with `material.color`.** One line, but wrong on the black cars and on every livery.

## Design

### `classicpaint.js` (new, pure)

- `CLASSIC = 'classic'`: a paint id beside `PAINTS`, never an entry in it.
- `CLASSIC_LOOKS`: per vehicle id a `swatch` hex and a `materials` map of material name to rule.
- `paint: false` stays in the vehicle table. It still means "does not take the shared paint".
- Rule kinds:
  - `plain`: the material's colour becomes the paint times `shade` (Fizz's darker reds keep their ratio).
  - `flat`: texels near one key colour become the paint (Knight, Bulldog, Rally, Mixer).
  - `hue`: texels in a hue range become the paint and keep their brightness (Mini).
  - `dark`: dark, colourless texels become the paint and keep their brightness (Tumbler).

### State

- `mm.car` gains an optional `classicPaints: { <vehicle id>: <paint id> }`. Classic is stored as "no entry". Unknown
  vehicles and paints are dropped on load. Old stored choices stay valid.
- `CHOICE.paint` and `paintChosen` keep their meaning for the paintable cars and are not touched by a pick on a classic car.

### Painting

- When a classic GLB loads, each listed material gets one copy, kept on the `GLTF_CARS` entry. The player's car wears the
  copies; `scene` keeps the originals. Meshes under a `wheel_*` node keep the original (Mini and Tumbler share one atlas
  between body and wheels).
- The Mini's lamp materials use the same atlas, so they get the recoloured map as well. They are written in place because
  `applyLamps` needs those very materials.
- The DeLorean's copy comes from `carMats.steel`. In a paint it drops the brushed-grain map and uses a paint finish.
- Recolouring runs on a canvas, only when the paint changes. `evictVehicleModel` frees the copies and their maps.

### Everywhere a paint is read

- Gallery photos use the car's own pick. Depot and podium cars are always classic.
- Pause menu, Change vehicle, Back restores the pick as it was.
- Multiplayer sends `classic` or a paint id for a classic car. An older build would refuse `classic`, so `CODE_VERSION`
  goes from 11 to 12, as with earlier wire changes. Flares and map marks use the car's swatch colour for classic.

## Left to the builder

Small tuning of tolerances in the rules table if the PR's screenshots show unpainted seams, as long as the unit tests' decor
colours stay untouched.

## Verification

Node tests cover the rules, the stored choice and the material names against the real GLBs. Browser tests cover the
car-select flow, the exact way back to classic, the untouched shared scene and the pause menu's Back. They run on the PR's
GPU runners.
