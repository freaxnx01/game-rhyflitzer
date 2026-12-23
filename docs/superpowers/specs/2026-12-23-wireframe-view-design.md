# Wireframe view (#2438)

## Intent

The class visit at Schule Sisseln (target 2027-01-12, 10 to 11 year olds) goes from "what is Minecraft made of?" to "a cube
is 12 triangles" to "everything in the game is triangles". The last step is shown live, for example at the
Fridolinskapelle: one key, and the whole world is lines.

## Goals

- One toggle turns the 3D view into a wireframe: buildings, terrain, roads, trees and vehicles show their triangle edges.
- It works with a key and from the ☰ touch menu, labelled in German and English.
- It is easy to read on a beamer.
- Turning it off brings back exactly the look from before.
- It works on both graphics profiles, `full` and `light`. School tablets may well be on `light`.

## Non-goals

- No solid view with edges drawn on top, no triangle counter, no lesson text.
- No setting in the Settings dialog. The view is not remembered across a reload.
- No change to the Zürich PoC, the car gallery or the minimap.

## How it works today

- `game.js` renders the world with `renderer.render(scene, camera)` in two places (`loop()` while paused, `frame()`
  otherwise). The mirror renders the same scene once more. Nothing uses `scene.onBeforeRender` or `scene.overrideMaterial`.
- three.js 0.187 draws a wireframe from an index it builds in JavaScript the first time a geometry is drawn as lines. It
  reads `geometry.index.array`, or `geometry.attributes.position.array` when there is no index.
- **On `light` those arrays are gone.** `tileRoleMesh()` splits the big meshes into 512 m tiles and drops every tile array
  after upload (`dropArray`). A wireframe would read `null.length` inside the render call, the frame loop would stop and
  the game would freeze. On `full` the big meshes keep position and index, so it works there.
- The role mesh a tile was cut from keeps its position and index on both profiles. `splitTiles()` gives the same tiles in
  the same order every time, so the dropped arrays can be made again.

These points come from reading the game code and the three.js 0.187 source. No GPU browser was reachable for a measurement.

## Design

**Drawing.** While the view is on, `scene.onBeforeRender` prepares each render and `scene.onAfterRender` undoes it:

- `scene.overrideMaterial` is one own `MeshBasicMaterial` with `wireframe: true`, light cyan `#8fd8e8`.
- The background is a flat dark blue `#07131f`, and the fog is a linear fog of the same colour from 60 m to 600 m. The view is
  see-through, so without it the whole valley would show through the chapel.
- Everything that is not made of world triangles is skipped: sprites (clouds, sun, smoke, name labels), lines, points, the
  sky dome and the horizon backdrop, overlays without depth test, fully transparent surfaces.
- The shadow map is not drawn.

Outside a render call the scene looks untouched to the rest of the game. No game material ever gets a wireframe flag, so
off is exact by construction. The mirror, photos and video recording follow along because they use the same scene.

**Light profile.** The tiles' index (or position, without an index) gets its own upload callback. It drops the array only
while the view is off. Turning the view on makes the missing arrays again from the role meshes; turning it off drops the
uploaded ones. A tile that was never uploaded keeps its array, because its first normal draw needs it. A player who never
uses the view pays nothing.

**Fog cull.** `stepFogCull()` (light only) uses the wireframe's fog while the view is on, so it draws less, not more.
Both toggles reset the cull.

**Key.** Ctrl+G, G for "Gitter", next to Ctrl+B (black and white) and Ctrl+Y (1952). It works in every vehicle, on foot and
indoors. The ☰ menu lists it in the contexts car, foot, indoors, heli, train and plane. The help lists it too.

## Approaches

1. **`scene.overrideMaterial` around each render (chosen).** No game material is touched, new objects are covered at once,
   and the shader is the cheapest there is. The price is one colour for everything.
2. **`wireframe = true` on every material.** Keeps the colours of houses and fields. But three.js compiles flat shading and
   bump maps differently for a wireframe, so a material first compiled in this mode could keep the wrong shader after off.
   Style switches and late-loading vehicles also replace materials while the mode is on.
3. **Normal look plus edges on top.** Prettiest, but it draws the world twice, and lines on their own surface flicker.

## Limits

- Frame rate on the school devices is not measured. The view needs up to twice the index work of a normal frame, but no
  textures, lighting or shadows. The maintainer checks it on the real devices before the visit.
- The short fog saves drawing on `light` only. `full` has no tiles and no fog cull, so it always draws the whole-map meshes.
  If `full` is too slow, the answer is the light graphics profile, not a shorter fog.
- Turning the view on can hitch. On `full` the first time builds the line index of the whole map, which then stays in
  memory. On `light` every time splits the tiled meshes again, and a tile's line index is built when it is first seen.

## Testing

- Node: the key, what counts as triangles, that a render leaves the scene as it was, and the tile arrays' hold and release.
- Browser, on `light` and `full`: on at the chapel, then a place not drawn before, then off, with no page error and the same
  picture as before. The ☰ entry on a phone layout.
- By hand: frame rate and legibility on the school devices and the beamer.
