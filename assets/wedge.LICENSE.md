# wedge.glb — licence and credit

- **Title:** 1989 Lamborghini Countach
- **Author:** SINNIK (Sketchfab user SINNIK, https://sketchfab.com/sinnik)
- **Source:** https://sketchfab.com/3d-models/1989-lamborghini-countach-525b7214f99247758f6532e4e8f79605
- **Licence:** CC BY 4.0 — https://creativecommons.org/licenses/by/4.0/

`wedge.glb` is a derivative of that model (the glTF archive of Sketchfab's official download), made with `tools/prepare-wedge.mjs`. In the
game the car is called "Rhy Wedge"; the attribution above names the original work's title as the licence requires. The game is a
non-commercial fan project and shows no maker's badge or lettering.

## Modifications

- Units and frame: scaled to a 2.5 m wheelbase in metres (4.17 m long), rotated so the front points along +x, the origin between the axles, wheels on y = 0.
- The tyres and rims grouped into four wheel nodes (`wheel_FL`, `wheel_FR`, `wheel_RL`, `wheel_RR`) with the origin at the tyre centre, so they roll and steer; set symmetric.
- The badge removed, and the roof aerial (the geometry above the roof line) cut away.
- The textures and the original materials replaced by plain materials; the body paint is a separate material the game colours; the head lamps and the red tail lenses light up with the head lamps and the brakes.
- Simplified from about 50k to about 22k triangles; normals rebuilt, geometry compressed with `EXT_meshopt_compression`.
