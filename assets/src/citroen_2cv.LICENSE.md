# citroen_2cv.glb (source, unmodified)

- **Model:** "Citroen 2cv" by **3DDomino**
- **Source:** https://sketchfab.com/3d-models/citroen-2cv-6da92f7b78414f5a89bccabdb7830a93
- **Licence:** Creative Commons Attribution 4.0 (CC BY 4.0), https://creativecommons.org/licenses/by/4.0/
- **Downloaded:** 2026-12-12 via the Sketchfab API (GLB, 16495132 bytes)

This is the unmodified original, kept as the input for `tools/prepare-duck.mjs` (#1968). The game does not load
this file; it loads the prepared, unbranded `assets/duck.glb`.

Contents seen in the file (for the prep script): a SketchUp model exported through FBX; 523 nodes, 199 meshes,
24 materials (SketchUp names such as `Paint_Matte_Blue_3`, `Tire_1`, `0046_Gold`), 5 textures (leather, cloth,
a checker seat pattern, a blue paint grain, a blue grid; none shows lettering or a logo). Units are millimetres
under a 0.001 node scale; y is up after the root matrices. The four wheels are instanced groups (`*4_Tire #1`, 4408
triangles each, and `Jante` rims). The double-chevron badge on the grille is geometry, not a texture: it has to be
found by position (the front of the grille) and removed. The two cameras (`Active Camera`, `sketchup camera`) go.
