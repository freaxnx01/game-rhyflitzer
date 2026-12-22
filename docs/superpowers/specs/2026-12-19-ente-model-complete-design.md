# Ente model complete: doors, side panels, no chevron (#2130)

## Intent

The Ente (Tin Snail, `assets/duck.glb`) must look like a whole 2CV from every side: doors and side panels visible, no seats showing through the body, and no brand mark (double chevron) on the grille. Testers called it "katastrophal" and "da fehlen ganze Teile" (2026-12-19). Third-party models stay unbranded.

## Cause (confirmed from the files, not yet by a render)

- Source `assets/src/citroen_2cv.glb`: all 24 materials are `doubleSided: true` (SketchUp single-face panels, many facing inward). Checked in the GLB JSON chunk.
- `assets/duck.glb`: 13 role materials, only `Glass` is `doubleSided: true`; Body, Canvas, Steel, Chrome, Trim, Black, Interior, Seat, Rubber, Amber, LampHead, LampTail are single-sided. Cause in `tools/prepare-duck.mjs`: the `ROLES` table (line ~63-77) sets `doubleSided` only on Glass, and step 4 (`if (r.doubleSided) m.setDoubleSided(true)`) is the only place it is applied.
- Game side does not override it: `prepareGltfScene` (`game.js` ~3716-3722) never touches `side` for the duck; GLTFLoader turns `doubleSided:false` into `FrontSide`, so inward-facing faces are culled. The only side overrides in the glTF path are the bus floor copy (`addFloorFromAbove`, BackSide, #709) and landmarks.
- Not verifiable here: whether meshopt simplification (207,307 -> 30,747 triangles, `lockBorder: false`) also collapsed thin open panels. No `@gltf-transform`/`meshoptimizer` is installed in the repo (no `package.json`, no `node_modules`; the script header says to `npm i` in a scratch dir), and duck.glb is meshopt-compressed, so per-material triangle counts cannot be read without those packages. Source counts per material are known (Steel_Rough_4 85,834, material_13 Interior 32,803, Paint 29,067). Decide after the render in the plan: if panels are still missing with DoubleSide, simplification is a second cause.
- Chevron: `prepare-duck.mjs` drops only the primitives whose source material is named `material` (199 triangles, node `*12_*12_0`; the check in the script throws if none is found, so it did run). The 2026-12-15 still still showed a chevron on the grille, so either that part sits in another material (likely `Steel_Rough_4`, the grille material, 85k triangles) or the ribbed grille reads as one. Needs a close-up render to tell.

## Decision

1. **Game side first, no binary regeneration.** Add an opt-in `gltf.doubleSided: true` to the DUCK table entry (`duck.js`); `prepareGltfScene` sets `side = THREE.DoubleSide` on every opaque material of such a model (not glass: already double-sided and blended). Pure rule in `gltfvehicle.js` (`doubleSidedMaterials(def, names)`) so `node --test` covers it. Justification: the fix is one flag plus a few lines; the build needs `npm i` of four packages that are not installed here, and CI/pipeline would have to fetch them and the 16 MB source, and the output would change all of duck.glb's bytes. Opt-in because blanket double-sided hid the bus's yellow (#723).
2. **Keep the build script in step.** `ROLES` in `prepare-duck.mjs` gets `doubleSided: true` on the opaque roles, so the next rebuild matches the game flag (no rebuild now). Update `assets/duck.LICENSE.md` modifications list: materials are double-sided as in the original (text change only; the binary is unchanged).
3. **Chevron:** only if the render shows it, add a node/box drop in `prepare-duck.mjs` (like `MIRROR_BOX`) and rebuild: `node prepare-duck.mjs assets/src/citroen_2cv.glb assets/duck.glb` from a scratch dir with `npm i @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions meshoptimizer` (deps NOT present). That is a stop-and-ask point for the operator, not a silent step.
4. Re-take `assets/attract/ente-1952.webp` with `scripts/attract_stills.py` on the GPU browser (`PW_CDP_ENDPOINT`).

## Acceptance criteria

[ ] Doors and side panels are visible from the front, side and rear (screenshots on the GPU browser, four angles incl. three-quarter).
[ ] From the inside view (cockpit camera) the doors and side panels show; the seats do not show through the body from outside.
[ ] No chevron on the grille in a front close-up.
[ ] Paint colour still follows the swatch; glass still transparent; no z-fighting flicker on the body in motion.
[ ] `node --test tests/duck.test.mjs tests/gltfvehicle.test.mjs` green; `tests/test_duck_model.py` still green (one targeted file).
[ ] `assets/attract/ente-1952.webp` re-taken on the GPU browser; `assets/duck.LICENSE.md` and `CHANGELOG.md` updated.
