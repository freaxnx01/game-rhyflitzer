# Sisseln school buildings, gym and Gemeindehaus as landmarks (#2508)

Date: 2026-12-23 · Status: decisions taken by the maintainer in conversation (2026-12-22)

## Why

At the class visit (Schule Sisseln Dorf, target 2027-01-12, #1178) the 4th-graders should recognise their own school at once.
Today these buildings are generic OSM extrusions with random plaster colours; the Turnhalle is 3.4 m high instead of 9.4 m.

## Decisions

- **Five landmarks** from swissBUILDINGS3D 3.0, `mode: block`, already exported (Draco GLBs, 1.5-2.3 KB each) on branch
  `data/2508-school-landmarks`: Gemeindehaus (opposite the Fridolinskapelle), Schulhaus, neues Schulhaus (Primarschule),
  Turnhalle (Mehrzweckhalle), neuer Kindergarten.
- **The Schulhaus** uses the whole swisstopo building (EGID 586434), which includes a wing OSM maps separately; both OSM ways
  are replaced.
- **Real colours, approach A:** each `landmarks.yaml` entry gets `wall:` and `roof:` hex colours. The export script carries
  them into `assets/landmarks/index.json`; the game's landmark loader (game.js ~3403, today fixed `#ece6da` / `#5d4a40`) uses
  them when present, the old defaults otherwise. Approaches B (colours in `chlandmarks.js`) and C (colours baked into the GLB)
  were rejected: B splits shape and colour across two files, C turns every colour fix into a re-export.
- Colours come from the maintainer's photos, the sisseln.ch Gemeindehaus photo and the SWISSIMAGE orthophoto (roofs). One
  wall and one roof colour per building; window frames and cladding detail are out of scope.

| id | OSM ways replaced | wall | roof |
|---|---|---|---|
| gemeindehaus-sisseln | 171822808 | `#d8d6d2` | `#847668` |
| schulhaus-sisseln | 171822721, 199616274 | `#eeeeec` | `#7f6b60` |
| neues-schulhaus-sisseln | 282842878 | `#aaa392` | `#826859` |
| turnhalle-sisseln | 171822870 | `#e3d5b7` | `#98a0aa` |
| kindergarten-sisseln | 282842923 | `#9c9a95` | `#908270` |

## Non-goals

- Facade photos/textures (no usable Mapillary coverage on Schulhausstrasse).
- The old Kindergarten, the Hallenbad.

## Acceptance

- The five models stand in place of their OSM buildings (no double geometry, colliders up to the model top as for the
  chapel), with the colours above; existing landmarks keep their default colours.
- `CREDITS.md` / `srcUseBuildings` name the new landmarks; landmark tests updated (`tests/test_ch_landmarks.py` replaced
  list, `tests/chlandmarks.test.mjs`, `tests/test_credits.py`, `tests/test_house_facades.py`, `tests/test_jump.py` J-list).
- GPU screenshots from the Schulhausplatz and from the chapel before merge.

## Facades: windows, doors, cladding (#2558)

Derived from the maintainer's photos (drone overview, Primarschule, Kindergarten), the sisseln.ch Gemeindehaus photo (reference only, nothing copied)
and SWISSIMAGE; walls identified by compass side (the buildings are turned about 5 degrees). Wall lengths are measured on the models. `landmarks.yaml`
`facade:` carries the result into `index.json`; `landmarkwalls.js` reads the walls off the loaded GLB, `landmarkfacade.js` lays out the openings.
Ground floor row: sill above the ground, height; `bay` = window pitch in metres.

| Building | Storeys / style | Wall (length) | Openings | Confidence |
|---|---|---|---|---|
| Gemeindehaus | 3 (west block; hip-roof east block shows 2), plaster, roller shutters on every third window | s0 (18.7), s1 (14.6), n (33.2) | windows 1.1 x 1.55, sill 0.85, bay 2.5; glass double door 3.0 x 2.6 with GEMEINDEHAUS lettering at 84 % of s0 (east end of the west block, facing the paved court) | windows medium (photo), entrance position low-medium |
| Gemeindehaus | | e, w (9.4) | same windows, bay 3.0 | low (no photo, pattern of the long walls) |
| Schulhaus | 3 storeys under saw-tooth dormers, plaster | e (29.5, Pausenplatz) | 8 wide windows 2.0 x 1.7 per floor (bay 3.3), 6 dormer-gable windows (one under each apex), door 2.2 m at 10 % | high (drone photo) |
| Schulhaus | | w (29.4) | same pattern | low (not visible on any photo) |
| Schulhaus | | n, s (10.5) | 2 windows per floor, 2 floors | low |
| Primarschule | 2, timber battens | s (31.3) | 8 square windows 2.0 x 1.9 per row in deep (0.4) dark-grey frames, sills 0.7 / 4.1; glass entrance 2.6 x 3.0 at the east end | high (photo 3) |
| Primarschule | | e (14.0) | 2 box windows 2.6 x 2.6 per row, frames standing out 0.5 m | high (photo 3, drone photo) |
| Primarschule | | n (20.4, 10.7), w (21.2) | same rows as the south wall (w with bay 6) | low |
| Kindergarten | 1, open grey slats | w (20.9) | one framed window 1.3 x 1.3 at the left, entrance niche 2.6 x 2.3 in the middle (dark box frame, orange back wall) | medium (photo 4; west chosen because the building faces the school yard) |
| Kindergarten | | e (20.8) | ribbon window 4.0 x 1.0 behind the slats | low |
| Turnhalle | low west block 1 storey, hall ribbon above | w (30.1, the low block) | windows 1.5 x 1.7 at bay 3.8, door 2.2 m at 80 % of the second west wall | medium |
| Turnhalle | | e (40.0) | hall ribbon: 3.2 x 1.3 windows at 5.2 m, bay 5 | medium (drone photo, typical Mehrzweckhalle) |
| Turnhalle | | s, n (end walls) | one window row at 3.4 m, bay 4 | low |

Overlay quads stand 3 cm outside the model wall (framed windows up to 0.5 m), colliders are unchanged. Textures: a 128 x 256 batten tile (1 m x 2 m, 8 battens at
the real 12.5 cm pitch) and a 320 x 128 glass atlas, drawn on a canvas, a few KB. Walls without a listed side get no openings.
