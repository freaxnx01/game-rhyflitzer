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
