# Zürich: tiles built in a worker (#2845): design

Scope: `poc/webgpu-zuerich/`. The Hochrhein game is untouched. Second stage of #2845's first point ("building tiles costs frames
while driving"); the first stage (short steps on the main thread) is PR PR#2856.

## Intent

After stage one no step holds a frame for long, but the work is still there: about 15 s of main-thread time after the first picture of
a load, 10 ms of every frame while it lasts. It has to leave the main thread, and every tile must look exactly as it does now.

## Measured (2026-12-30, after stage one)

CPU profile of one load on the GPU browser, 1600 x 900, no traffic, 41 tiles x 2 layers, the time inside build steps after the first picture:

| Part | s | Part | s |
|---|---|---|---|
| buildings | 3.6 | roads | 0.8 |
| terrain | 3.4 | tile indexes (`addTileSteps`) | 0.3 |
| sidewalks | 1.8 | the other eight stages | 0.8 |
| rail | 1.7 | streamer, garbage collection, not attributed | 1.5 |
| markings | 1.0 | **all** | **15.0** |

- **About 90 % is pure computing.** three.js's own code is 0.7 s of it (5 %: geometries, merging, triangulation), garbage collection 0.7 s.
  The upload to the GPU is not in a step; it happens at a tile's first draw and no worker takes it away.
- **What a baked tile would weigh.** The finished arrays of the 41 tiles round the start: 302 MB, 79 MB with Brotli (without the constant
  `tileCell`). The tile files they are made from: 15 MB, 3.7 MB with Brotli.
- **What a worker has to know.** For all stages: the tile files, their heights with the beds written in, tunnels, portals, cuttings,
  underpasses, crossings, tram ways, traffic lights, water, the lane network and the landmark lists, about 4 MB of JSON besides the
  tiles. The road bed (12 MB of JSON, about 50 MB parsed) is needed only by whoever grades the heights.
- **What that takes in memory** (node, after a collection): index of tunnels, portals and cuttings about 40 MB together with the
  code, the 41 parsed tiles 47 MB.

## Decision: a worker, not a bake

- **Baking everything is out.** Twenty times the download. Quantised arrays might be a third of
  that and would still be seven times today's.
- **Baking parts** stays possible where the result is small (the road bed, portals and cuttings are baked already). It is no
  answer for sidewalks, terrain or walls, which are the time.
- **A worker** keeps the download, the data and the code as they are: the builders are already free of three.js and the DOM, or take
  `lib`. Every tile build in node (283 tiles, about 51 000 arrays) shows they run outside the page.

## How

1. One module worker, started while the page loads. It gets the frame's lists once (a structured clone, some 10 to 40 ms behind the
   loading screen) and builds the same indexes from them with the same code.
2. A tile's file is fetched **once**: the page takes the bytes, parses its own copy and hands the buffer over (transfer, no copy).
3. The page writes the beds into the heights as before and sends the worker a copy of them (63 KB).
4. The worker returns typed arrays, transferred. The page makes geometries and meshes of them with the shared materials.
5. A build that has nothing left but waiting yields `BUILD_WAITS`; the streamer leaves it for that frame.
6. If the worker is missing, dies or fails on a tile, the page builds that tile itself, with the same function.

Things in the way, and what is done about them:

- **A worker has no import map**, so `three/webgpu` cannot be named there. `zuerich-tile-fade.js` already answers null where there is no
  page. Stages that need three.js classes (houses, lamps, trees) get `lib` from the full URL of `three.core.js` (290 KB with gzip, about 85 KB for the minified build with Brotli; cached, but
  parsed twice). The terrain needs none.
- **Functions cannot cross.** `rail.update`, `sleepersNear`, the trees' `setRealShadows` and a house's `footAt` are made anew on the page
  from plain data. Materials cross as their cache key.

## Staying consistent

Physics, height queries, traffic and the patrol keep running on the main thread and need the heights, the road grid, the walls and the
drawn surfaces.

