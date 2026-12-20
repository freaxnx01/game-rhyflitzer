# Winkelackerstrasse 10, Sisseln: the wood-clad house as its own model (#2359)

## Problem

OSM building **1326045746** (Winkelackerstrasse 10, Sisseln, built 2021) is drawn like any other house: a plaster
gable house with `h` 12 m and `roof: gable`, so the game shows a generic pitched house in random plaster. The
real building is a modern flat-roofed house: two storeys clad in brown wood-look boards, a wide projecting roof
slab, a set-back top floor, solar-panel railings and a covered corner terrace. It stands at the west road
(Hauptstrasse side) by the junction, and players drive past it.

## Reference

- 4 photos by the user (2026-12-20, WhatsApp), attached to the issue.
- Street View 47.5533468, 7.9930253, heading 81° (camera ~17 m west of the house, in game x 1949 / z -319,
  looking east at the west face).
- The swissSURFACE3D 2020 tile (2641-1267) still shows bare ground here (the house is from 2021), so **no
  measured heights**: the layout below is read off the photos and kept in the OSM rect.

What the photos show:

| Part | Look |
|---|---|
| Ground and 1st floor | brown vertical wood-look boards; wide windows with lowered **grey roller blinds** and a thin white sill |
| East side | light-grey **concrete**, full height, incl. the top floor (user: the grey side is east, the rear) |
| Over the 1st floor | a white **roof slab** projecting ~0.8 m on every side |
| Top floor | wood boards over the northern part, set back from the west and south edges; flush with east and north |
| Roof terrace | solar-panel railing (dark cells) along the slab's west and south edges |
| South-west corner | a covered **loggia** over two storeys, open to the road (not to the Hallenbad in the north; user review of the first preview): a 1st-floor balcony with a solar-panel railing, a white corner post |

## Design

Same pattern as the LANDI tower (#2358, `silotower.js`): a pure module lists box parts in the house's own frame,
and `game.js` draws them with `box()`.

- **New module `winkelacker10.js`**: `WINKELACKER10` (id, heights), `isWinkelacker10(b)`, `winkelToWorld(X, Z, rot, u, v)`
  (the same frame as `siloToWorld`) and `winkelackerParts(rect)`. Pure: no three.js, no DOM, no random calls.
- **Frame:** the OSM rect `[cx, cz, w, d, rot]`; u along w, v along d. The module works out from `rot` which sign
  of u is north and which sign of v is east, so the parts land on the right faces whatever way the rect is turned.
- **Base:** the ground at the middle of the street (west) front. The game terrain there lies ~1.1 m above the lowest
  ring point (measured: 21.05 vs 19.96), so standing on the lowest point put the street windows almost on the ground
  (second review).
- **Heights** (m over the base): a 0.6 m plinth, storeys 3.0 m from there, body top 6.6, roof
  slab 6.6–6.95 (overhang 0.8), top floor 6.95–9.85, its roof slab 9.85–10.15 (overhang 0.3), railings 1.0 m. The
  boxes reach 2.4 m below the base (`SINK`), so the 3 m storey grid of the façade tile starts exactly at the plinth top
  and the ground-floor windows sit ~1.5 m above the ground (the first preview had them almost on the ground).
- **Body:** two wood boxes that leave out the loggia (5 m along the south edge, 4 m in from the west edge).
- **Top floor:** the northern part down to 1 m south of the centre, from 4 m in from the west edge to the east edge
  (opposite the loggia, as in the user's photo from the road).
- **Concrete:** a 0.1 m concrete skin box on the east face of the body and of the top floor, 0.05 m proud so it
  never z-fights the wood behind it.
- **Loggia:** a 1st-floor balcony slab (0.25 m) with solar railings on its two open sides, one white corner post.
- **Roof terrace:** solar railings along the slab's west and south edges.
- **Windows:** separate 1.8 × 1.4 m panels 0.03 m proud of the wall, about one per 4.5 m along each wood face, evenly
  spread and never nearer than 1 m to a face end (the first previews printed them into a repeating wall tile, which
  put windows against the corners), sill 0.9 m over each storey floor. None on the concrete side or inside the loggia.
- **Materials:** four new canvas textures next to `TEX.wood` and four roles in both `STYLES`:
  `woodFacade` (boards only), `blindWindow` (lowered grey blinds, white sill), `solarRail`
  (dark cells, thin light frame) and `exposedConcrete` (light grey, formwork joints). White slabs use the existing
  `plasterWhite` role. The textures use their own seeded LCG, never `rr()`/`rnd()`: the shared seeded sequence
  must stay what it is for every later building.
- **Hook:** in `osmBuildingDraw`'s pitched branch, right after `if (landmarkReplaces(b, base)) return;`, so every
  `rr()`/`rnd()` draw of that branch still happens first. `stageTwoHouse` excludes the house, like Bodenacker 6.
  The solid is one OBB over the rect up to the slab top.
- **Data unchanged:** `roof: gable` and `h` 12 stay in the world file; the model replaces the drawing only.

## Not in scope

- Exact window positions per face: one window per 4.5 m tile is close enough at driving distance.
- The grey wall's own small windows, the awning, the garden wall and hedges.
- A general "photo façade" path (#1396) and the "my house" feature (#1340).

## Testing

- `tests/winkelacker10.test.mjs` (node): parts and their world positions (concrete east of the centre, top floor
  north, loggia south-west), heights, no part outside the rect plus overhangs.
- `tests/test_winkelacker_house.py` (Playwright): the model counts itself once; a ray from the west at body height
  hits `woodFacade`, one from the east hits `exposedConcrete`; a ray from the west at the top floor's height over the
  southern half passes over the roof (no top floor there).
- The world fingerprint is re-recorded (the house changes the built world).
