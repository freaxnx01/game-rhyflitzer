# rumble.glb — licence and credit

- **Title:** Ford Model A downloadable
- **Author:** Libau Media (Sketchfab user robinmikart, https://sketchfab.com/robinmikart)
- **Source:** https://sketchfab.com/3d-models/ford-model-a-downloadable-a47c505c928c4706b32231ac4c8f802a
- **Licence:** CC BY 4.0 — https://creativecommons.org/licenses/by/4.0/

`rumble.glb` is a derivative of that model, made with `tools/prepare-rumble.mjs` from Sketchfab's official download. In the game
the car is called "Rhy Rumble"; the attribution above names the original work's title as the licence requires. The game is a
non-commercial fan project and shows no maker's badge.

## Modifications

- Units and frame: scaled to a 2.629 m wheelbase in metres (3.70 m long), rotated so the front points along +x, the origin between the axles, wheels on y = 0.
- Cut down from the closed Tudor sedan to an open roadster: the roof, the rear cabin, the rear seat, the rear and side windows and the door window frames removed; the body shell, the interior liner and the door shells clipped at the beltline so the edge is straight; the windscreen shortened to a roadster's height.
- Added: a flat rear deck lid following the body's outline, with the rumble lid's seam; caps over the hollow wall tops along the cockpit; a windscreen top rail; a folded top bundle with its bows behind the front seat.
- The Ford oval on the radiator shell and the number plate (the only textured part) removed.
- The tyres, rims, spokes and hub caps grouped into four wheel nodes (`wheel_FL`, `wheel_FR`, `wheel_RL`, `wheel_RR`) with the origin at the tyre centre, so they roll and steer.
- The texture and the original materials replaced by plain materials by role; the body paint is a separate material the game colours; the head lamps and the tail lamp light up with the head lamps and the brakes.
- Simplified from about 38k to about 29k triangles; geometry compressed with `EXT_meshopt_compression`.
