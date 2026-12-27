# Zürich road ribbons: rows of vertices across the carriageway (#2741): design

Scope: `poc/webgpu-zuerich/`. The Hochrhein game is untouched.

## Intent

Ground shows through the middle of wide roads, first seen in the Stampfenbachstrasse at the Wasserwerkstrasse junction
(x -75, z -1136). The road ribbon has vertices only at its two edges, so over crowned ground its middle is a chord that lies
under the terrain. The carriageway has to follow the ground across its width as it already does along its length.

## Measured (2026-12-27)

Offline, with the committed data: the ribbon as `roadRibbon` builds it against the drawn 4 m ground. "Sections" are the 2 m
pieces of a road. Sample: 60 to 62 of the 345 tiles, spread over the frame; stretches at tunnels and cuttings left out.

| Rows across | Ribbon vertices (sample) | All roads: sections with ground showing | Roads over 9 m: sections | Roads over 9 m: area |
|---|---|---|---|---|
| edges only (today) | 188 158 | 6.5 % | 29.8 % | 11.4 % |
| one centre row over 9 m | 191 199 | 6.0 % | 10.3 % | not measured |
| every 4 m or less | 266 331 | 3.9 % | 7.9 % | 0.9 % |
| **every 3 m or less** | 315 062 | 2.8 % | 6.5 % | 0.7 % |
| every 2 m or less | 391 454 | 2.1 % | 4.9 % | 0.6 % |

- Whole frame: 1 001 806 ribbon vertices today, 1 651 753 with rows every 3 m. Heaviest tile `14_6`: 9 422 to 15 472.
  Largest single road: 658 to 1 172 vertices.
- The reported spot (road `529381446`, 11.1 m wide, within 60 m): ground over 20.3 % of the sampled ribbon today, up to 0.107 m;
  with rows 1.3 %, up to 0.059 m. With the road bed of PR#2738: 9.5 % today, 0 % with rows.
- What stays is ground that breaks between two rows, mostly at the foot of banks and walls.
- At (-70.5, -1140.6) the drawn terrain stands 0.33 m over the ribbon's edge. That is the cutting's lift of the grid
  points behind its wall, not the chord: `heightAt` there is 30.25, the drawn surface 30.58. No row changes it.

## Behaviour

- A ground road's ribbon has a row of vertices at least every **3 m** across: up to 3 m wide none between the edges, a 4 m to 6 m
  road one, a 9 m road two, the 11.1 m Stampfenbachstrasse three. Each row lies on the road's ground plus `ROAD_LIFT`, like the edges.
- All ground roads, not only those over 9 m: narrow roads have the same fault, and they are most of the network.
- Bridge ribbons keep two rows: a deck is level across.
- The edges do not move, so sidewalks, the edge posts of the metre grid and the patrol's edge check read what they read today.
- Two tiles still meet without a gap at their edge: a row's height depends on its place only.
- Zebra stripes, bike lanes and tram rails are cut to the ribbon's triangles (#1902), so they follow the new surface.
- The wet-road uv still runs 0 to 1 across and in metres along.

## Approaches

- **Rows across, chosen.** The road lies on the ground, where the car's wheels are. Costs vertices.
- The highest ground across the width: no extra vertices, but the road then floats over the ground at one side, and the wheels
  sink into it. At a bank it would lift the road by a metre and more.
- Rows plus a small raise where ground still shows (up to 0.1 m): measured. Raising the edges too breaks the tile seams and the
  edge checks; raising only the inner rows brings sections over 9 m from 7.1 % to 5.9 % (60-tile sample). Not worth it.
- A row every 2 m: 24 % more vertices than every 3 m for 1.6 points on wide roads.

## Limits

- `roadRibbon` keeps two vertices per cross-section unless asked: the streams, the patrol and the metre grid read it that way.
- A build step stays within its budget (`zuerich-step-work.js`), so the lift counts its ground samples in chunks.

## Non-goals

- The 0.33 m lift behind the cutting wall and the sidewalks on the bank (#2726, PR#2738).
- Ground that breaks between two rows.
- The new patrol kind: it is written down as proposed, not built.