- **One source.** Both sides read the very same bytes of the tile file, never a second fetch that may be a newer deploy. The heights are graded
  on the page and handed over, so the drawn ground is the ground the car stands on.
- **The indexes stay on the page** (0.3 s a load, in short steps). They are what the car asks, and a car must never wait for a message.
- **What was drawn comes back**: the terrain's surface, the ribbon and the props return with the arrays, so the patrol still measures
  what is drawn and the car hits what it sees.
- **Neighbours.** A ribbon at a tile's edge reads the neighbour's heights if that tile is loaded (up to 7 m past the edge), so a stage that
  asks for roads or sidewalks depends on which tiles are there. The page tells the worker of every tile added or removed, in
  order, in the same message queue as the builds. The terrain and the houses' walls read nothing of a neighbour's file.

## Proof: the terrain, behind `?worker=1`

The terrain is the dearest stage that needs no three.js and no neighbour. The switch is off by default.

- `js/zuerich-terrain-worker.js` runs `terrainArraySteps` (the page's own function, split off `terrainTileSteps`) and
  `js/zuerich-terrain-client.js` is the page's side. The terrain is asked for when a tile's build starts and taken after its other
  stages.
- Same terrain byte for byte: 41 tiles in node through the worker's path, 8 930 arrays, no difference.

In the page as well: 1834 meshes, 9845 arrays with churches and landmarks, no difference to the code before both stages.

GPU browser, switch off and on alternating, 3 loads each, medians, a quiet machine:

| | off | on |
|---|---|---|
| Build steps on the main thread, all together | 13.9 s | 12.1 s (-13 %) |
| All tiles built after | 55.8 s | 49.5 s (-11 %) |
| Steps over 10 / 25 / 100 ms | 12 / 3 / 0 | 31 / 3 / 0 |
| Longest step | 83 ms | 55 ms |
| Frame while loading, median / mean | 31.9 / 35.1 ms | 32.8 / 36.8 ms |
| JS heap of the page at the end | 818 MB | 800 MB (the worker's own not included) |
| Time in the worker | - | 5.9 s |

- It works and it is worth it, but **one stage alone does not make a frame shorter**: the streamer spends the same budget per frame on
  what is left, and is done sooner. The frame time falls only when nearly everything has moved (tasks 2 to 4).
- **More steps between 10 and 25 ms.** Not explained yet. Likely candidates: garbage collection and warm-up of code falling elsewhere, or the
  worker taking a core the page used. To be looked at in task 1, before the switch goes on.

## Risks

| Risk | Answer |
|---|---|
| Memory on a 3 GB tablet: a second heap | One worker, never a pool. A touch screen loads 1000 m round the car, about half the tiles. The worker keeps the indexes and drops a tile's file after its build. Measure on the tablet before the switch goes on for touch. |
| A build waits, so a tile appears later | Ask before the build (the file's arrival), not at its start. Count waits in `stats()`. |
| The page and the worker drift apart | One function for both, and a test that compares them byte for byte on real tiles. |
| Upload hitches stay | Not solved here. Watch the first draw of a tile once the building is gone; uploads can be spread over frames. |
| Browsers without module workers | The page builds as today. |

## Tasks

1. Terrain on by default on desktop, asked for on the file's arrival (S).
2. The worker keeps a `TiledWorld` of its own, fed by add and remove messages; sidewalks, squares, roads and markings move over: they return
   plain surfaces already (M).
3. Rail, bridges, tunnels, cuttings: the same, with `userData` rebuilt on the page (M).
4. Buildings: `lib` in the worker, houses' `footAt` rebuilt on the page, photo walls and churches stay on the page (L).
5. The streamer builds two tiles at a time, one in the worker and one being put together (S).
6. Tablet: memory peak and frame times with and without, then the switch for touch (S, needs the device).

After task 4 about 1.5 s of the 15 s should be left on the main thread: the indexes, the meshes, and the message handling.
