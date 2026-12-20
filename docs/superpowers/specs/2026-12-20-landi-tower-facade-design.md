# LANDI tower: façades like the real building (#2358)

## Problem

The LANDI silo tower in Eiken (#81, `game.js` `siloTower`) is one 35.4 × 12.6 × 56 m box with a small head house on the roof. It wears the `stone` role, and `TEX.stone` is a **block-masonry** pattern (`game.js:331`). The real tower is cast concrete, so from up close it reads as a brick wall, not a silo.

## Reference

The user's Street View screenshot (Bahnhofstrasse, Eiken, July 2022, camera at 47.5450578 / 7.9916919, heading 260°, looking up). The camera stands about 33 m east-north-east of the tower centre (game offset +22.9 / −24.3), so the picture shows the **east long face**, north to the right.

What the picture shows:

- **Two volumes** side by side along the long (north–south) axis. The **silo block** on the south is lower, with a pipe **railing on its roof**. The **head tower** on the north is taller and narrower and carries the small head house.
- **Weathered cast concrete**, light grey-beige, with dark **vertical rain streaks** and faint horizontal formwork lines.
- A **corrugated metal canopy** over the loading lane on the east face of the head tower, about a third of the way up. It is a wide flat roof on a dark steel frame, cantilevered out several metres.
- A **ribbed light-grey metal cladding strip**: a tall vertical band on the east face of the silo block, where it meets the head tower.
- **Small dark windows** in irregular groups in the upper half of the head tower, and a row of larger windows plus a door on the ground floor under the canopy.
- A small **concrete platform with a railing** on the silo block at about 6 m.
- The green "Landi" lettering on the silo block. It **stays off**: `docs/07-brands-and-permissions.md` records the tower as "no lettering" (#81), and nothing here changes that.

## Design

A pure module **`silotower.js`** describes the tower as a list of parts in the tower's local frame. Each part is a box: centre `u` (along the long axis, +u = south), `v` (across, +v = east), base height `y`, size `lu × lv × h`, and a role. `game.js` `siloTower` only maps the parts onto the existing `box()` helper, with the tower's rotation. The proportions live in one place and can be unit-tested without a browser.

Proportions (the OSM footprint `w = 35.4`, `d = 12.6`, `h = 56` stay the outer bounds):

| Part | Where | Size |
|---|---|---|
| Silo block | south 62 % of `w` | full `d`, `h − 6` (50 m) tall |
| Head tower | north 38 % of `w` | `d − 2` deep, centred, full `h` |
| Head house | on the head tower | today's 9 × 2.5 m box |
| Roof railing | silo block roof edge | 1.1 m posts plus a top rail, all 4 sides |
| Canopy | east face of the head tower, deck at 14 m | head-tower length + 2 m, projecting 9 m, 0.4 m deck plus a 0.5 m dark edge beam |
| Cladding strip | east face of the silo block, its north 4 m | 0.3 m proud, from 2 m to `h − 8` |
| Platform | east face of the silo block, deck at 6 m | 6 × 2.2 m, 0.3 m deck, 1.1 m railing |
| Windows | head tower, east and west faces | thin dark boxes 0.06 m proud: 3 groups of 2–4 small windows (1.4 × 0.7 m) between 24 m and 48 m, plus 4 ground-floor windows (2.0 × 1.4 m) and 1 door (1.2 × 2.4 m) on the east face under the canopy |

The window layout is a fixed table in `silotower.js`, so the same tower is drawn every time, with no `rr()` call.

**Materials, as new roles** in both `STYLES`:

- `silo`: `TEX.silo`, cast concrete `#bdb8ac` with formwork lines every 2.5 m and dark vertical rain streaks, drawn with a local LCG (seed 2358, the `TEX.concrete` pattern) so the world seed does not move. It is tiled over 8 × 8 m, so the streaks don't repeat every storey. Smooth style: flat `#bdb8ac`.
- `ribMetal`: `TEX.ribMetal`, plain light-grey corrugation (`#cfd3d6` with 2 px darker ribs every 8 px). It is used for the cladding strip and the canopy deck. Smooth style: flat `#cfd3d6`.
- Windows, door, the canopy edge beam and the railings use the existing **`rail`** role with a dark vertex colour (`#2b2f36` / `#3a3f47`). `rail` keeps vertex colours in both styles, so no third role is needed.

Collision stays as it is: one `addOBB` over the whole footprint at full height. The canopy and the platform do not collide, because they are above car height.

## Out of scope

- The "Landi" lettering and any logo (docs/07).
- The grain-elevator mast, conveyor and the neighbouring sheds in the picture.
- Interior, lights at night, the 1952 era (the tower stays hidden there, #1969).

## Testing

- `tests/silotower.test.mjs` (node): the parts stay inside the footprint (except the canopy and the platform, which project east), the head tower is the tallest part and reaches exactly `h`, the silo block is `h − 6`, the canopy deck is at 14 m, every part has a known role, and two calls return identical parts.
- `tests/test_landi_tower.py` (Playwright): the tower still counts once and stops the car. The west-wall ray now expects the role **`silo`** instead of `stone`, because the material change is the point of this issue. Rays from 20 m east of the head tower, swept from 13 to 15 m, hit the canopy (`ribMetal` deck or `rail` edge beam).
