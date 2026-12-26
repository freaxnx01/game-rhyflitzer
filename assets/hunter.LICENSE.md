# hunter.glb — licence and credit

- **Title:** Hunter
- **Author:** manilov.ap (Sketchfab user, https://sketchfab.com/manilov.ap)
- **Source:** https://sketchfab.com/3d-models/hunter-0bdd0fc7a68e4d0b8306f4ddb2846a26
- **Licence:** CC BY 4.0 — https://creativecommons.org/licenses/by/4.0/

`hunter.glb` is a derivative of that model, made with `tools/prepare-hunter.mjs` (#2691). In the game the jet is called
"Hunter" and flies in a Swiss Air Force look; the attribution above names the original work's title as the licence requires.
No endorsement by the author or by the aircraft's maker is implied, and the file carries no maker's name or logo.

## Modifications

- Units and frame: node transforms baked, the airframe turned 135° about the vertical so the nose points along +x and the right
  side towards +z, scaled uniformly (× 1.008) to a 14.0 m fuselage, the origin mid-length on the centre line, the main wheels on y = 0.
- Removed: the two missiles with their fins and pylons, the two drop tanks with their pylons, three small lights, two bay
  bits, a stray strip inside the starboard wing, and a second copy of the canopy glass.
- Regrouped into five nodes: `body` (airframe with the pilot), `canopy` (glass, own material), and `gear_nose`, `gear_left`,
  `gear_right` (leg, wheel, hub and doors of each unit) under a `gear` group, so the undercarriage can be hidden in flight.
- Simplified from 27,189 to 11,736 triangles with meshoptimizer; the pilot kept at about a tenth of his triangles.
- Repainted: the 28 JPEG textures are replaced by one 1024 × 1024 atlas painted by rule on each texel's position —
  green and grey camouflage above, red below and on the lower fuselage with a white Swiss cross on the belly (kept to the
  underside, it reaches the inner wings' undersides but not the fuselage sides) — with the original's drawn panel lines kept
  as a softened darkening (thin lines only; the sheets' solid dark areas are not carried over). The Swedish roundels, the unit number, the
  fin letter and the squadron lettering are gone with the old textures. The Swiss roundels on the wings and both sides of
  the fin are small conforming disc meshes on a tile of the same atlas. Untextured parts (pilot, exhaust pipe, cockpit tub,
  gear legs and tyres) are flat colours in the atlas.
- Two materials: `Skin` (the atlas, non-metallic) and `Canopy` (tinted glass, alpha blend, `extras.glass`).
- Compressed with `EXT_meshopt_compression`.
