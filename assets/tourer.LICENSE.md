# tourer.glb — licence and credit

- **Title:** Aston Martin DB5
- **Author:** AngryBearr (Sketchfab user AngryBearr, https://sketchfab.com/AngryBearr)
- **Source:** https://sketchfab.com/3d-models/aston-martin-db5-bf1fe23e1578417ab11db67dc89fbe32 (Sketchfab's official download, the glTF archive)
- **Licence:** CC BY 4.0 — https://creativecommons.org/licenses/by/4.0/

`tourer.glb` is a derivative of that model, made with `tools/prepare-tourer.mjs`. In the game the car is called "Rhy Tourer"
(German "Rhy Tourer"); the attribution above names the original work's title as the licence requires. The game is a non-commercial
fan project and shows no maker's badge, lettering or number plate.

## Modifications

- Units and frame: scaled to a 4.57 m length in metres (2.54 m wheelbase), rotated so the front points along +x, the origin between the axles, wheels on y = 0.
- The tyres and the wire wheels grouped into four wheel nodes (`wheel_FL`, `wheel_FR`, `wheel_RL`, `wheel_RR`) with the origin at the wheel centre, so they roll and steer; set symmetric.
- Removed: the badges and lettering, both number plates, the ground plane and the wire-frame line parts.
- The textures and the original materials replaced by eight plain materials; the body paint is a separate material the game colours; the head lamps and the tail lamps light up with the head lamps and the brakes.
- Simplified from about 52k to about 22k triangles; normals rebuilt, geometry compressed with `EXT_meshopt_compression`.
