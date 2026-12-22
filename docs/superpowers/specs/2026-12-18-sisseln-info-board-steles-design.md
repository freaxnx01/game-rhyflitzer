# The Sisseln info boards as the real steles (#2126)

## Intent

The two LED info boards at the Sisseln village entrance and exit (#750) were built without a photo. They are a flat
housing on two posts (`infoboard.js` `BOARD`, built in `game.js` `infoBoardsBuild`, ~line 2099). The maintainer
filmed the real boards (2026-12-15) and measured both positions (2026-12-18). The game's boards should look like the
real ones and stand where they really are. Players from Sisseln should recognise them.

## Reference

- Frames from the maintainer's video: `docs/ai-notes/feedback/2026-12-15-info-boards/board-1.jpg` … `board-4.jpg`.
- Measured positions are in the issue comment of 2026-12-18 (WGS84 → LV95 → game frame).

## What the real board looks like

Both boards are built the same.

- **Stele**:
  - a tall flat slab, light grey/silver metal;
  - about **2.9 m high, 1.2 m wide, 0.3 m deep**;
  - on a low **concrete plinth** (about 0.15 m high, a little larger than the slab), in a gravel bed.
- **Front** (faces the traffic entering the village):
  - top: the **Sisseln coat of arms**, a green shield with a white diagonal river from the upper right to the lower left
    and a second white river joining from the lower left. The upper-right corner holds a white three-pronged fish spear.
    Next to it, "Gemeinde" (small) over "**Sisseln**" (large), dark grey.
  - along the slab: "**Herzlich willkommen**", vertical, reading bottom to top, dark grey;
  - bottom third: a **blue wave**, two tones of blue with a white line, across the full width.
- **Back**: the same coat of arms, "Gemeinde Sisseln" and blue wave, and "**Auf Wiedersehen**" vertical.
- **Narrow sides**: plain grey with ventilation grilles at the top and the bottom (a texture is enough).
- **LED screen**:
  - landscape, about **1.5 m × 1.0 m**, about 0.12 m deep;
  - hangs on the upper half, its top edge about 0.4 m below the top of the slab;
  - lies over the front face and **sticks out sideways past the slab edge on the road side**, about half its width beyond
    the slab;
  - only the front is a screen; its back is plain grey metal like the slab.

## Decisions (maintainer, 2026-12-18)

1. **Screen content**: today's pages stay (welcome, date and time, Gemeinde, school way; `PAGES` in `infoboard.js`).
   Add **one Advent page**, shown only from the first Sunday of Advent to 24 December:
   - text "Wir wünschen eine schöne Adventszeit" (en: "Have a lovely Advent season");
   - a simple drawn **Advent wreath** whose lit candle count follows the Advent week (1–4);
   - in colour, on a warm background, unlike the dark LCD pages.

   Further content comes later with #2129 (controllable display).
2. **Screen side**: the screen sticks out **towards the road**.
   - The board faces the oncoming traffic (`boardYaw`, local +z against `approach`) and stands on the driver's right
     (`infoboard.js` comments). So the road lies on the board's local **−x** side.
   - Check this against the asphalt at both boards; the test below pins it.
3. **Detail**: the coat of arms, the lettering and the wave are **recognisable but simplified**.
   - They are drawn on canvas textures, readable from a passing car, not a photo.
   - The coat of arms is the municipality's public emblem; draw it, do not copy an image file.

## Positions (measured)

| Board | Game x / z today | Measured game x / z | Change |
|---|---|---|---|
| east (Hauptstrasse near Bodenackerstrasse 6) | 2056.73 / −306.92 | 2058.1 / −310.6 | 4 m |
| west (near the Smile-Kreisel) | 1367.05 / −147.46 | 1343.0 / −146.6 | 24 m west |

- Use the measured position as the **foot of the stele**.
- If it falls on the asphalt or in the road's margin, move it straight off the road until the plinth clears the asphalt
  by at least 0.5 m (the #750 rule was 1.2 m from the asphalt). Log the final position.
- The `approach` vectors stay as they are unless the new west position sits on a different road direction.

## Builder-check calls (operator, 2026-12-18)

- **Advent page in the rotation:** the page list depends on the date.
  - A pure `pagesFor(date)` returns today's four pages, plus the Advent page **appended at the end** while
    `inAdvent(date)` holds.
  - `pageIndex(t, date)`, `pageLines(index, date)` and `boardKey(index, date)` take the date and index into
    `pagesFor(date)`. `boardKey` includes the page count, so the board redraws when the Advent page appears or goes.
  - Uses the player's local device date, as the clock page already does.
  - Tests pin fixed dates: node tests call the pure functions with constructed dates. The page test reads the page count
    from the debug hook instead of a hard-coded `% 4` (an intended behaviour change, not a weakened check).
- **Position vs. rule:** the maintainer's measured spot wins for the position.
  - The board keeps facing the traffic entering the village.
  - The screen goes to the side **nearer the road centreline**, computed from the road data at each board, not assumed.
    The expectation is local −x, and the test pins "screen end nearer the road than the slab centre".
- **Clearance:** the plinth clears the asphalt by at least 0.5 m. The screen may overhang the road margin, but its
  outer edge stays at least 0.3 m off the asphalt.
- **Collision:** the current boards have none (`infoBoardsBuild` adds no collider); none is added.

## Constraints

- Buildless vanilla JS + three.js. No new dependencies, no image files for the stele graphics (canvas only).
- The boards stay **modern**: hidden in 1952 (`ERA_COLLECT` → `ERA.group`, #1240), as today.
- Page logic stays pure in `infoboard.js`. The Advent date rule is a pure function, testable with `node --test`.
- The LED canvas is redrawn only on a page or minute change (`boardKey`), as today. The stele textures are drawn once.
- The screen stays unlit (`MeshBasicMaterial`); the stele is lit like the other street furniture.
- de/en strings for the Advent text via `strings.js`.
- The world fingerprint changes (new geometry): re-record per the repo's routine (`RECORD_WORLD_FINGERPRINT=1`, then
  `=2`). Only `geo/` keys of the boards may change; `hand` and `ehrendingen` stay unchanged.

## Goals

- Standing next to either board in the game, it reads as the same object as in the video.
- Both boards stand within about 1 m of the measured positions (or at the logged corrected spot), off the asphalt.
- The screen sticks out towards the road and shows today's pages, plus the Advent page in Advent.

## Non-goals

- Controlling the display (#2129) or player text (#810).
- Night lighting or glow on the stele.
- Collision changes beyond what the current boards have.

## Anti-goals

- A photo texture or a copied coat-of-arms image.
- A screen readable from the back.
- A board standing on the road or floating above the ground.

## Left to the builder

- Exact canvas sizes and the layout of the coat of arms and lettering, within the proportions above.
- Mesh construction (boxes plus planes, or one textured box per part).
- How the Advent page is drawn (a few circles and candle rectangles are enough).
