# Windows, doors and wood battens for the Sisseln landmarks (#2558)

Date: 2026-12-23 · Status: method decided by the maintainer in #2558 (way A); details decided by quick-mode enrichment

## Why

The five Sisseln landmarks of #2508 have their real shape and colour but bare walls. At the class visit (#1178, target
2027-01-12) the children should recognise their school from close up too.

## Goals

- Schulhaus, Primarschule (neues Schulhaus), Kindergarten, Turnhalle and Gemeindehaus show windows and one door each.
- Primarschule and Kindergarten show vertical wood battens with shadow joints.
- The style of each landmark stands in `landmarks.yaml`, next to `wall:` and `roof:`.
- Small, shared textures only (iPad 7, #2200).

## Non-goals

Photos as textures, new geometry in the GLBs, lettering, interiors, facades for other landmarks (they get one by adding
the key later), rendering the videos of #2554.

## Approaches

1. **Panels in front of the model's own walls (chosen).** At load, the wall planes are read from the model's triangles.
   Windows are placed on them storey by storey and drawn as one flat mesh from one shared atlas. The battens are a small
   repeating texture on the model's walls.
2. **Call `flatFacadeWalls` / `wallQuads` with the building ring.** They need a footprint ring and one flat top height at
   world-build time. The models have gables, dormers, an annex and a step between two roofs, so the tiles would stick out
   over gables or cut windows.
3. **A table of measured walls per building.** Simple code, but every wall would be typed by hand and go stale on a new
   export.

Kept from the house technique: a storey grid that starts at the door's ground, whole columns per wall (`fitTiles`), and
the rule that a window is left out, never cut.

## Design

**Data.** A `facade:` key per landmark in `landmarks.yaml`, written as one line of JSON (valid YAML). The export script
validates it and copies it to `assets/landmarks/index.json`; `chLandmarksFor` passes it on.

| Key | Meaning |
|---|---|
| `storey` | storey height in m |
| `siding` | `"battens"` for the wood walls, absent for smooth render |
| `windows` | list of `{kind, w, h, sill, every, rows}`; `kind` is `sash`, `square` or `band`, `sill` in m over the storey's floor |
| `door` | `{kind, w, h, at: [E, N]}`; `kind` is `glassdoor` or `niche`, `at` in LV95 |

**Module `landmarkfacade.js`** (pure, no three.js, no DOM):

- `wallPlanes(pos)` groups the upright triangles into walls. A corner may lie 0.1 m off the plane. Measured reason: the
  Gemeindehaus's two south walls lie about 0.2 m apart; with 0.25 m they merge and windows end up buried, with 0.04 m the
  Kindergarten's west wall splits into two and gets double windows.
- `facadePanels(pos, facade, groundAt)` places the door, then the windows. A window is left out when the ground covers it,
  when it does not lie fully on its wall (gable, eave, step), when the door is in its way, or when there is no open air in
  front of it (behind the Turnhalle's annex, above the next roof).
- `panelGeometry(panels)` and `battenUv(pos)` give the vertex data; `drawFacadeAtlas(g)` and `drawBattens(g, w, h)` paint
  the textures without the world's seeded random numbers.

**Game.** The landmark loader adds the panels as one child mesh `facade` per landmark, 5 cm in front of the walls. The model's
own mesh keeps its vertices, so its fingerprint entry does not change.

**Textures.** One 512x256 atlas and one 128x128 batten tile for all five buildings, about 0.8 MB of GPU memory with mipmaps.

**Doors.** An Overpass query on 2026-12-23 found no `entrance=*` node on any of the five buildings, so the issue's fallback
applies. The spots were read from the SWISSIMAGE orthophoto:

| Building | Door | What the orthophoto shows |
|---|---|---|
| Schulhaus | east wall | the roofed walk along the yard starts here |
| Primarschule | north wall, near the inner corner | the roofed walk ends here |
| Turnhalle | west wall of the annex | a small porch towards the yard |
| Gemeindehaus | south wall, beside the step | a paved stub leads from the footpath to the wall |
| Kindergarten | west wall | a paved path from the playground (there is a second path on the street side) |

**Measured result** (probe with the real models and the terrain file): 96 panels on the Schulhaus, 59 on the Primarschule,
12 on the Kindergarten, 50 on the Turnhalle, 86 on the Gemeindehaus. That is 606 triangles in five draw calls.

## Testing

Node tests on small made-up buildings (gable, annex, slope, sliver, door), a sync test between `landmarks.yaml` and
`index.json`, a browser test on the real models through `__mm.landmarkFacade(id)`, and the world fingerprint with five
new entries.
