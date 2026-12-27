# Zürich Aqui-Brunnen as a green wall (#2732): design

Scope: `poc/webgpu-zuerich/`. The Hochrhein game is untouched.

## Intent

The trough drawn on the Hürlimannplatz (x -1245, z 806) does not exist. The city's fountain no. 1237, "Aqui-Brunnen", is a
free-standing green concrete wall with water. Draw that wall there.

## Measured (2026-12-27)

- **Photo:** [Hurlimann fountain](https://commons.wikimedia.org/wiki/File:Hurlimann_fountain_-_panoramio.jpg) (Wikimedia
  Commons, 2010, described as "Aqui-Brunnen auf dem Hürlimann-Areal in Zürich"). A plain blue-green concrete slab, one block,
  four upright slots at its foot, a low sill in each slot. No basin, no trough.
- **Aerial image:** swisstopo SWISSIMAGE 10 cm, state 2025. The wall still stands. Its shadow shows the four slots.
- From the aerial image: **7.2 m long, 0.5 m thick**; its long axis runs from west-south-west to east-north-east, angle
  **-0.171 rad** in the game frame (x east, z south). Its centre is within 0.2 m of the city's point.
- Slots: 0.6 m wide, centres at **-1.95, -0.4, 1.15, 2.7 m** along the wall from its centre, east positive. The blank part is at
  the west end.
- Height is an **estimate of 3.7 m**, from the photo's perspective and the shadow lengths (3.5 to 4 m). Slot top 1.4 m and sill
  0.25 m follow from the same proportions. The surface model does not contain the wall.
- `material_trog` contains "wand" in 1 of 1286 records. "grün" occurs in five, so it must not become a material word.
- No car road is within 15 m, so today's row has angle 0. The committed tile `12_8` holds it as `[-1245.3, 806, 0, 0, 2, 1]`.

## Behaviour

- **Kind 3, wall:** a fountain whose `material_trog` contains "wand" and that has neither figure nor column.
- **Placement:** the measured angle belongs to fountain 1237 and is keyed by its number. Such a fountain stays on the city's
  point: no alignment with a street, no push off the road. A future wall without a measured angle is placed like a trough.
- **Shape:** the slab with four see-through slots, blue-green. In each slot a sill in the material colour (concrete) with a
  still water surface on it when the fountain runs. The foot goes 0.3 m into the ground, so a slope opens no gap.
- **Collision:** the car hits the full 7.2 x 0.5 m footprint, slots included.
- **Data:** row 1237 changes its kind from 0 to 3 in `data/fountains.json` and in tile `12_8`. All 975 fountains stay.
- `__poc.tiles.fountains(id).byKind` gets a fourth entry for walls.

## Approaches

- **A wall kind, chosen:** right shape at the right place, and the fountain count stays 975 for #2686.
- Leave it out: smaller, but removes a real fountain whose shape is now known, and changes the count.
- A landmark model: a GLB and its loading path for one box with four holes.

## Non-goals

- The 248 records without `material_trog` stay troughs.
- Moving water, spouts, the wall's formwork texture, and new material codes.
- Brunnen-Sammler labels (#2686). Its plan knows three kinds; whichever lands second adds the wall.
