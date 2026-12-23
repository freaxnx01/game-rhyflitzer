# duck.glb — licence and credit

- **Title:** Citroen 2cv
- **Author:** 3DDomino (Sketchfab user, https://sketchfab.com/3DDomino)
- **Source:** https://sketchfab.com/3d-models/citroen-2cv-6da92f7b78414f5a89bccabdb7830a93
- **Licence:** CC BY 4.0 — https://creativecommons.org/licenses/by/4.0/

`duck.glb` is a derivative of that model, made with `tools/prepare-duck.mjs` from the unmodified original kept as
`assets/src/citroen_2cv.glb`. In the game the car is called "Tin Snail" (German: "Ente"); the attribution above names
the original work's title as the licence requires.

## Modifications

- Units and frame: scaled to the real 2.40 m wheelbase in metres, rotated so the front points along +x and the left side towards -z, the origin on the axle midpoint, wheels on y = 0.
- The four wheels split into their own nodes (`wheel_FL`, `wheel_FR`, `wheel_RL`, `wheel_RR`) with the origin at the wheel centre, so they roll and steer; tyre, hub, brake drum and bolts found by their distance to the tyre, since the original has no wheel nodes.
- The double chevron behind the grille removed — the only brand mark in the model, and geometry rather than a texture.
- The single wing mirror on the left door removed: it had no twin and reached 13 cm past the body side.
- The two cameras (`Active Camera`, `sketchup camera`) removed.
- Simplified from 207,307 to 36,062 triangles with meshoptimizer; the wheels keep a larger share so they stay round, and the painted panels keep their open edges and a tighter tolerance so no corner is lost. Normals rebuilt, smooth below a 40° crease angle.
- The five tiling textures and the twenty-four SketchUp materials replaced by thirteen plain role materials of similar colours, all double-sided, as in the original, because its panels are single faces; the body is one white paint material the game colours (charcoal by default), the head and tail lamps and the glass got game roles.
- Compressed with `EXT_meshopt_compression`.
