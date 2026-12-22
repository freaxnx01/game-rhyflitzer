# LANDI tower: façades like the real building (#2358)

## Problem

The LANDI silo tower in Eiken (#81, `game.js` `siloTower`) is one 35.4 × 12.6 × 56 m box with a small head house on the roof. It wears the `stone` role, and `TEX.stone` is a **block-masonry** pattern (`game.js:331`). The real tower is cast concrete, so from up close it reads as a brick wall, not a silo.

## Reference

The user's Street View screenshot (Bahnhofstrasse, Eiken, July 2022, camera at 47.5450578 / 7.9916919, heading 260°, looking up). The camera stands about 33 m east-north-east of the tower centre (game offset +22.9 / −24.3), so the picture shows the **east long face**, north to the right.

What the picture shows:

- **Weathered cast concrete**, light grey-beige, with dark **vertical rain streaks** and faint horizontal formwork lines.
- A **corrugated metal canopy** over the loading lane on the east face of the north part, cantilevered out several metres on a dark steel frame, with two storeys of ground-floor windows and a door under it.
- A **ribbed light-grey metal cladding** on the narrow part between the two blocks.
- **Small dark windows** in irregular groups in the upper half of the north block.
- A small **concrete platform with a railing** low on the south block's east face, and a pipe **railing on the south block's roof**.
- The green "Landi" lettering on the south block. It **stays off**: `docs/07-brands-and-permissions.md` records the tower as "no lettering" (#81), and nothing here changes that.

## Measured layout (swissSURFACE3D 2020, 0.5 m)

The proportions come from the swissSURFACE3D tile 2641-1266, which is in the local cache, sampled on a 1 m grid in the tower's frame. Taking swissBUILDINGS3D was the first idea, but its Eiken tile is not cached, and parsing it takes ~4.5 GB and 20 min. The DSM gives the same heights. The OSM footprint (w197688923) has the same wide–narrow–wide outline: its notch is the recessed middle.

From north to south, with heights over the ground (304.4 m):

| Part | Length | Depth | Height |
|---|---|---|---|
| North block | 15.0 m (43.5 %) | full 12.6 m | ~53 m, with a 6 m wide **core** rising to ~57 m over its southern 11 m, and a small roof house on it |
| Middle (recessed) | 7.0 m (20 %) | ~7 m (55 %), centred | ~56 m |
| South block | 12.9 m (rest) | full 12.6 m | ~57 m |
| Canopy | along the north block | 7 m out from the east face | deck at ~7 m |

The DSM puts the whole tower about 11 m further north than the OSM footprint (z 600–635 vs 610–646). The game places everything from OSM, so the tower **keeps its anchor**: only the proportions are taken from the DSM. The offset is noted separately, not fixed here.

## Design

A pure module **`silotower.js`** describes the tower as a list of parts in the tower's local frame. Each part is a box: centre `u` (along the long axis, +u = south), `v` (across, +v = east), base height `y`, size `lu × lv × h`, a role and a colour. `game.js` `siloTower` only maps the parts onto the existing `box()` helper, with the tower's rotation, through `siloToWorld`. The proportions live in one place and can be unit-tested without a browser. The anchor gives `w = 35.4`, `d = 12.6`, `h = 56`. The heights are `h − 3` (north block), `h` (middle, core) and `h + 1` (south block).

| Part | Where | Role |
|---|---|---|
| North block | north 43.5 % of `w`, full `d`, `h − 3` | `silo` |
| Core | 6 m wide, centred on the north block, from 4 m south of its north end to the middle, up to `h` | `silo` |
| Roof house | 4 × 3 × 2 m on the core | `silo` |
| Middle | next 20 % of `w`, `0.55 d` deep, centred, `h` | `ribMetal` |
| South block | the rest of `w`, full `d`, `h + 1` | `silo` |
| Roof railing | south block roof edge, 1.1 m | `rail` |
| Canopy | east of the north block: deck at 7 m, 7 m out, the block's length; dark edge beam | `ribMetal`, `rail` |
| Platform | south block east face, deck at 4.5 m, 6 × 2.2 m, railing | `silo`, `rail` |
| Windows | north block, east and west faces: 5 groups of small windows (1.4 × 0.7 m) between 24 m and 48 m. Under the canopy: 4 ground-floor windows (2.0 × 1.4 m), 4 first-floor windows at 4 m and a door | `rail` |

The window layout is a fixed table in `silotower.js`, so the same tower is drawn every time, with no `rr()` call.

**Materials, as new roles** in both `STYLES`:

- `silo`: `TEX.silo`, cast concrete `#bdb8ac` with formwork lines every 2.5 m and dark vertical rain streaks, drawn with a local LCG (seed 2358, the `TEX.concrete` pattern) so the world seed does not move. It is tiled over 8 × 8 m. Smooth style: flat `#bdb8ac`.
- `ribMetal`: `TEX.ribMetal`, plain light-grey corrugation (`#cfd3d6`, ribs every 8 px). It covers the middle part and the canopy deck. Smooth style: flat `#cfd3d6`.
- Windows, door, the canopy beam and the railings use the existing **`rail`** role with dark vertex colours.

Collision stays as it is: one `addOBB` over the whole footprint at full height. The canopy and the platform do not collide.

## Out of scope

- The "Landi" lettering and any logo (docs/07).
- The grain-elevator mast, conveyor and the neighbouring sheds in the picture.
- Interior, lights at night, the 1952 era (the tower stays hidden there, #1969).

## Testing

- `tests/silotower.test.mjs` (node): the three blocks fill the footprint length, the heights are `h − 3` / `h` / `h + 1`, the middle is `0.55 d` deep, the canopy deck is at 7 m on the east side of the north block, every part has a known role and colour, and two calls return identical parts.
- `tests/test_landi_tower.py` (Playwright): the tower still counts once and stops the car. The west-wall ray is aimed at the south block's centre and now expects the role **`silo`** instead of `stone`, because the material change is the point of this issue. A west ray at the middle expects `ribMetal`. Rays from 20 m east of the north block, swept from 6 to 8 m, hit the canopy (`ribMetal` deck or `rail` edge beam).
