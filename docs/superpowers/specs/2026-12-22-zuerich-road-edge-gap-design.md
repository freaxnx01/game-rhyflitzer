# Zürich metre grid: road-edge gap posts (#2472)

Port of the main game's ground-grid measuring (#2422, commit 9731622f, `groundgap.js`) onto the Zürich metre grid (#2418, PR#2420).
Base: branch `feature/2418-zuerich-metre-grid` (grid module `js/zuerich-metre-grid.js`, K in `main.js` `setMetreGrid`, F3 window `js/zuerich-debug.js`).

## What it does
With the grid on (K or the F3 switch), a post stands on every road-edge sample within 40 m of the car, coloured by the gap between the
road edge and the ground beside it; the F3 window gets a road-edge line; the grid state survives a reload.

## Taken over from #2422 (unchanged)
- `GAP_OK = 0.1`, `GAP_WARN = 0.3` m. Colour: gap < -0.1 blue `[0.2,0.5,1]`; <= 0.1 green `[0.2,0.9,0.2]`; <= 0.3 yellow `[1,0.85,0.1]`; else red `[1,0.15,0.1]`.
- Post: vertical, from the lower of road top and ground to 0.3 m over the higher, in the gap colour.
- Stats: `{ n, mean, max, near }` (near = gap of the sample nearest the car); empty -> `n: 0`.
- Line: `gap near 0.12 m · mean 0.05 · max 0.31 · n 84`; empty: `gap — no road edge near`. German line prefix in the F3 window: `Fahrbahnrand` (the window's other lines are German).

## Zürich specifics
- **Measuring what the page draws** (as patrol `checkRoad`, `zuerich-patrol-checks.js` edgeGap): the ribbon (`roadRibbon(road.pts, max(road.w||4, 2.5))`, `zuerich-geom.js`) takes its vertex heights from `heightAt` + `ROAD_LIFT` (0.06) and runs straight between vertices. Road top at an edge sample = linear interpolation of the two edge vertices' `heightAt + 0.06`; ground = `view.heightAt` 0.5 m outside the edge (along the ribbon's cross direction, edge minus other edge). gap = top - ground.
- Samples every 2 m along both edges (`RIBBON_STEP`), only for roads from `view.roadsNear(x, z, 40 + 20)` that are not `bridge` (decks have no ground beside them) and with the sample within 40 m of the car.
- One `THREE.InstancedMesh` (unit box, capacity 3000, per-instance colour), one draw call; works on WebGPU and WebGL2 (no TSL, plain `MeshBasicMaterial`, `depthTest` on, `renderOrder` high). Rebuilt when the car moved 8 m since the last build; hidden when the grid is off.
- No second key: the posts follow `gridOn` of `setMetreGrid`.
- Remembered: localStorage key `zh-grid` (`'1'`/`'0'`); read once at load, written by `setMetreGrid`; default off when absent or storage throws.
- Stats line is a new row in the F3 window's lines (only while the grid is on).

## Out of scope
Patrol findings for red/blue clusters (issue "optionally"): parked as follow-up. Main game untouched.
