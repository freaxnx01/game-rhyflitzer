# boxer.glb — licence and credit

- **Title:** 2006 Subaru Impreza WRX STI
- **Author:** iammoney45 (Sketchfab user iammoney45, https://sketchfab.com/iammoney45)
- **Source:** https://sketchfab.com/3d-models/2006-subaru-impreza-wrx-sti-d2a7a11fec074476a797fec81ac4b0e8
- **Licence:** CC BY 4.0 — https://creativecommons.org/licenses/by/4.0/

`boxer.glb` is a derivative of that model, made with `tools/prepare-boxer.mjs`. In the game the car is called "Rhy Boxer";
the attribution above names the original work's title as the licence requires. The game is a non-commercial fan project and
shows no maker's badge, no lettering and no number plate.

The source is the glb from Sketchfab's official download for that model.

## Modifications

- Units and frame: scaled to a 2.525 m wheelbase in metres (4.39 m long), rotated so the front points along +x, the origin
  between the axles, wheels on y = 0.
- The rims and tyres grouped into four wheel nodes (`wheel_FL`, `wheel_FR`, `wheel_RL`, `wheel_RR`) with the origin at the
  tyre centre, so they roll and steer; set symmetric (the original's axles sat 1 mm apart).
- The three thin "HeadlightInside"/"TurnSignal" plates that the source transform parks in mid-air under the nose dropped.
- The small white rear lamps folded from the head-lamp material into the black trim, leaving exactly one head and one tail
  lamp material, so they light up with the head lamps and the brakes.
- The tall rear wing and the bonnet scoop built from boxes: the source models only the little trunk lip and a flat hood, and
  neither of the two shapes that make the STI read as the STI. The wing's end plates are black, like the spec's livery.
- The source's plain-colour materials regrouped into seven roles (Body WR blue, Rim gold, Rubber, Black, Glass, LampHead,
  LampTail), all double-sided. The windows stay opaque dark: the source has no interior, so see-through glass would show a
  hollow shell (the estate's Glass is see-through because it has one).
- Normals rebuilt smooth, geometry compressed with `EXT_meshopt_compression`.
