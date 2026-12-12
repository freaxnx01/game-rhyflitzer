# Zürich tunnels in the jump list (J) — design (#1974)

## Goal
Every named tunnel of the frame (`poc/webgpu-zuerich/data/tunnels.json`, #1590) is a row in the J directory (group `Tunnels`). Picking it puts the car 15 m before a real mouth, heading into the tube.

## Data facts (probed on data/tunnels.json, 70 pieces)
- 70 pieces: 53 rail, 17 road; 33 carry no name (29 rail, 4 road: `2m Weg`, `Autobahn`, `4m Strasse` are cls, not names). 12 distinct names.
- Every piece has `portals: [a, b]`, each `true` (drawn mouth), `false` (not drawn) or `'edge'` (cut by the frame edge).
- Counting only `true` ends and clustering them within 60 m gives: Hirschengraben 3, Milchbuck 2, Wasserwerkstrasse 2, Ulmberg 2, one each for Käferberg, Riesbach, Wipkinger, Zimmerberg-Basis, Zürichberg, Entlisberg, Uetliberg; Weinbergtunnel 0 (all its ends are `false`/`'edge'`).

## Design
1. **New pure module** `poc/webgpu-zuerich/js/zuerich-jump-tunnels.js` exporting `tunnelEntries(tunnels, districts)`; no three.js, no DOM.
2. **One row per mouth cluster of a named tunnel.** Pieces with the same `name` are grouped; ends with `portals[i] === true` are clustered (single link, 60 m). Per cluster the end of the piece with the most points is the representative.
3. **Pose.** Outward direction = from the axis point at least 10 m inside the tube to the end point. `pose = end + 15 m * outward`, `th` = heading back into the tube (`atan2` of the inward direction, same convention as `nearestRoadPoint`: `th = atan2(dz, dx)`), `distance: 0`. 15 m is the start distance the existing drive test uses.
4. **Label.** `name` if it contains "tunnel" (case-insensitive), else `"<name> (Tunnel)"` (Wasserwerkstrasse would otherwise collide with the street). With 2+ clusters, a suffix `(Nord|Süd|Ost|West)` from the cluster centroid versus the tunnel's centroid (dominant axis); a duplicate suffix gets ` 2`.
5. **Entry shape** like the other groups: `{ group: 'Tunnels', label, sub: 'Strassentunnel'|'Bahntunnel', ref: { kind: 'tunnel', name }, keys, aliasKeys, kreise, quartiere, where, pose }` via the same key/district helpers (`keysOf`, `districtsOfPoints`).
6. **Wiring.** `GROUP_ORDER` gets `'Tunnels'` between `Bahnhöfe` and `Strassen`. `main.js` `loadJumpIndex` appends `tunnelEntries(tunnels, data.districts)` to the entries it gets from jump.json (the `tunnels` array is already loaded for the page). **jump.json is not regenerated**: the tiler needs the full source world, which the repo does not hold, and the tunnel axes are small.
7. **Picking.** `entry.pose` is set, so `jumpTo` teleports directly (`main.js:471-473`); nothing else changes. `zuerich-jump-ui.js` is group-agnostic.

## Out of scope
Unnamed pieces, tunnel minimap labels, a beam pose on the rail, changes to tunnels.json or the tiler.

## Assumptions
- **A1** [high] Entries are built at runtime from the already-loaded tunnels.json, not in jump.json. Rejected: tile-cut `buildIndex` (needs a full re-tile, `tools/tile-world.mjs` takes world/terrain inputs that are not in the repo). Evidence: `js/main.js:93-105` loads tunnels, `js/main.js:454-456` builds the index from jump.json, `js/zuerich-tile-cut.js:453` is the only producer.
- **A2** [high] Unnamed pieces are left out. Rejected: naming them from the street or line. Evidence: `data/tunnels.json` has 33 of 70 pieces with `name == ""`; a derived name would be invented.
- **A3** [med] One row per mouth cluster, with a compass suffix, not only the first portal. Rejected: first portal only. Evidence: probe above (Milchbuck, Hirschengraben, Ulmberg, Wasserwerkstrasse have 2+ clusters).
- **A4** [med] Only `portals[i] === true` ends count as a mouth; `'edge'` and `false` are not offered. Evidence: `js/zuerich-tunnel-mesh.js:79,182` draws head walls only for `true`; `js/zuerich-tunnels.js:175` closes `'edge'` with a wall. Consequence: Weinbergtunnel has no row.
- **A5** [med] Rail tunnels use the same pose (15 m before the mouth on the terrain, car free of roads). Rejected: snapping to the nearest road (`ROAD_REACH` 200 m from a rail mouth can land on another street) and a pose on the rails. Evidence: `js/zuerich-beam.js:36-39` already places the car on free terrain, and `tests/poc-zuerich-tunnel-drive.test.mjs` starts a drive 15 m before a portal on terrain.
- **A6** [med] 15 m before the mouth. Evidence: `OUTSIDE = 15` in `tests/poc-zuerich-tunnel-drive.test.mjs`; the car then enters the tube under its own power.

## Consequences
- The empty J query still lists spots first; Tunnels rows only appear on a match (group order puts them after Bahnhöfe).
- Searching "wasserwerk" now returns a street row and a tunnel row.
- `index.entries` of a loaded jump index grow by about 14 rows; `jumpData`/`indexFromJumpData` round trip is untouched.
