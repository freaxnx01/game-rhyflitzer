# Zürich PoC: junctions and traffic lights from OSM (#1578): design

Status: approved in quick/headless enrichment (no human review before dispatch; see the Assumptions in #1578).

## Intent

The maintainer wants the Zürich PoC (`poc/webgpu-zuerich/`) to read as a real city at street level: signalled
junctions with masts and lamps that change, yellow pedestrian stripes, stop lines, and junctions that look like one
paved surface instead of ribbon ends poking past each other. It is the visual and timing groundwork for the later rule
layer (red-light detection) and for ambient traffic (#362 and its follow-ups), so the phase logic must be one pure,
reusable function.

## Scope

In: the issue's **stage 1 (Visible)** and **stage 2 (Switching)**.

Out (follow-ups, not built here):

- Stage 3, red-light detection (HUD hint or patrol finding). It builds on the `phaseAt` function of this design.
- AI traffic that stops at red (#362 and its follow-ups).
- `highway=stop` / `give_way` markings, tram priority phases, `turn:lanes` arrows, lane-accurate stop lines.
- Changes to the game's world file (`pipeline/osm.py world`, `region.PIPELINE_VERSION`): the PoC gets a sidecar, as
  parks, stations and districts did.

Anti-goals: no frame-rate drop that a player would see at the Limmatquai spot (the existing fps check of
`tests/test_poc_webgpu_zuerich.py` must still pass); no invented data presented as real (the README says the phases are
invented); no change to the game outside `poc/webgpu-zuerich/`, `pipeline/` (a new sidecar) and tests.

## Data: `pipeline/traffic_osm.py` → `poc/webgpu-zuerich/data/traffic.json`

A new sidecar in the style of `pipeline/parks_osm.py` and `pipeline/stations_osm.py`. It reads the same frame cut
(`osmium extract -b 8.470532,47.327428,8.611103,47.405198 -s simple`) with `osm_read` and reuses
`world_roads.build` for the kept roads and the junction discs, so widths and junctions match the tiles' roads exactly.
World coordinates as everywhere in the PoC: `x = E - origin.E`, `z = -(N - origin.N)` (`data/meta.json`).

Output (compact JSON, one file for the whole frame, `source` names OSM/ODbL):

```json
{
  "source": "© OpenStreetMap contributors, ODbL",
  "junctions": [[x, z, r], ...],
  "sets":      [{ "id": 123, "x": 0.0, "z": 0.0, "kind": "junction" | "crossing" }],
  "heads":     [{ "set": 123, "x": 0.0, "z": 0.0, "th": 1.57, "axis": 0 | 1, "ped": false }],
  "stopLines": [{ "x": 0.0, "z": 0.0, "th": 1.57, "w": 3.5 }],
  "zebras":    [{ "x": 0.0, "z": 0.0, "th": 1.57, "w": 7.0, "signal": false }]
}
```

Rules (all in pure, unit-tested functions; inputs are plain records, not osmium objects):

- **Junction discs.** `world_roads.build`'s junctions, but only those whose incident kept ways are all ground roads
  (no `bridge`, `tunnel`, `layer` ≠ 0): a disc on the terrain under a bridge deck would show through or float.
- **Signal sets.** Every `highway=traffic_signals` node on a kept road. A signal node within **30 m** (along the road)
  of a junction node joins that junction's set (`kind: "junction"`, id = the junction's OSM node id, position = the
  junction). A signal node with no junction in reach is its own set (`kind: "crossing"`, a mid-block crossing).
- **Approaches and axes.** Per set, each incident kept way end leaving the junction is an approach with an outward
  heading. The **main axis** is the heading of the approach with the widest road (ties: lower OSM way id); approaches
  within 45° of that line (either direction) are axis 0, the rest axis 1. A crossing set has one axis (0).
- **Heads.** A signal node on an approach way, more than 2 m from the junction: one car head at the node, offset to
  the right road edge (`w/2 + 0.6 m`) for traffic driving towards the junction, facing that traffic; a two-way way
  whose node carries no `traffic_signals:direction` gets heads only for the inbound direction (the outbound side is
  another node's job in Swiss mapping). A signal node **at** the junction node: one head per inbound approach, at the
  junction radius `r + 1 m` along that approach. A oneway approach that only leaves the junction gets no head. A
  crossing set gets one head per direction of travel (one for a oneway). `traffic_signals:direction=forward|backward`
  restricts the heads to that direction.
- **Pedestrian heads.** A `highway=crossing` node with `crossing=traffic_signals` (or a `traffic_signals` node that
  also carries `crossing=*`) gets two pedestrian heads (`ped: true`), one at each road edge, facing across. They join
  the nearest set within 40 m, else their own crossing set.
- **Stop lines.** One per car head: centred on the inbound half of the carriageway (the full width on a oneway),
  1.5 m before the head along the approach, `w` = that half or full width.
- **Zebras.** A `highway=crossing` node on a kept road with `crossing` in `marked | zebra | uncontrolled |
  traffic_signals`, or `crossing:markings` present and not `no`; `crossing=unmarked` or `crossing:markings=no` gives
  none. Centre at the node, `th` = the road's heading there, `w` = the road width. `signal` mirrors
  `crossing=traffic_signals`.
- Everything outside the frame box (`data/meta.json` / `data/index.json` frame) is dropped.

The sidecar prints the counts (signal nodes, sets by kind, car heads, ped heads, stop lines, zebras, junction discs);
the README records them for the frame and for the slice fixture (the issue's "count the nodes first").

A slice fixture `tests/fixtures/poc-zuerich/traffic.json` is not required: node tests use small synthetic documents,
pytest uses synthetic records.

## Page: loading and drawing

- **Load.** `main.js` fetches `data/traffic.json` with the other frame files through `loadOptionalJson` (a missing or
  broken file draws no signals and logs one warning; the page still starts). `js/zuerich-traffic.js` parses and
  validates it (drops malformed entries, like `parseParks`) and buckets every entry by tile id
  (`zuerich-tile-grid.js`) once.
- **Tile stage.** A new detail stage `signals` after `roads` in `zuerich-tile-mesh.js` builds, for the tile's bucket:
  - the junction discs (a 16-gon each) appended to the **road surface** before its geometry is built, so they share
    the asphalt material and the single draw call (the roads stage reads the bucket's discs);
  - stop lines and zebra stripes as one merged mesh, lifted 0.09 m over the terrain (roads sit at 0.06 m), material
    with `polygonOffset`; stop lines white, zebra stripes Swiss yellow (`#f2c200`), 0.5 m stripes with 0.5 m gaps,
    4 m deep along the road;
  - masts: instanced cylinders (car heads 3.4 m, ped heads 2.6 m) plus an instanced dark housing per head;
  - lamps: three instanced meshes for car heads (red top, amber, green bottom) and two for ped heads (red, green),
    each with per-instance colour (`instanceColor`), an unlit material so a lit lamp reads at night;
  - all geometries stamped with the tile cell (fade), materials from the shared cache, building in bounded steps
    (`zuerich-step-work.js`), so the build budget tests stay green.
- **Bridges and decks.** Heads, lines and zebras sit on `view.heightAt`; entries whose point lies on a bridge piece or
  deck area of the tile (`bridges.pieceFor` / `areaFor` geometry) take the deck height instead.

## Switching: `js/zuerich-signal-phase.js` (pure)

One invented, tunable phase table (seconds), documented as invented in the README:

| From | To | Axis 0 | Axis 1 | Pedestrians |
|---|---|---|---|---|
| 0 | 1 | red-amber | red | red |
| 1 | 27 | green | red | red |
| 27 | 30 | amber | red | red |
| 30 | 32 | red | red | red |
| 32 | 33 | red | red-amber | red |
| 33 | 51 | red | green | red |
| 51 | 54 | red | amber | red |
| 54 | 56 | red | red | red |
| 56 | 66 | red | red | green |
| 66 | 70 | red | red | red (clearing) |

Cycle 70 s. A crossing set (axis 0 only) uses the same table, axis 1 simply has no heads. Each set runs on one shared
clock with an offset `hash(set id) mod cycle`, so neighbouring junctions are not in lockstep.

API: `PHASES` (the table), `CYCLE`, `setOffset(id)`, `phaseAt(setId, t)` → `{ axis0, axis1, ped }` with each value one
of `'red' | 'redAmber' | 'green' | 'amber'` (ped: `'red' | 'green'`). `lampColours(head, phase)` → the on/off state of
its lamps. No three.js, node-tested.

`js/zuerich-signals.js` owns the runtime: every **0.25 s** of page time it recomputes the phase of each set with heads
in a loaded tile and writes the lamp instance colours (on: full colour; off: `#14181e`), flagging `instanceColor` for
upload. Cost: a few thousand heads at most in the load ring, a loop per quarter second.

## Map

The minimap and the big map (`js/zuerich-map.js`) draw every car head within the shown box as a 3 px dot in its
current colour (red, amber for amber and red-amber, green), redrawn each frame like the car arrow; the static layer is
not touched.

## Hooks (tests and debug)

`window.__poc.signals`: `count()` → `{ sets, heads, pedHeads, stopLines, zebras, discs }` loaded now; `phase(setId)`;
`freeze(t | null)` pins the signal clock to `t` seconds (null releases it); `lampAt(headIndexInTile, tileId)` → the lit
lamp name. The debug window gets one line: the nearest set within 60 m, its id and its phase.

## Approaches considered

1. **Sidecar + one global `data/traffic.json`, bucketed per tile in the page (chosen).** Needs only the OSM cut to
   rebuild; small (estimated well under 1 MB raw); no tiler rerun.
2. **New keys through the tiler (`tile-world.mjs` / `cutWorld`), as the issue suggests.** Consistent with roads, but
   the tiler needs the full-frame `world.json`, terrain, GWR and the other sidecars, which live only on `agent-jobs`;
   an implement run could not rebuild the tiles. Worth revisiting when the next full rebuild happens anyway.
3. **Signals in the game's world file (#362).** Changes `PIPELINE_VERSION` and every world id, and is a larger
   design (lanes, approaches for AI). Out of scope here; #362 can later absorb `traffic_osm.py`'s rules.

Lamp switching: CPU-side instance colours (chosen; one `phaseAt` shared with the map and the later red-light rule)
over a TSL shader port of the table like `poc/webgpu/js/street-details.js` (two copies of the timing to keep in sync).

## Left to the builder

Mesh dimensions beyond those named, the 16-gon versus a hull of the approach ends for discs (16-gon unless it visibly
fails), the debug-window line's wording, and where in the README the new section goes.
