# etype.glb — licence and credit

- **Title:** 1962 Jaguar XKE Coupe
- **Author:** tonielpro520 (Sketchfab user tonielpro520, https://sketchfab.com/tonielpro520)
- **Source:** https://sketchfab.com/3d-models/1962-jaguar-xke-coupe-2cd3e69ac2244bb8a32199e394bc5f7b (taken from Sketchfab's official download, the glb variant)
- **Licence:** CC BY 4.0 — https://creativecommons.org/licenses/by/4.0/

`etype.glb` is a derivative of that model, made with `tools/prepare-etype.mjs`. In the game the car is called "Rhy Cat"
(German "Rhy Katz"); the attribution above names the original work's title as the licence requires. The game is a non-commercial
fan project and shows no maker's badge or lettering.

## Modifications

- Units and frame: scaled from millimetres to metres with a 2.438 m wheelbase (4.44 m long), rotated so the front points along +x (a pure rotation), the origin between the axles, wheels on y = 0.
- The tyres and the wire wheels (rim, spokes, hub) grouped into four wheel nodes (`wheel_FL`, `wheel_FR`, `wheel_RL`, `wheel_RR`) with the origin at the tyre centre, so they roll and steer; split per triangle out of the merged tyre and chrome parts, set symmetric. The inboard brake block behind each rear wheel stays in the body.
- The maker's lettering on the tailgate ("E TYPE", the name, "4.2") and the round badge on the grille bar removed.
- The whitewall tyres made plain black; the interior's texture and all original materials replaced by plain materials, all double-sided; the body paint is a separate material the game colours; the lamp lenses light up with the head lamps and the brakes, the mixed reflector part split front (head lamp) and rear (tail lamp).
- Normals rebuilt, geometry compressed with `EXT_meshopt_compression`; about 27k of the original 28.8k triangles remain.
