# House numbers keep off windows (#2349)

## Problem

The blue plate "11" of Hauptstrasse 11 in Stein (`bldg 171822842`) hangs over a window. `wallPlate()` (`world.js`) puts
a plate 1 m in from the right end of the wall, and `game.js` puts it at `max(base + 2.4, ground + 1.8)`. Neither knows
where the wall's windows are.

## Measured

Node probe over all buildings with a number, on synthetic level ground (not the real terrain), wall grids rebuilt from the game's own helpers:

| World | Numbered | Plate overlaps a window or door today | With this design |
|---|---|---|---|
| Hochrhein | 4868 | 3684 | 0 |
| Ehrendingen | 205 | 163 | 0 |

With the design 3986 of the 4868 plates keep their full size, 823 shrink to 0.8 and 53 to 0.6. Six get no computed spot
(two buildings with their own model, four whose footprint edge runs askew to the drawn box) and keep today's place.
On an artificial 11 % slope everywhere, 51 of 4868 find no free spot and keep today's place; no placed plate overlaps.

## Goal and non-goals

- Every plate with a computed spot covers no window, shutter, door or garage door. It hangs next to the front door or on a
  pier at eye level, else on the plaster above the door or the ground-floor windows.
- A building with no known wall grid, or with no free spot, keeps today's place, which can still lie on a window.
- Unchanged: which wall carries the plate (#557, the footprint edge facing the address's street), the plate's look, the
  plates of landmarks and of buildings with their own model (Bodenackerstrasse 6, Winkelackerstrasse 10).
- Not in scope: plates that are hidden inside a gable house because its footprint edge lies behind the drawn box.

## Approaches

1. **Work out the wall's openings in a pure module and look for a free spot (chosen).** Works for deferred houses, is
   node-testable over the whole world, and costs nothing per frame. It repeats the wall grid's inputs, so a browser check compares
   its grid with the one the game drew.
2. Record the openings while the walls are drawn and place the plates from that. No second calculation, but far houses are
   drawn later (#2200), so their plates would move or wait.
3. Only raise every plate to a fixed height between the storeys. One line, but storeys differ per house (2.2 to 3.5 m, on
   the door's ground), so many plates would still hit a window, and none would hang by the door.

## Design

New module `houseplate.js` (no three.js, no DOM). For a building and the street point:

1. Take the footprint edge `wallPlate` uses today (`plateEdge`, split out of it) and the drawn wall behind it: the box face for a
   pitched roof, the edge itself for a flat one.
2. List that wall's openings: windows from the storey and column grid (`facadeRows`, `facadeColumns`, `wallRowStart`, `fitTiles`),
   the front door, the own house's garage door. Where the windows sit inside a texture tile is one table, `WALL_WINDOWS` in
   `facadetiles.js`, shutters and sills included.
3. Search, first hit wins:
   - eye level (centre 1.8 m over the ground), full size, then 0.8;
   - above an opening, lowest first, at 1, then 0.8, then 0.6.
   At each height take the free place nearest the door; on a wall without a door, nearest today's spot at the right corner.
4. Nothing free, or no grid known: today's spot.

The reported house has photo shutters that touch each other, so there is no pier. Its "11" goes centred above the front door,
2.4 m over the ground.
