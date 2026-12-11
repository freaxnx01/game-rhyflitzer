# Zürich PoC: tunnels — data, portals, drive through (#1590)

## Intent

Tester feedback 2026-12-10: at the Uetlibergtunnel portal Brunau (LV95 2681406/1244268) the carriageways of the
Zürich PoC (`poc/webgpu-zuerich/`) run into a pit in front of an earth wall. Today the world pipeline drops every
OSM road with a `tunnel` tag (`pipeline/world_roads.py:25-26`, `keep()`), so the approach road ends at the hill and
nothing shows a portal. For rail the tags are dropped too and #1553 hides 77 track polylines by a heuristic
(`js/zuerich-rail.js:144-155`, `undergroundRail`: covered share, road crossings, short links).

Goal: tunnels are known from data, have visible portals, nothing underground is drawn on the surface, and the car
drives through a road tunnel.

## Key finding: the tunnel data is already in the repo

`pipeline/tlm_structures.json.gz` (swissTLM3D 2026-02, CH-wide, committed for #1151) holds the swissTLM3D
`KUNSTBAUTE` structures **with 3D axes** — 3,204 `Tunnel` and 569 `Galerie` records. In the PoC frame
(LV95 2679000/1243500 – 2687500/1250000, `poc/webgpu-zuerich/data/meta.json`) there are 117 rail and 19 road tunnel
records, among them (game x, z; y = height − base 392):

| Tunnel | Kind | Length in TLM | Portals in frame |
|---|---|---|---|
| Ulmbergtunnel (2 lines, 4m Strasse) | road | 252 m | both: (−821, 599) and (−996, 419) |
| Uetlibergtunnel (2 tubes, Autobahn) | road | 4.4 km | Brunau (−2036, 3117) only, runs out of the frame to the west |
| Milchbucktunnel + Ein-/Ausfahrt | road | 1.5 km | south portal (−380, −1547) only |
| Entlisbergtunnel | road | 556 m | one end at the frame's south edge |
| Wasserwerkstrasse (Galerie) | road | 265 m | both |
| Weinberg-, Hirschengraben-, Zürichberg-, Wipkinger-, Käferberg-, Riesbach-, Zimmerberg-Basistunnel, HB underground tracks | rail | — | various |

The axes carry the tunnel floor height, which OSM does not have. Ulmbergtunnel lies inside the test fixture slice
(`tests/fixtures/poc-zuerich/meta.json`: game x and z −1125 … 1125), so node tests can drive it.

## Goals

- `data/tunnels.json`: every road and rail tunnel (and gallery) of the frame from swissTLM3D, with floor heights,
  width and which ends are portals; a list of all tunnels with length in the README.
- No road or track is drawn on the surface where it runs underground.
- Portal head walls at every portal inside the frame; the terrain is opened over the tube near the portals.
- Road tunnels get a tube (walls, ceiling, floor ribbon, light strips) the car drives through; the car's ground and
  walls follow the tunnel while it is inside.
- Rail tunnels: portals only, no interior.
- The map draws tunnels dashed.
- Patrol gains the finding «Strasse im Tunnel sichtbar».
- The car drives Ulmbergtunnel in both directions (node test and Playwright).

## Non-goals

- `building_passage` / `covered` passages under houses (TLM does not have them; they stay as today).
- Underpasses (`Unterfuehrung`, 106 road records): short and mostly under rail decks already modelled by #1151.
- Retaining OSM `tunnel`/`layer` tags in `world.json` (see Approaches) — a follow-up issue once the frame is rebuilt.
- Trains or trams in tunnels (#1585).
- Any change to the game's worlds (`data/world_*.json`) or to `pipeline/osm.py`.

## Anti-goals

- A tunnel that swallows the car (falls through the floor, stuck in a wall, "Auto im Gelände" patrol noise inside).
- Black holes on the map or in the view where a tunnel ends at the frame edge without a closing wall.

## Approaches

1. **swissTLM3D as the tunnel source (chosen).** A small pipeline script turns the committed TLM extract into
   `tunnels.json` in game coordinates. Runs in CI, no 1.9 GB OSM extract needed, carries real floor heights.
2. **OSM tags through the world pipeline** (what the issue lists first). Needs `osm.py world` re-run on `agent-jobs`
   with the Switzerland extract to change any data; OSM gives no floor height, so the tube would still need TLM or a
   guessed ramp. Rejected for this issue; the pipeline half is a follow-up.
3. **Both, OSM primary with TLM cross-check.** Twice the work, the same visible result. Rejected.

## Design

### Data — `pipeline/tunnels_tlm.py`

- Reads `pipeline/tlm_structures.json.gz` and a PoC `meta.json` (origin E/N, base, `bbox.lv95`).
- Keeps records with `k` in `{"Tunnel", "Galerie"}` and `l` in `{"road", "rail"}`; drops records not touching the box.
- Chains records whose ends meet within 0.5 m and share layer, name and kind (one tunnel split into pieces).
- Clips each chain to the box (linear interpolation of y at the cut). Converts to game coordinates:
  `x = E − E0`, `z = N0 − N`, `y = H − base`, rounded to 0.1 m / 0.01 m.
- Width `w` by OBJEKTART: Autobahn 11, Autostrasse 10, Ein-/Ausfahrt 7, 6m Strasse 8, 4m Strasse 7, 3m Strasse 6,
  2m Weg / 1m Weg 3, rail 5 (one track); default 7.
- `portals`: `[startIsPortal, endIsPortal]` — an end is a portal when it lies inside the box (not on a clip cut) and
  meets no other tunnel record within 0.5 m. A clipped end is `"edge"` (closed by an end wall).
- Output `{"format": "TUN1", "source": "swissTLM3D © swisstopo", "tunnels": [{id, kind, name, cls, gallery, w, pts:
  [[x, z, y], …], portals: [a, b]}]}`, sorted by kind, name, first point. Written to `poc/webgpu-zuerich/data/
  tunnels.json` (frame) and `tests/fixtures/poc-zuerich/tunnels.json` (fixture slice). `--list` prints name, kind,
  length, portals; the README table is that list.

### Pure index — `js/zuerich-tunnels.js`

Constants: `CEILING = { road: 5.5, rail: 7 }`, `COVER = 1.5` (m of ground over the ceiling below which the terrain is
cut), `BELOW = 1.5` (m under the floor the car is still "in" the tube), `WALL_THICK = 0.6`, `MOUTH = 3` (m the floor
ribbon reaches out of a portal).

`createTunnelIndex(tunnels)` (grid of segments, 32 m cells) answers:
- `at(x, z)` → `{ tunnel, floor, s, edge }` for the tube whose footprint (|offset| ≤ w/2) covers the point, floor
  interpolated along the segment, `s` arc length from the start; nearest axis wins; `null` outside.
- `floorAt(x, z, y)` → the floor when `at` hits a **road** tunnel and `floor − BELOW ≤ y ≤ floor + CEILING.road`, else
  `null` (rail tubes are never ground).
- `wallsNear(x, z, r, y)` → collision rings (thin quads, `WALL_THICK`) along both sides of the road tubes near the
  point, only while `y` is in the tube's window; a wall piece whose midpoint lies inside another tube of the same
  name is left out (Ulmbergtunnel's two TLM lines are one tube); an `"edge"` end gets an end wall.
- `cutsTerrain(x, z, terrainY)` → true when a tube covers the point and `terrainY < floor + CEILING + COVER`
  (the ground would show inside the tube or in front of the mouth).
- `undergroundShare(pts, kind)` → share of a polyline's length within w/2 + 2 m of an axis of that kind running
  parallel (|cos| ≥ 0.9) — the rail and patrol rules use it.

### Ground and walls

`createTiledWorld` gets `tunnels` (global, loaded with `global.json` in `main.js`). The view's `bridges.groundAt(x,
z, y)` becomes: `tunnels.floorAt(x, z, y) ?? previous`, and `wallsNear` concatenates the tunnel walls. The car
simulation (`js/zuerich-carsim.js`) is unchanged otherwise: it already asks `bridges.groundAt` and `wallsNear` with
the car's y. `setPose` passes `y = Infinity` and therefore lands on the terrain above a tunnel, as today.

### Terrain hole

The tile terrain mesh (`js/zuerich-terrain.js`, `terrainSurfaceSteps`) drops each triangle whose centroid
`cutsTerrain`. The view's `heightAt` is unchanged (it is the hill top; the car's ground comes from `floorAt`).

### Meshes — `js/zuerich-tunnel-mesh.js`, stage `tunnels`

Per tile, for the tunnel pieces clipped to the tile's box (+ 2 m):
- Road tubes: floor ribbon at floor + 0.02 m (road material) reaching `MOUTH` m out of each portal, side walls and
  ceiling (concrete, double-sided so the open cut seen from above reads as a lid), one emissive light strip under
  the ceiling every 12 m (no real lights).
- Every portal: a head wall across the axis, w + 4 m wide, from the floor to `max(terrain at the mouth, floor +
  CEILING) + 0.5 m`, with the tube's opening cut out (rectangle with a flat arch of 0.6 m). Rail portals add a
  black plane 4 m inside the opening instead of a tube.
- `"edge"` ends: a closed end wall.
`DETAIL_STAGES` gains `'tunnels'` after `'bridges'`.

### Rail

`prepareRail` (tiler, `js/zuerich-rail.js`) takes `tunnels` and hides a track when
`undergroundShare(pts, 'rail') ≥ 0.5`; `undergroundRail` (the heuristic) and its constants are deleted. The tiler
(`tools/tile-world.mjs`) gets `--tunnels`. Until the frame is re-tiled (needs `build/world.json` on `agent-jobs`, a
maintainer step), the rail mesh builder applies the same rule to the loaded tiles' tracks at runtime, so the
committed tiles stop drawing tracks over tunnels now.

### Map

`js/zuerich-map.js` paints `tunnels` after the roads: road tubes dashed (6 px on, 4 off at 1 px/m scale, road grey),
rail tubes dashed dark.

### Patrol

`KIND_LABELS.tunnelRoad = 'Strasse im Tunnel sichtbar'`: a sample of a drawn ground road or track (tile roads that
are not bridges, tile rail) that lies in a tube (`undergroundShare` of the 10 m around it ≥ 0.5) more than 10 m from
its portals. The "sunk"/"sinking" checks skip a car that `floorAt` puts in a tube.

## Testing

- pytest for `tunnels_tlm.py` on a tiny synthetic structures doc (chain, clip, portals, width, coordinates) and a
  smoke run against the real extract asserting Ulmbergtunnel has two portals.
- node: `zuerich-tunnels.js` (floor, window, walls, same-name wall suppression, cut rule, underground share),
  terrain hole, rail rule on the fixture, map dash, patrol kind; a carsim drive through Ulmbergtunnel in both
  directions on the fixture (`tests/poc-zuerich-tunnel-drive.test.mjs`, after `poc-zuerich-bridge-drive.test.mjs`).
- Playwright (`tests/test_poc_webgpu_zuerich.py`, `?webgl=1`): place the car before each Ulmberg portal, drive
  through, assert it comes out at the other portal and no `fall`/`sunk` finding.

## Left to the builder

Exact materials/colours (reuse the bridge concrete and road materials), arch shape, light strip spacing, the dash
pattern, grid cell size.
