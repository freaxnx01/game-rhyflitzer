# pony.glb — licence and credit

- **Title:** 1965 Ford Mustang Convertible
- **Author:** kristian123 (Kristian LaGrange, Sketchfab user kristian123, https://sketchfab.com/kristian123)
- **Source:** https://sketchfab.com/3d-models/1965-ford-mustang-convertible-05f2a294087541ab82f681136d134344 (taken from Sketchfab's official download)
- **Licence:** CC BY 4.0 — https://creativecommons.org/licenses/by/4.0/

`pony.glb` is a derivative of that model, made with `tools/prepare-pony.mjs`. In the game the car is called "Rhy Pony"; the
attribution above names the original work's title as the licence requires. The game is a non-commercial fan project and shows no
maker's badge, lettering or number plate.

## Modifications

- Units and frame: scaled to 4.66 m long (the wheelbase comes out at about 2.69 m) in metres, rotated so the front points along +x, the origin between the axles, wheels on y = 0.
- The tyres, rims, spokes, hubs and brake parts grouped into four wheel nodes (`wheel_FL`, `wheel_FR`, `wheel_RL`, `wheel_RR`) with the origin at the tyre centre, so they roll and steer; set symmetric.
- The maker's lettering and badges removed: the hood script, the pony-and-corral emblem in the grille, the fuel-cap ring and the boot lock on the tail panel; the two number plates replaced by blank dark panels.
- The folded soft-top cover behind the seats removed (roof down); the parts that are never seen from above the ground (chassis, engine bay, inside of the doors) removed.
- The side mirrors made black instead of chrome.
- The textures and the original materials replaced by plain materials, all double-sided; the body paint is a separate material the game colours; the head lamp lenses and the red tail lamp lenses light up with the head lamps and the brakes.
- Simplified from about 112k to about 27k triangles; normals rebuilt, geometry compressed with `EXT_meshopt_compression`.
