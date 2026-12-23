# Gemeindehaus Sisseln: glass top storey and coat-of-arms relief (#2570)

Date: 2026-12-23 · Status: written unattended (`/enrich --headless`). Two points are open for the maintainer, see "Open questions".

## Why

At the class visit (#1178) the children should recognise the Gemeindehaus. Its 2018 annex is known by a glass top storey running
all round and a round coat-of-arms relief. #2558 (PR#2560) draws plaster window rows only. Video 1 of #2554 should show both.

## What the model has (measured on `assets/landmarks/gemeindehaus-sisseln.glb`, landmark frame)

- **Annex = the west block**, 17.7 x 9.4 m, flat roof at y 32.78, about 9.4 m above the ground: three storeys.
- **Old building = the east block**: hip roof with dormers, eave about 30.5, ridge 34.11. A 0.3 m joint (top 29.07) lies between them.
- **No stepped top storey.** The annex walls run straight up to the roof, so the glass storey is a **facade style**. The GLB stays as it is.
  The model cannot tell whether the real glass stands back under the roof slab.
- `outerWalls` gives the annex as `s0` (u 0-17.7), `w0` (all of it) and the right part of `n0` (u 15.42-33.16; `n0` is one wall over both buildings).
  It does not return the annex's **east face**, which shows above the old eave.
- The upper edges of `s0` and `n0` slope down over the last 2.3 m to the joint. That comes from how the edge is sampled; the roof is flat to the corner.

## Goals

- A continuous glass band on the annex's top storey, on all four sides.
- A round relief with the Sisseln arms on an annex wall.
- Both are data in the landmark's `facade:` block, so a correction is a number, not code.

## Non-goals

- Changes to the GLB, the colliders, `landmarkwalls.js` or the other landmarks. The windows of the old building.
- Shipping or tracing a reference photo.

## Approaches

1. **Two new `facade:` keys, `glassBand` and `relief` (chosen).** They fit the existing overlay, cost no new material for the glass and one small texture for the relief.
2. **Very wide windows in the third row.** No new code for the band, but `n0` spans both buildings, the corners stay plaster and the east face is missed.
3. **Changing the geometry (a recessed storey).** Only right if the real glass stands back. The model is a swisstopo export and a new export would overwrite the change.

## Design

- **`glassBand`**: `drop` (roof edge above the glass, m), `h`, `pitch` (pane width), `frame` (colour), `spans` (wall name to `[from, to]` in metres) and
  `back` (the east face: a corner on `s0`, a corner on `n0`, its own `h`). It hangs from the roof, using the highest edge point within the span. It is made of panes,
  slim posts and a rail above and below. A window it covers is left out; windows on the old part of `n0` stay.
- **`relief`**: `wall`, `u` (m from the wall's left end), `y` (centre above the ground), `d` (diameter). A disc 8 cm in front of the wall, with the arms from
  `infoboardart.js` (`drawArms`, already used on the steles) in a stone-coloured ring. A window it covers is left out.
- A wall name the model does not have is an error naming the wall, not a silently missing band.
- 13 of the 64 windows go (third row of the annex), about 51 stay.

Values:

| Value | Setting | Source |
|---|---|---|
| `spans`, `back` corners | s0 0-17.7, w0 0-9.37, n0 15.42-33.16 | measured on the model |
| `h` 2.4, `drop` 0.45 | one 3.1 m storey less slab and parapet | derived |
| `back.h` 1.3 | what stands clear of the old eave | measured |
| `pitch` 1.5, `frame` `#3c4044` | typical glazing | estimate |
| `relief` s0, u 14.9, y 4.7, d 1.2 | above the entrance, between two windows | **guess, no photo seen** |

## Open questions (maintainer)

1. **Where is the relief?** Which wall, how high, how big, and is it coloured or plain stone? The photos are in the maintainer's local folder; this run could not see them.
2. **Does the glass stand back under the roof slab, and by how much?** Flush glass is planned. A real recess needs approach 3 and a new plan.

## Testing

- Node tests for band placement, removed windows, the east face, unknown walls and the relief.
- A test that keeps the `facade` blocks of `landmarks.yaml` and `index.json` equal.
- Browser test: the facade reports glass panes and a relief mesh.
- World fingerprint: `frame` and `glass` of this landmark change, `relief` is new, nothing else.
