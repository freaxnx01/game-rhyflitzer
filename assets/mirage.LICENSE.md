# mirage.glb — licence and credit

- **Title:** Dassault Mirage IIIE — 538 / 3-QH
- **Author:** mgg8 (Sketchfab user, https://sketchfab.com/mgg8)
- **Source:** https://sketchfab.com/3d-models/f3f1df902ae94101983774a288a7eaa1
- **Licence:** CC0 1.0 — https://creativecommons.org/publicdomain/zero/1.0/

`mirage.glb` is a derivative of that model, made with `tools/prepare-mirage.mjs` (#2695). CC0 asks for no attribution; the
author is named here anyway. In the game the jet is called "Mirage III S" and flies in a Swiss Air Force look; no endorsement
by the author or by the aircraft's maker is implied, and the file carries no maker's name or logo.

## Modifications

- Units and frame: node transforms baked, the airframe turned 90° about the vertical so the nose points along +x and the
  right side towards +z, scaled uniformly (× 0.999) to 15.03 m from pitot tip to tail, x = 0 put 0.3 m ahead of the main
  wheels' contact point on the centre line, the wheels on y = 0.
- Removed: the French roundels on the fuselage sides and the wing tops, the squadron badge, the flash, the red stripe and
  the stencil boxes on the fin, the number "538", the code "3-QH" and every other stencil (they are small glyph meshes in
  the original), the red intake covers with their tags, a yellow dorsal antenna. No number, code, badge, lettering or
  maker's name survives.
- Regrouped into five nodes: `body` (airframe with the cockpit, the pilot and the canards), `canopy` (glass and gunsight
  glass, own material), and `gear_nose`, `gear_left`, `gear_right` (leg, wheel, hub, doors and the taxi light of each unit)
  under a `gear` group, so the undercarriage can be hidden in flight.
- Added: the small fixed canards on the intake sides that the Swiss Mirage III S wore from 1988, and a simple helmeted
  head-and-shoulders pilot figure in the (originally empty) seat, both built by the tool.
- Simplified from 165,764 to 12,771 triangles with meshoptimizer.
- Repainted: the three planar PNG sheets and the palette strip are replaced by one 1024 × 1024 atlas painted by rule on
  each texel's position — green and grey camouflage above, light grey on the underside and the lower fuselage, a black
  radome, dark cockpit walls — with the original's faint drawn panel lines kept as a softened darkening (thin valleys
  only; the edges of the original camouflage blotches are not carried over). The Swiss roundels on both wing surfaces and
  both sides of the fin are small conforming disc meshes on a tile of the same atlas. Untextured parts (tyres, hubs,
  legs, nozzle, pitot, cockpit, lights) keep their original palette colours as flat swatches in the atlas.
- Two materials: `Skin` (the atlas, non-metallic) and `Canopy` (tinted glass, alpha blend, `extras.glass`). The
  original's normal and metal-roughness maps are dropped.
- Compressed with `EXT_meshopt_compression`.
