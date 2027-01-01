# WebGPU PoC: Zürich

Third proof of concept (#1485, under #1406): the WebGPU look of the Sisseln PoC (`poc/webgpu-sisseln/`) on a slice of
**Zürich's Altstadt along the Limmat**. It answers one question for the maintainer: *is a Zürich edition worth doing,
and are procedural facades enough, or does it take photos?* It is a decision tool, not a showcase, and the game is
untouched.

Since #1551 the page covers **Zürich from the city boundary at Schlieren to the Zoo, all of Altstetten included** (a frame of 11.5 km by 7.5 km, 40,489 buildings; #1775 grew it west from 8.5 x 6.5 km) and streams it in 500 m tiles around the car (see "Tiles" below). The 2.25 km slice around the Limmatquai is now the test fixture.

## View

- After merge: <https://rhyflitzer.ch/poc/webgpu-zuerich/>
- Locally: `python3 -m http.server 8000` from the repo root, then <http://localhost:8000/poc/webgpu-zuerich/>
- Needs a browser with WebGPU (Chrome or Edge, Safari 26+, Firefox on Windows); without an adapter the page shows a
  message instead of starting. `?webgl=1` renders through three's WebGL2 backend (a test and comparison hook).

## Keys

- `W` / `↑` / `Space` gas, `S` / `↓` brake and reverse, `A` / `D` / `←` / `→` steer, `Ctrl` handbrake, `N` nitro:
  the game's keys and the game's handling (see below)
- `T` time of day (Golden Hour, Mittag, Blaue Stunde, Nacht), `Shift+R` steps the weather trocken, nass, Regen and back (#1547: wet
  roads were `R`; #2769: the rain). The top-right status names the state; its weather word is a button that steps the same way (touch)
- `O` switches the car traffic (#2787, see Car traffic): on at a first visit, remembered; `?traffic=0|1` wins
- `R` resets the car (#1547): upright and stopped on the nearest drivable road point, heading along the road the way it was going; nothing while flying
- `V` camera (Verfolgung, Nah, Vogelschau), `B` held looks back (chase and near views only, as in the game), `H` hides the overlay
- `Shift+V` switches the **speed effect** of the chase and near views (`speedview.js`): from 50 km/h the field of view widens from 55° by up to 10°
  (complete at about 150 km/h), nitro adds a push of up to 7° that settles, and the camera stays closer so the car keeps its size. Remembered
  (`zh-speed-view`); `?fov=0|1` wins. Off by default where the device asks for less motion and in an automated browser; an autopilot never pushes it,
  and flying, held views and finding pictures keep 55°. Debug: `__poc.speedView`
- `Shift+F` cycles the Limmatquai facades Foto, Abgeleitet, Prozedural and back (#1504); it starts on Abgeleitet. The top-right status ends in "Foto", "Abgeleitet" or "Prozedural", and the spot label shows e.g. "Fassaden: Abgeleitet (21 Häuser am Limmatquai)" for two seconds
- `F` flies (#1536): the game's helicopter (`heli.js`: `W`/`S` speed, `A`/`D` turn, `Q`/`E` slide sideways, `Space` climbs, `Alt` or `Shift` sinks, `N` nitro, the take-off
  climb to 30 m above ground, `FLY_TAKEOFF_AGL`, the chase camera). The car stays parked where it was; `F` again lands back in its chase view. The flight
  keeps 40 m inside the frame edge and 3 m above the terrain (`js/zuerich-fly.js`, pure; `js/zuerich-flight.js` is the controller). The
  minimap, the big map and the debug window follow the flying camera. `__poc.state().fly` and `.eye` ({x, y, z, agl}) report it. Hold B to look back while flying (#1780, the camera turns 180 degrees; `__poc.state().lookBack`). J (or a spot key) while flying moves the flying camera to the target and starts the take-off climb there; the parked car stays (#1781, `flyTo` in `js/zuerich-fly.js`). No
  helicopter model is drawn, and buildings are not obstacles. In flight the sun's shadows reach 700 m plus twice the height over
  the ground (at most 1400 m) instead of the driving 160-420 m (#1784, `js/zuerich-shadow-range.js`): with the driving range the
  shadows ended in the middle of the frame and grew on the houses ahead as the edge swept along.
- The button top right (⛶) puts the whole page into fullscreen and back (`js/zuerich-fullscreen.js`, after the game's `#fs-toggle`); hidden where the browser has no fullscreen API.
- `§` (the key left of `1`, code `Backquote`: `` ` `` on a US keyboard; the game has no second key) records the canvas, as the game does (`record.js`: the
  format mp4/H.264 else webm, 60 fps, the bitrate by size, stop after 10 minutes). A red REC light with the time shows top left; `§` again
  stops and downloads `rhyflitzer-zuerich-YYYYMMDD-hhmmss.<mp4|webm>`. Only the canvas is recorded: the HUD is DOM, and the PoC's engine sound is not
  (#1537). `__poc.state().recording`, `.recordMime`, `.recordingsSaved`; `__poc.record(true|false)`.
- `X` reports an anomaly (#2419): the canvas snapshot and a JSON fact sheet (position in world metres, LV95 and WGS84,
  heading, camera, time of day, weather, tile, versions and user agent) go to the report service in the homelab, default
  `https://anomaly.home.freaxnx01.ch` — `?reportservice=<url>` overrides it for this and later loads (https on the
  receiver's host, any port, or http on localhost; every other URL — another host, `javascript:`, plain http — is
  ignored, so a link cannot aim the report or the stored token elsewhere) and is kept in `localStorage`. The label answers
  `Anomalie gemeldet: anomalie-zuerich-YYYYMMDD-HHMMSS`. When the service asks for a token (401), the page prompts for it
  once and keeps it in `localStorage` — never in the repo, the URL or the page source. Outside the LAN (network error,
  timeout, 5xx, a second 401) the same press downloads the pair `<stem>.png` and `<stem>.json` instead, and the label says
  `Meldedienst nicht erreichbar, als Download gespeichert`. The receiver (dev only, never exposed past the LAN) lives in
  `tools/anomaly-receiver/`. The service URL and token can also be set in the debug window (F3, block "Meldedienst": URL, token, Speichern; a status line checks `/health` and the token; effective at once, also for the patrol, #2419 follow-up). Every report carries a repro link, `?at=<x>,<z>,<th>&time=<id>&wet=1` (or `&rain=1`, #2769, which implies wet roads) appended to any Zürich
  page URL: it puts the car at that pose with that look (broken values are ignored).
- `1` / `2` / `3` / `4` put the car at the comparison spots: Limmatquai, Niederdorfstrasse, Bahnhofstrasse, Zürich HB
  (the road pieces named Bahnhofplatz). The key bar names them and the spot's name fades in for two seconds. One table,
  `js/zuerich-spots.js`: key code, street key, display name.
- `M` toggles the big map (see Map), `F3` or `Ctrl+D` (also `?debug=1`) the debug window (see Debug window)
- `P` starts and stops the patrol from where the car is (see Patrol)
- Touch driving (#2217, `js/zuerich-touch.js` on the game's own `touch.js`): on a device whose primary pointer is coarse
  (a tablet or a phone) the page shows a joystick bottom left, ▲ gas and ▼ brake bottom right and ↺ above them; with a
  mouse there are none. The stick steers analog (right turns right) and works together with the buttons and with the
  keys, which never add up past full lock. ▲ gives gas, ▼ brakes and, held at rest, reverses; letting go — also a
  `pointercancel`, a lost pointer capture or a window blur — ends the input. ↺ does what `R` does: the car stands
  upright and stopped on the nearest road. The touch layout moves the minimap to the top left and the speed panel to
  the bottom centre and hides the key bar; a screen at most 500 px high has no room for the minimap, so it is hidden
  there. `__poc.touch()` reports what the controls hold ({ x, y, g, b }).

## Map

A minimap bottom left (200 px, 400 m around the car, north up) and, on `M`, a big map of the whole frame (11.5 x 7.5 km, `data/map.json`) with the
four spots marked and named. Both are 2D canvases (`js/zuerich-map.js`): water, green areas (parks and gardens, woods, meadows; `js/zuerich-map-green.js`, #1778), roads (wider ones thicker) and buildings
are painted once into an offscreen canvas, every frame only blits a window of it and draws the car arrow. The tunnels
(#1590, `data/tunnels.json`) are dashed over the roads, a road tube in the roads' grey, a rail tube dark (`tunnelDash`). World z grows
to the south, so z maps straight to canvas y; the transform is `js/zuerich-map-math.js` (node-tested). `H` hides the
minimap with the rest of the overlay. The mouse wheel zooms the big map around the pointer (#1797, up to 8x, `zoomBoxAt` in the math module; the layer is 0.25 px/m, so it is soft at 8x; closing the map resets it; `__poc.state().mapShown` is the shown world box). No pinch yet.

## Sound

A rudimentary engine from the game's own `sound.js` (`buildEngine`, `engineStep`, `engineMix`, `applyEngine`) with the
bulldog's sound table from `bulldog.js`, driven like `game.js` does each frame (`js/zuerich-sound.js`). The input is the
car's speed in km/h, the throttle (W, ↑, Space, N) and the smoothed acceleration, as the game's `engineInput`; `air`,
`fly`, `dead` and `climb` are neutral (the PoC has none of them); `off` is true while flying (#1779): the parked car's engine and tyre roll fade out and come back on landing (`__poc.state().engineMuted`). The audio context starts on the first key or
pointer press and is suspended while the tab is hidden. No sound off switch, no horn, no crash sounds.

## Bridges

The 240 bridge pieces of the world (`bridge: true`) are drawn and driven at their swissTLM3D height profile (`tlm`, world y,
interpolated by arc length with the game's `bridgeSurfaceAt`), not on the terrain, which is the river bed under the Limmat
bridges (`js/zuerich-bridges.js`, node-tested). The terrain is never raised for a bridge. A deck end that a bank road goes on
from is seated as the game seats it (`seatEnd`): on the bank top that road climbs to within 12 m, the measured profile bent to it
over the last 8 m, and the deck runs on along the road to there, over the dip the terrain has at the quay wall. Where no bank top
is found the deck runs on at its own height until the bank comes within 0.3 m of it (at most 30 m), and where that road stays
under the end it runs down to the ground along it (#1790, below). An end only another piece
meets keeps its height. A piece without a profile takes the height of the piece it joins, else of the road deck it lies beside
(OSM draws a bridge's sidewalks as pieces of their own), else of its bank. Each piece gets a deck slab (1 m, 0.3 m for footways;
on the runs onto the bank it reaches down into the ground), parapets or, on footbridges, railings, and piers down to the bed on
spans over 20 m (`js/zuerich-bridge-mesh.js`, three merged meshes). A footway across a road deck (a zebra) gets no railing. The
car's ground is the deck (`bridgeAccepts`: only from 1.5 m under the surface up, so a road under a bridge keeps the terrain), and
the parapets are walls, left open where a carriageway meets them: a ground road (`parapetBlocksRoad`, as in the game), another
road deck, or (for a carriageway's parapet) a sidewalk deck at its height. The drawn parapets and railings stand over exactly the
stretches where those walls stand (each wall carries its `side` and its stretch `t`), so a parapet is never drawn across an
opening. The car's simulation (`js/zuerich-carsim.js`) is shared with a node test that drives across every Limmat road bridge
from both banks (`tests/poc-zuerich-bridge-drive.test.mjs`). `window.__poc.setPose({x, z, th})` puts the car anywhere and
`window.__poc.waterAt(x, z)` gives the water level and the ground there (test and look-shot hooks).

**One deck per profile** (#1789, `pipeline/world_tlm.py`). A piece's profile is read off *one* chain of swissTLM3D axes, not off
the nearest axis per 2 m sample: the chain that minimises each sample's distance to its axis plus `JUMP_WEIGHT` (2.0) per metre of
height jump between consecutive samples. Where that chain still steps over `MAX_RISE` (1 m per metre along the piece) it reads two
decks: if the shorter stretch reads an axis that lies `UNDER_DROP` (2.5 m) or more over or under another candidate at the same
sample (two decks stacked, not two bridges in a row), that axis is the neighbour's and the chain is solved again without it; of
what is left, the longest stretch is kept with the stretches that meet it end to end. Without this, decks that run close and
parallel at different heights read each other: at the A3 junction Brunau the layer-2 and layer-3 ramps lie within 8 m of each
other in plan and 8.5 m apart in height, and the profiles stepped up to the neighbour and back within 10 to 30 m, so the slabs and
parapets cut through each other.

A measured road deck end is seated on a bank *above* its measured height only if the blend onto it steps no more than 1 m between
two drawn samples (`seatFits`, `js/zuerich-bridges.js`); otherwise it keeps its measured height. The ramp 30166658 starts at the
Galerie Brunau, whose cover is 7.3 m over the deck: it used to climb onto it within 8 m, and now runs into the portal at deck
height. The committed tiles were patched in place rather than rebuilt from the OSM extract:

```bash
T=$(mktemp -d)
python pipeline/tiles_tlm.py --tiles poc/webgpu-zuerich/data --out "$T/tlm.json"
node poc/webgpu-zuerich/tools/rebridge-tiles.mjs --data poc/webgpu-zuerich/data --tlm "$T/tlm.json"
```

`tiles_tlm.py` re-matches the tiles' bridge roads (15 of 825 changed in the first pass: 30166658, 137477226 and 137477231 at
Brunau, plus 14378428, 39239532, 219038631, 288152480, 358990081, 365613466, 377211840, 377438208, 543888839, 656681144, 703111173
and 1377868778 — the same defect at the Sihlhochstrasse, the Letten and the Hardbrücke; the stacked-deck re-solve then changed
30166658, 14378428, 377438208 and 656681144 once more); `rebridge-tiles.mjs` resolves the frame's bridges again from the tiles
themselves and rewrites the baked decks that change, their tiles and `index.json`. It self-checks first: resolving with the
committed profiles must reproduce the baked decks of the tiles (812 of 824 come back identical in geometry and within a
centimetre in height — the tiles carry whole centimetres, the tiler resolved the bridges before it quantised the grid — and with
`--tlm` no deck it fails to reproduce is written). A patch that also changes how decks resolve passes `--before-bridges` with a copy of
`js/zuerich-bridges.js` as the tiles were baked with (kept in `js/` for its imports): the seat rule above was baked that way.
`tests/poc-zuerich-brunau-decks.test.mjs` keeps the junction's motorway decks within 1 m between consecutive drawn samples, ends
included. Their ends at the Galerie Brunau and towards the Uetlibergtunnel portal still stop at the portal in the open: tunnel
roads are dropped from the world (#1590).

**The Altstetten ramp and the Europabrücke decks** (#1790). Three more rules in `js/zuerich-bridges.js`, from a tester's shots of
the station Altstetten (a ramp ending in the air) and the Europabrücke (barrier pieces in the carriageway, doubled parapets):

- **A deck end runs down to its road.** An OSM bridge way sometimes stops before the structure does — at Altstetten the ramp
  1284235041 ends 34 m before the swissTLM3D axis does, its measured end 3.1 m over the service road that carries the rest —
  so neither the seat (the bank does not climb) nor the reach (it never comes up to the deck) finds that road. Such an end runs
  on along it at `DESCENT_GRADE` (10 %, the TLM slope there is 9.3 %) down to the terrain, `ceil(gap / grade)` metres, at most
  `DESCENT_MAX` (40 m), for a gap of 0.3 to `DESCENT_MAX_DROP` (4.0 m). Frame-wide that takes the ends hanging more than a metre
  over their road from 19 down to 10: the 9 that gained a run hung 1.1 to 3.8 m (among them the Europabrücke north ramps 30442422
  and 157976727). **The remaining 10 hang 4.3 to 11.2 m** and keep their height — that would be a ramp of its own, not the end of
  one: four around (-1640, -860), both ends of 14502407 at (-1490, -2170), and (-1720, -705), (-2578, -1474), (-1687, 2815),
  (-1495, 3669).
- **A sidewalk follows its carriageway.** OSM draws a bridge's sidewalks as footway pieces of their own and swissTLM3D does not
  measure them, so run linear between their ends they sink under the deck they belong to: 601078970 lay 3.3 to 6.7 m under the
  Europabrücke carriageway 27292996 for 200 m, its railing reaching up through the deck. An unprofiled footway piece now takes,
  every 4 m, the surface of the profiled road deck it runs beside (within `ALONGSIDE_GAP` of their edges, `|cos| >= BESIDE_COS`
  = 0.9, beside the deck proper and not off its clamped end), so a footbridge *across* a deck keeps its own line.
- **A carriageway's parapet opens towards its sidewalk.** Those sidewalk pieces overlap the carriageway (4.3 to 4.5 m from its
  axis, sidewalk hw 1.5), so the road parapet stood inside the sidewalk next to the sidewalk's own railing. It is left open
  there as it always was towards a ground road; the sidewalk's outer railing is the edge, and the car may drive from the
  carriageway onto the sidewalk deck.

The tiles were re-baked in place again, this time with the profiles they already carry (`--all`, so the change to
`js/zuerich-bridges.js` is the whole patch) and a copy of the module the tiles were baked with:

```bash
git show main:poc/webgpu-zuerich/js/zuerich-bridges.js > poc/webgpu-zuerich/js/zuerich-bridges-before.js
node poc/webgpu-zuerich/tools/rebridge-tiles.mjs --data poc/webgpu-zuerich/data --all \
  --before-bridges poc/webgpu-zuerich/js/zuerich-bridges-before.js [--dry-run]
rm poc/webgpu-zuerich/js/zuerich-bridges-before.js
```

805 of 824 decks in 120 tiles changed (every wall gains `side` and `t`). `--dry-run` writes nothing, and on the unchanged module
`--all` reports 0 changed tiles — the tool's own check that it moves nothing by itself. Since `--all` re-bakes every deck, the 12
decks the self-check cannot reproduce from the tiles' centimetre-quantised heights (each a run onto the bank that ends a metre or
so earlier or later) are listed and written rather than refused: held back, they would keep the walls of the old bake and so lose
their drawn parapet altogether. `tests/poc-zuerich-altstetten-decks.test.mjs` measures the committed tiles — the three ends within
0.3 m of the terrain, no wall and no drawn parapet 1 m or more inside another road deck at its height in the Europabrücke box,
the two sidewalks within 0.5 m of their carriageway.

**Deck joints at one height** (#2055). #1789 bounded the step within one deck's own profile but left the step between two decks
meeting at a joint unmeasured: at the Brunau junction 137881933's swissTLM3D axis starts only at t=88, so its first 88 m ran flat
at its extrapolated 42.12 m while the decks it meets there, 78508613 and 438296341, measure 44.33 m at the same point. A measured
deck end whose nearest axis sample is 4 m or more away now takes the measured height of the piece it joins there and ramps to its
first measured sample, in steps no larger than `DECK_STEP`, unless that ramp would climb steeper than 1 m per metre (keeping its
measured height instead, as `seatFits` does for a seat). `tests/poc-zuerich-brunau-joints.test.mjs` measures every such joint in
the Brunau box. The rebake changed 16 deck ends in 7 tiles; 14 lie outside the Brunau box, at the Sihlhochstrasse, the Letten and
the Hardbrücke junctions (377438208, 14379153, 28196360, 377211840, 5880361, 527811417, 401789568, 401789569, 502711245,
656681144, 17051721, 609261196, 609261198, 38687027).

**Untagged crossings** (#1545, `js/zuerich-crossings.js`, `js/zuerich-area-decks.js`, node-tested). A road or square that
crosses the water from bank to bank without `bridge=yes` is a bridge all the same. An open road whose stretch in the water
starts and ends on land, is 8 m long or more and reaches 3 m or more into the water is split there, and that stretch (2 m onto
each bank) becomes a bridge piece as above. A square (a closed outline) that reaches 3 m or more into the water and has two
or more stretches of its outline on land (its banks, 2 m or more each) becomes a deck area: a plane through its banks, each at
the median height of the terrain along it before the bed is carved, paved all over in the road surface, with a 1 m slab side,
parapets on the outline wherever it is not on a bank and no road meets it, and piers on a 12 m grid where the bed is deep.
The bed under it is carved as under any bridge. A quay that grazes the water outline, a road ending in the water and a square
reaching out from one bank stay on the ground. In this world the rule catches only the Rathausbrücke (road 8147286, a
pedestrian square with layer 1; its temporary Hilfsbrücke Süd is tagged); the Bahnhofquai (its end reaches into the Limmat
outline) and the lake promenade 28938433 (0.4 m into the lake) stay ground roads. The tile cut (#1551) marks them the same way
before it carves the beds; a deck area resolves with the bridge pieces and is baked whole, plane and parapets included, into the
tile of its outline's centre.

## Water

The terrain over the Limmat and the lake is the water surface itself (swissALTI3D), and each water body is drawn at a level read
off it, so without more the ground showed through the water. As in the game, the ground inside each water outline is lowered to a
bed under the surface (`js/zuerich-water.js`, the game's `bedDepth`: 0.3 m per metre from the shore, at most 6 m, here at least
0.4 m), except under ground roads and houses that reach into the outline. The world cuts the Limmat into 500 m tiles with levels
from 6.64 to 7.15 m; touching pieces of one named water whose levels lie within 0.75 m of each other share their median level, so
a flat reach has no steps. Where a river falls more than that (the Limmat below the Letten weir, the Sihl) its surface steps
there instead of lying metres off its banks: with one median for all 22 Limmat pieces, from the lake to Werdhölzli, the Altstadt
reach was drawn 2.5 m under the lake it flows out of and the bank poked through the water (#1865). The water outline is a
wall for the car only while no part of it stands on a deck or a ground road. Area water that OSM maps as piped or covered
(`tunnel`, `covered=yes`, `location=underground|indoor`; in this frame only the Sihl under the Hauptbahnhof) is left out by the
pipeline, so the track field over it is neither carved to a river bed nor drawn as a river, and the Sihl north and south of the
station — no longer chained through the culvert — is levelled separately (#1589).

## Rain (#2769)

The third step of `Shift+R` (`__poc.setRain(true)`, `?rain=1`). `look.rain` implies `look.wet`; `__poc.setWet` ends the rain.

- **Streaks** (`js/zuerich-rain.js`): two meshes of quads, 12 000 drops in a 56 x 30 x 56 m box and 7 000 in an 18 x 12 x 18 m box
  right in front of the camera. A drop is a seed in the unit box; the vertex shader wraps it around the box's centre
  (`fract(seed + offset)`), so the drops are fixed in the world and fall through it while the box follows the camera. The page
  moves a handful of uniforms a frame and no drop. A streak is the drop's path relative to the camera over 1/25 s (`rainStreak`,
  `js/zuerich-weather.js`): vertical with a light wind at rest, leaning against the direction of travel at speed. Far streaks are
  never thinner than a pixel and fainter for it.
- **Light**: each drop sums, in the vertex shader, the sky's ambient, the 16 pooled street lamps, the two headlight cones and the
  noses of the four nearest trams (`tramFronts`), so at night the rain shows where there is light and nearly vanishes elsewhere.
- **Not in the picture's bookkeeping**: the materials are additive, write no depth, and put zeros into the reflection pass's
  `normal` and `metalRough` targets (`material.mrtNode`), so SSR, bloom's input depth and every depth-based pass see dry air.
  The meshes join the scene in the first frame that rains (never in the start-up `compileAsync`, whose target has no such
  attachments) and leave it when the fade-out ends; while it does not rain `rain.update` is one test.
- **Shelter**: a 48 x 48 grid of 2 m cells around the viewer (`createShelterGrid`), one byte a cell: the height under which no rain
  falls -- the highest road bridge deck, or the hill over a tunnel tube -- or 0 for the open sky. It is filled 400 cells a
  frame, swapped in when complete, moved once the viewer is 12 m from its middle and refreshed every 2.5 s for tiles that loaded
  since. The streaks and the road's rings sample it as a texture (`rainReaches`). Rail viaducts, arcades and trees do not shelter.
- **Road** (`createRoadSurfaceMaterial`): behind `rainUniforms.uRain > 0` the normal gets rings on standing water (two layers of
  cells, one spreading drop per cell at a time), small splashes on the wet film, and further off a shiver; past that the puddles'
  roughness rises a little so no mirror stays still. With `uRain` at 0 the branch is skipped and every added term is exactly zero.
  The tunnel floor has no wetness, so it has no rings either.
- **Spray**: a pool of 96 puffs (`createSprayPool`) fed at the rear wheels from 18 km/h on, full at 72 km/h; not under a roof.
- **Sky** (`overcastPreset`, `js/lighting.js` `setOvercast`): an overcast copy of the active time preset -- a fifth of the sun, grey
  hemisphere light, 2.4 times the haze, a grey cloud deck over the scattered sky, and at night a dim warm city glow on it.
  `TIME_PRESETS` is never written, so leaving the rain gives the preset back exactly (`__poc.lightingState()`, `__poc.fog()`).
  The grade loses some saturation and bloom gains half (`RAIN_GRADE`). The horizon ring then fades by the scene's own fog
  (`horizonFog`, `sceneFogExpression`): with only its thin haze the hills hung dark in the air behind a city already gone.
- **Hooks**: `__poc.setRain(on)`, `__poc.state().rain`, `__poc.rain.stats()` ({ on, amount, shown, inScene, updates, streaks,
  spray, shelter }), `__poc.rain.settle()` (skips the fade), `__poc.rain.tune()` (the scatter gains, debug).

## Grass (#2846)

Two things, both on by default; `?grass=0` turns both off (the page is then as before), `__poc.grass` is the debug entry.

**Green ground.** The aerial photo is a winter flight: meadows are dull, banks and verges grey or brown, and the material
map calls everything the photo does not show green "asphalt". When a tile is built, `greenMapSteps`
(`js/zuerich-grass.js`, pure, in bounded steps like the rest of the build) works out a **green map** of 256 x 256 texels,
two bytes each: how green the ground is and what grows there (`GROWTH`: mown lawn, garden, meadow, bank, wood floor). It
reads the tile's material map (`gm.png`: grass is green, soil a wood floor, gravel half green, buildings, water, sett and
paving never), the **slope** of the height grid (steeper than about 10 to 18 degrees is a bank, green though the photo
calls it asphalt: the slopes beside the Wasserwerkstrasse, the motorway verges), and the OSM areas of the tile: a grass
park is a mown lawn, a paved park and a square stay bare, a meadow field is long and green, and a strip of 3.2 m along
every rail track stays bare. Both bytes are blurred once so no edge is hard. The terrain material
(`createTerrainMaterial`) reads the map per mesh (`userData.groundGreen`) and mixes the photo towards a grass colour
(`greenGround` in `js/zuerich-grass-look.js`: three muted palettes for lawn, meadow and wood, moved by a slow noise, at
the photo's own brightness within bounds, so shade and light in the photo survive), and gives the ground there the grass
grain of #2446. Roads, sidewalks, squares and bridges have their own meshes and are not touched.

**Blades.** `js/zuerich-grass-mesh.js` draws two instanced meshes of tufts (three blades in seven vertices, or a flower:
a stalk and a head) round the camera: a dense near square and a thin far one (`GRASS_LAYERS`). As in the rain a tuft is a
seed in the unit square that the vertex shader wraps round the square's centre (`latticeOffset`), so it stays where it
is in the world while the square follows the camera, pushed ahead along the view. What stands where comes from the
**field**, a 128 x 128 texture of one-metre cells round the camera that wraps (a cell lives at its coordinates modulo
128): the drawn terrain height in 16 bits, the density, and the growth and the tree shade in four bits each. The CPU
fills at most 420 cells a frame, nearest first, from the loaded tiles' green maps, `world.heightAt` (the drawn, graded
ground) and a check that blocks a cell within 0.7 m of a road ribbon, on a sidewalk, or inside the ring of a tunnel
mouth or street cutting. A row that comes in is empty until it is filled, and tiles that come or go have every cell
read again; an unloaded tile has no grass. The vertex shader reads four cells and blends them itself: height, ground
normal (a blade is lit like the ground it stands on), length by growth (7 cm on a lawn, 34 cm in a meadow, thinner on a
wood floor), a few flowers in meadows only, a gust that runs over the field, and a shade: tree shadows on the ground
are blob decals (#1900), which a blade in front of them would not take, so the tile records its blobs (`treeBlobs`) and
the field carries their darkness. Blades shrink to nothing over the far band of each layer and at its edge (no
popping), turn their one drawn side to the viewer, are never thinner than a pixel, receive the sun's shadows and cast
none. Both meshes are hidden when the camera is higher above the ground than the far reach.

| | normal | light (`?light=1`) |
|---|---|---|
| near layer | 40 000 tufts, 20 m square, gone at 11 m | 15 000, 18 m, gone at 10 m |
| far layer | 44 000 tufts, 76 m square, gone at 48 m | 14 000, 52 m, gone at 32 m |
| instance buffers | 1.34 MB | 0.46 MB |

**Cost** (GPU browser, `__poc.traffic.renderBench(30)`, six interleaved pairs on/off at a held view, medians): normal
+0.3 to +0.7 ms from the driver's seat and standing on a lawn, meadow or bank, +1.1 to +1.5 ms with the eye 0.9 m over a
meadow (every pixel of the lower half is blades); light within the noise from the seat, +0.8 ms in the meadow. Two
draw calls more. GPU memory: the instance buffers above, 64 kB for the field, 131 kB of green map per loaded tile
(about 6 MB with 46 tiles). No download: everything is worked out from files the page loads anyway, and no asset is
added. The green map costs a tile's build some 10 to 30 ms, spread over steps; the longest step of a load did not grow.
The WebGL 2 fallback draws the same.

`__poc.grass`: `on`, `stats()` (layers, blades, draws, bytes, the field's window and cells due), `show(false)` (hides
blades and tint without a reload, for a before/after), `cellAt(x, z)` (the field's cell), `greenAt(x, z)` (the green
map), `tune({ flowers, length })`.

**Not done.** The blades do not bend under the car and are not cut by fences or walls inside a green area (only what
the material map and OSM know is bare). Lawn blades are short and only show close up; from a few metres a lawn is its
tint and grain. A blade takes the tree blobs' shade but not the ground's fine grain, so near and far can differ a
little in tone, most in meadows at golden hour. The grass colour follows each tile's photo brightness, so a seam
between two photo tiles of different exposure stays visible. Gardens in the suburbs are as good as the material map,
which is coarse there.

## Tunnels (#1590, #1940)

The road and rail tunnels of swissTLM3D (`data/tunnels.json` TUN1, `pipeline/tunnels_tlm.py`) are the frame's tunnels: an axis
with the tunnel floor height at every point, a width per road class, and per end whether it is a real portal, an `edge` the frame
box cut, or a joint with the next tunnel. `js/zuerich-tunnels.js` answers them — the floor under the car inside a road tube, the
tube's collision walls, the shapes the ground is cut along, and how much of a polyline runs in a tube (the rail rule above).
A road tube is drawn with a floor ribbon, a lining (ceiling, side walls, light strips every 12 m) and an apron in front of a
portal (`js/zuerich-tunnel-mesh.js`); a rail tunnel has no tube at all, only its wall and an unlit black plane behind it.

**The inside of a road tube is drawn by its material, not built** (#2858, `js/zuerich-tunnel-lining.js`, the measures in
`js/zuerich-tunnel-look.js`). The lining stays a box of flat quads; every vertex carries `depth` (m from the nearest daylight end),
`lining` (arc length, height over the floor, offset from the axis, half width) and `look` (the tube's look and the surface), and the
shader draws from them a dark kerb, pale panels with their joints up to 3.4 m, bare concrete above, a band of luminaires along the
crown with a lamp on either side every 12 m, marker lights on the kerb every 24 m, an exit door with its sign every 96 m on one wall
and an SOS niche every 192 m on the other (both signs come from one small canvas atlas, no image file). No lamp is a light: the
lining, the floor and the motorway's lane lines **glow at the level the lamps would light them to** (`tunnelLamp`), the same at
midday and at midnight, and by day brighter over the first 70 m behind a mouth, as a real tunnel's entry lighting is. The sky's
ambient light is shut out behind the mouth (`tunnelSky`, an occlusion factor), while the sun and the car's headlights still fall on
the true colours.
What is built is little, and it lies in one more mesh per tile (`tunnel-trim`, the lining's material): a **haunch**, a quarter
circle of up to 1.6 m in each upper corner of a lined tube, inside the box of its section, which stays what it was for the car,
the cuts and the collision; and at a motorway tube's hill portal a **frame** of light concrete standing up to 6 m out of the face,
cut back towards its crown. The **lane signals** over a motorway tube's entry (its first end: TLM draws a one-way tube the way it is
driven) are plates in the light strips' mesh with a green arrow drawn from their uv. A tube's look follows its tunnel: `lined` for
every road tube, `plain` for an underpass (bare concrete, its lamp row, no entry lighting, no signals), `bare` for a footpath's tube,
which stays as dark as it was.

**A portal is a group of tunnel ends, not one end** (#1940, `js/zuerich-portals.js`, baked into `data/portals.json` PRT1).
TLM files a twin tube as two lines 5.7 m apart, so a head wall per end put a pier of each wall into the other carriageway — the
Ulmbergtunnel read as a white block on three legs. Mouths of the same kind that lie within `hwA + hwB + 2 · pier` of each other
and face the same way (directions' dot ≥ 0.8) are one portal: their openings are merged where they overlap or lie closer than
1 m, and one wall spans them all. The Ulmbergtunnel's west portal is then one opening 12.7 m wide over both carriageways, its
east portal one of 23.1 m over four ends. There are three classes:

- **hill** — the ground covers the crown by 1.5 m within 16 m of the mouth and stays so for 4 m. That depth is the **face**: the
  head wall stands there, not at the TLM mouth (at the Ulmberg the ground is 1.3 m over the floor at the mouth and 7.1 m at 4 m
  in, so a wall at the mouth stood 4.7 m free in front of the slope). Its top follows the ground with a 0.35 m coping, each
  opening is left as a flat arch, and nothing of the lining is drawn between the mouth and the face. In front of it lies the
  **cutting**: a convex ring from the face out to the **front** (a metre in front of the first ground level with the floor, at
  most 12 m out), flaring 0.5 m per metre, fenced by two **wing walls** that fall with the ground and closed by a **sill** on
  its front edge. Its floor is the **apron**, one lane per end at that end's own floor (the Ulmberg's east tubes lie a metre
  apart in height), and the approach road, its lamps and the car lie on that floor (`cuttingFloorAt`), so the road runs level
  into the opening instead of climbing the hill face. The approach road is wider than the cutting (Tunnelstrasse: two 9 m
  ribbons into a 12.7 m opening), so a ribbon keeps to the lane floor for 4 m beside the cutting as well, under the hill
  (`roadFloorAt`): an edge left up on the slope made the ribbon climb out of the cutting as a mound of road surface. 5 of the
  20 road portal groups are hill portals.
- **buried** — the ground stands a metre or more over the crown at the mouth already: the hill has closed over it and it gets no
  portal wall (the Ulmbergtunnel's two ramp pieces inside the hill). A rail mouth is buried by the same rule, a metre over its own crown across the whole opening (#2777: 7 rail ends, e.g. under the Bahnhofplatz and the Hirschengrabentunnel's two ends); it gets no wall, no batter and no cut either. The tube is walled up there instead, like an end the frame
  box cut (`isDeadEnd`), for the eye and for the car.
- **open** — everything else, and every rail portal the ground has not closed over: one closing wall per group at the mouth, 2 m beside the openings, up to
  `max(ground, crown) + 0.5`. 13 road groups (galleries, underpasses, the Milchbuck mouths whose TLM floor lies 5.4 m under the
  surface road) and 29 of the 36 rail groups (the other 7 are buried, #2777).

**A street's surface wins over a footpath tube's cutting** (#2837). TLM files the footpath beside the Ulmbergtunnel as a road tube 3 m wide, and
the hill covers a road tube's crown there only 40 m in. #2043 therefore let its two ends into the hill, for its lining stood free in the slope as a
black box. But the cutting in front of such a face is 53 m long and flares to 57 m: at the east end it laid the Tunnelstrasse's carriageways, 2 to 3 m
lower, on the footpath's floor, stood its wing walls across them and took the ground from under the Angererstrasse. Now the wings of a tube of
the class "… Weg" open only as far as they keep clear of every street (`clearFlare`; the west end keeps its portal this way), and where the cutting
takes a carriageway all the same it is not made: the end is `buried`, and its `s` says how far in the tube starts (`startUnderTheHill`), so nothing of
it is cut, walled or lined before the hill covers it. The east end is closed this way (14 hill, 6 buried and 19 open road portals).
Under a street such a tube is as low as a footpath's is built (`FOOTPATH`, 2.5 m) and keeps the ground from 2.9 m over its floor, not from 4.5 m: it lay
open over 20 m under the Parkring, where 4.2 to 4.4 m stand over it.

The ground is cut **exactly along** the tube footprints and the cuttings (`js/zuerich-clip.js`, `terrainSurfaceSteps`): a 4 m
terrain triangle that a shape crosses is split along it and the pieces inside are dropped, instead of dropping the whole triangle
by its centroid, which left a saw-tooth edge. A tube's footprint drops the ground where less than 1.5 m of it would stand over
the ceiling, and reaches 3 m out of a mouth that stands in the open (8 m at an open road portal, #2821, below); a cutting always drops. Only the 33 tiles with a tunnel
change, by a few hundred vertices each.

**The hill is a surface, not a solid.** The terrain is drawn one-sided, so wherever a look gets past the concrete and the lining
it passes through the hollow inside of the hill and out the far side — sky and houses where rock should be. Everything a portal
draws therefore has to be closed towards the road:

- the portal concrete is one-sided too, so every wall is wound to face where it is seen from (`addUpright`): the head wall and a
  closing wall out of the hill, the wing walls into the cutting, a lane riser towards the lower lane. A head wall wound the other
  way is simply not there from the road, and the tube then stands as a free black box under a rim of terrain;
- a tube rarely runs square to its portal, so its lining ends **in the plane of the face** on both sides (`shellSides`) instead of
  square to its own axis;
- **jambs** close the parts of an opening no tube stands behind and lap 0.3 m behind the head wall, and a **lintel** closes the
  gap between the arch (at the crown of the highest carriageway) and a lower carriageway's ceiling (`addJambs`);
- the wall across a dead end is carried on to a twin standing within 1.5 m of it (`endWallReach`).

The portal concrete is `0x7d7b74`, matte and weathered (`createPortalConcreteMaterial`); the lining is darker still and darkens
over the first 20 m from the nearest daylight end (a `depth` vertex attribute), and the shell casts shadows, so the floor inside
lies in its own shadow rather than being lit through the hill.

**A road only comes down to a portal it runs into** (#2762). `roadFloorAt` takes the road that asks: one whose ground stays over 3 m
above the portal's floor wherever it passes (`ON_THE_HILL`) runs over the hill and keeps its ground; before that the Winterthurerstrasse
dropped 15 m to the Milchbucktunnel's floor and rose again behind it. At an **open** mouth the 4 m grid smears the edge of the hill up to
5.7 m out over the street (swissALTI3D reads 75.5 m at the Hirschwiesentunnel's mouth, the grid 77.3 m, TLM's floor lies at 75.25 m), so
a street that runs through the opening lies no higher than the tunnel's floor plus 0.2 m per metre in front of it (`APPROACH`). The street
cuttings and the road bed read the same heights when they are baked.

In the bake of the portals (#2762):

- a **face** counts only where the cutting before it takes at most 16 m of ground the tube itself keeps (`faceKept`). Three ramps with 5 to
  7 m of ground over them (portals 59, 66, 70) had their face 34 to 43 m in, and the cutting opened the streets over the tunnel; they stand
  in the open now, like their neighbours. The footpath tube's two ends (5 and 13 m) stayed hill portals (one of them until #2837);
- a **wing** opens less where a street runs along the hill beside it (portals 46, 57, 74), or the cutting takes its carriageway;
- the **batter** leaves out the grid points on a street in line with the opening before the cutting where it would stand over 1 m on it (it
  buried the ramps into portals 46, 57 and 74 by up to 6 m), and those in another portal's open mouth (the Wasserwerkstrasse's, by portal 40).

**Around an open mouth the drawn ground is no real ground** (#2821). Within 8 m of it (`SMEAR`) the grid holds the hill's edge, not the road:
its slope stands on the road in front and hangs into the opening behind.

- In front of an open road portal the terrain is cut away as wide as the tube. The road, the car and the **forecourt** (`addForecourt`) take
  `forecourtAt` instead: straight from the ground 8 m out down to the tunnel's floor.
- Behind it the ground stays only from the full ceiling up; the lining is the roof there.
- A road tube's cut runs along the height limit itself (`clear`, `clearPart`) instead of keeping or dropping a piece by its middle, and the
  ceiling is lowered under the lowest ground over the tube's **whole width** (`clearAlong`), not only over its axis.
- A road mouth is **buried** only if the hill also stands over it 8 m in front. The Schöneichtunnel's entry lies 4 m behind the hill's edge and
  was walled up.
- **OSM's open way may run on into TLM's tube** (37 m at the Schöneichtunnel). A road that leads into an open mouth and ends inside its tube
  lies on the tube's floor all the way (`runFloorAt`); its ribbon used to climb onto the hill 6 m in, a wall of road across the tube. The road
  bed claims no ground on such a stretch. A street that leaves the tube's footprint again runs over the hill as before.

**A hill portal is finished on the ground as it ends up** (#2858, `js/zuerich-portal-rim.js`). The walls' tops used to be baked before the road bed,
which lifts the terrace over the Milchbucktunnel's north mouth by up to 5.7 m: the ground hung over the head wall in 4 m teeth with the sky under it.
The last bake (`finishPortals`, order below) writes per hill portal:

- `top`, `wings`: clean lines over the bedded ground, no lower than it. The head wall takes the upper hull (`hullOver`), a wing bridges teeth up to 8 m long
  and follows the hill's own sweep (`bridgedOver`), none where a street runs within a cell of it (its carriageway would be raised);
- `rims`: how high the ground lies along those walls. `terrainSurfaceSteps` puts the ground's cut edge there (`rimAt`), so there is no gap whatever the
  grid holds. Where the ground is over 2 m lower beside a wing (a gallery) it stays;
- `level`: the grid points in the cutting within a cell of its front edge, written last by `gradeTile` at the level of the road in front. The batter had
  filled them, and their cells reached out as a ridge across the road, for the eye, the ribbon and the car;
- `joins`: where a street cutting's wall ends within 3 m of a wing's front corner, the wing carries on to it, and the strip of ground between the two
  cuttings lies level. That cutting has `wing` at the end, where its wall no longer fades to the ground.

**A sidewalk on the hill over a cutting stays up there** (`cuttingsUnder`): it took the cutting's floor inside it and hung down through the opening (at the
Ulmbergtunnel's east mouth right across it). A **bridge pier** in a cutting stands on its floor, each column on its own ground.

A finer grid round the mouths is not built: what it would cure and cost stands in `docs/superpowers/specs/2026-12-31-zuerich-fine-ground-design.md`.

**A street beside a gallery lies on the gallery's floor** (#2876, `js/zuerich-galleries.js`). Where a street runs in the open along a tube TLM draws
as a `gallery`, and its surveyed profile (`zp` in the tiles, swissALTI3D 2 m) lies within 1.5 m of the tube's floor, the 4 m grid holds the slope
smeared from the wall between the two, not the street. In the frame that is the Wasserwerkstrasse only (road 25956729 beside the tubes 68 and 69): it lay up to
4.4 m too high, 0.25 to 0.3 per m askew, and the car fell from it into the tube. `tools/galleries.mjs` lays such tubes and writes them back into
`data/tunnels.json`; TLM's own line and width stay there in `tlm`, so a second run changes nothing:

- two lines that lie in each other's carriageway all along are the **lanes** of one gallery and together as wide as TLM's class (68 and 69: 8 m each on lines
  2.8 m apart became 5.3 and 5.2 m); they reached over the street's centre line;
- the lanes move aside until their wall stands at most `CUTTING.inner` (1.2 m) inside the street's edge, and a mouth moves on until the street that leads
  into it ends in its middle (4.2 m at most). A tunnel joined to the gallery's end comes along (59);
- the grid points under the street, and under its next way as far as that runs beside the tube, take the tube's floor (`street` of `data/portals.json`, written by `gradeTile` right over the batter), so the beds and
  the street cuttings are baked on the street's real level, and the cutting's wall stands on the line of the tube's wall (`galleryKerb`).

**A street that crosses in front of a hill portal is no part of its cutting** (#2876, `behindTheStreets` in `js/zuerich-portals.js`). The Milchbucktunnel's
exit opens onto a level junction; its cutting reached 21 m out and its wings stood up to 2 m high across five carriageways. The cutting now starts 0.5 m behind such
a street, the tube with it (`from` of the portal's end), and the grid points under the streets there come down to the level of the mouths round the junction. A street
up on the hill (more than 3 m over the floor) does not count; in the frame only portal 41 has one that does.

**No wall where none is drawn** (#2876): between a hill portal's mouth and its face a tube has no collision wall any more (the wings are the walls there), and
where two joined road tubes of different names run into each other on one level (0.5 m) neither has a wall across the other.

**`data/portals.json` is baked, not computed at runtime**: a tile would sample a neighbour that is not loaded yet, and only its
20 m coarse heights, so the wall would differ between loads. Re-bake it after every re-tile —
`tests/poc-zuerich-portals-data.test.mjs` rebuilds it from the committed tiles and turns red when it is stale.

## Street underpasses (#2773)

swissTLM3D files a street that dives under a square or a railway as `Unterführung`, not as a tunnel, and the tunnel filter left those
out: at the Bahnhofquai the ramps climbed back up to the square. Worse, the road bed (below) took the open ramps for a street that
banks and pulled the square down to them, by up to 2 m, with the tram tracks and the platform house in the hollow.

`pipeline/tunnels_tlm.py --underpasses` writes the axes with their floor heights to `data/underpass-axes.json` (UPA1), and
`node poc/webgpu-zuerich/tools/underpasses.mjs --list` bakes `data/underpasses.json` (UPS1) from them (`js/zuerich-underpasses.js`). It
holds tunnels, portals and ramp walls in the formats of `tunnels.json`, `portals.json` and `cuttings.json`, with ids that follow theirs;
the page adds them at load, so those three files stay as they are. An underpass is a road tube with less over it (`UNDERPASS`: the ground
stays from 3.6 m over the floor, the ceiling is 3.2 m or more) with an open portal at each mouth, and its ramps are street cuttings whose
floor falls to TLM's floor at the mouth. The axis is moved sideways onto the OSM streets. A ramp's wall stands nearer where a house or a
street stands in its line (`kerbs`, per sample), none stands between the two ramps of a twin, and it runs down to the street at its end. Where a street cutting's wall carries it on, it ends on
that wall's own end (#2837): a joint at the next sample left up to 2 m between the two walls cut open, a pit behind the ramp's at the Bändlistrasse.
Where a wall stands inside the carriageway's edge at the mouth the portal opens between the walls only (`betweenItsWalls`): the rest of the opening
stood as a dark triangle over the bank behind the wall.
For a car the ramp's floor reaches 0.5 m into the mouth (`mouthFloorAt`): a ramp rarely leaves the tube quite square, and in the wedge between them there was no floor, so a car
coming through it could stand up on the square, 5 m higher.
The strip between twin ramps has no wall and so no bench: it lifts no ground beside it.
The 4 m grid smears a ramp's edge into the square, so the grid points beside the ramps and over the mouths are raised to the level behind
them (the portals' `batter`), and the road bed leaves them alone. Sidewalk slabs are cut along the walls.

An underpass is taken where a street the car drives leads into both mouths, the ground covers its whole length by 3.6 m, no house stands
over it, and both ramps come up to the ground. Of the 44 in the frame that is nine: **Bahnhofquai** and **Tunnelstrasse** (both carriageways
each), **Bändlistrasse**, **Langstrasse**, **Remisenstrasse**, **Stallikonerstrasse** and **Uitikonerstrasse**. The other 35 stand in the file
under `left`, each with the reason:

- **Leonhardstrasse**: houses of the ETH stand on it from the mouth on. A house's collision ring knows no height, so the car would stand still
  in the mouth.
- **Winterthurerstrasse** (both carriageways) and the two service lanes beside it, at (261, -2876): four mouths side by side on two levels,
  about 5 m apart. (The two places of #2762 on the Winterthurerstrasse lie 200 m farther north and are no underpasses.)
- **Altenhofstrasse**: only 3.54 m of ground over the floor.
- **Bändliweg** and the unnamed one at (-1470, 1794): a ramp does not come up to the ground on the street's line.
- 27 more: no street the car drives leads into both mouths (foot and cycle ways, service tunnels).

**A cutting on a ramp knows the underpass** (#2834, `underpassRamps`). The Tunnelstrasse's and the Bändlistrasse's street cuttings start right at
the mouth, and read off the smeared grid their floor lay 0.5 to 1.4 m over the tube's: the underpass was left out and the ramps ended blind, a
pit before a wall. Where an underpass is left out for the cutting's floor at its mouth alone, the cuttings are baked once more with its ramps: 14 m of straight fall
from the ground to TLM's floor, and a wall that ends at the portal, as high as the ground over the tube. A ramp whose underpass still does not
stand is taken out again.

**Order of the bakes:** portals, cuttings, underpasses, rail bed, road bed, the **cuttings once more** (#2834): their walls' ends rise out of
the ground the beds leave, and the **portals once more** (#2858): so do their walls, and a wing joins the cutting's wall beside it. That changes tops only. Neither bed reads them, and a cutting an underpass's ramp runs on (`continues`) keeps to the raw
ground, so nothing has to be baked a third time. `tests/poc-zuerich-underpasses-data.test.mjs` rebuilds the file,
turns red when it is stale, and drives the car through every underpass both ways.

## Street cuttings

Where a street lies well below the ground beside it, it runs in a **cutting between retaining walls**, not in a trench of soft
earth mounds (#1989, `js/zuerich-cuttings.js`, baked into `data/cuttings.json` CUT1). At the Tunnelstrasse the car stood at
y 16.6 m and the houses beside it at 23.7 m, the mounds reached up to the facades, lamps stood on the bank, and the car could
drive up between the houses.

A road side is a cutting where the **bank** — the ground 8 m past the carriageway edge over the road's own ground, less the
slope that carries on to 16 m out — reaches **3 m** and holds, down to 1.5 m, over at least **12 m**. The second term is what
keeps an ordinary hillside street out: there the ground keeps rising past the probe. A sample is dropped where the wall would
stand within half a metre of a house, in another road's carriageway at the floor's own level (the other carriageway of a twin, a
side street climbing out, a junction — a street along the *top* of the bank does not count, the wall belongs between the two of
them), or inside a tunnel tube or a hill portal's cutting, which #1940 owns. Over the committed frame that is **470 cuttings and
18.7 km of wall**: Tunnelstrasse, Rämistrasse, Seilergraben, Wasserwerkstrasse, Manessestrasse, the Sihlhölzlistrasse and the
motorway trenches.

Three rules decide where a wall runs and how it ends (#2801, measured with the patrol's own checks over the committed frame: **Einschnitt endet mit
Stufe** 20 to 3, **Mauerende springt** 33 to 0):

- A **rail tube lies under the street, not in it**. Its footprint holds the centre line of the Rämistrasse (the Hirschengrabentunnel's ceiling,
  floor 18.3 m + 7 m, reaches the cutting's floor at 25.3 m), so the whole wall beside it was dropped, 4 to 6 samples with 8.7 m of bank, and the
  ground stood over the carriageway. A rail tube (`tubeOwnsSample`) owns a sample only where its footprint reaches the **wall foot** and the ground
  there is under `KEEP.rail` (8.5 m) over the tube's floor, the rule the terrain's own clip uses; a road tube and a hill portal own it as before.
- Two ways that **meet at one node** join into one wall although their mitred wall feet are 2 m apart in a bend (`CUTTING.joinNode`, 2.5 m between the
  end samples; the Rämistrasse at (392.7, 347.4) had two 4 m dead ends there). Rämistrasse from (332, 411) to (463, 232) is now one wall of 111 samples.
- **Every end rises out of the ground no steeper than 0.8 m per m** (`CUTTING.endSlope`): a free end fades over `max(runIn, wall / 0.8)` (both ends
  free: a quarter of the length at least), and a dead end against a tunnel's samples, a side street or the road's end tapers the same way instead of
  standing square, 4 m of wall within one sample. A dead end against a **house** keeps its top (the house face carries the wall on, #2707), and a fade
  never takes the plateau of 4 m (`CUTTING.plateau`) a short wall needs against the patrol's "Mauer steht frei". 3 short walls still step.
  The ground is the **bedded** one, with the rail bed and the road bed written in (#2834): the bed lowers it at a wall's foot, and the Beckenhofstrasse's
  ends stood in spikes over it. The limit holds from sample to sample, also where the ground at the foot falls away within the fade (`holdSlope`).

**Not solved here** (#2801, #2805): a bank behind a row of **houses** (the wall would stand in the footprints, `CUTTING.houseGap`) leaves the street without
a cutting: no floor, no corridor, the terrain's 4 m grid slants over the carriageway (Universitätstrasse at (378, 344): 9 m of bank on 48 m,
**Stützmauer fehlt**); the house face is the retaining wall there, and a cutting that keeps its floor and corridor but draws no wall is a new kind of
sample (a flag per sample in `data/cuttings.json`, the mesh, the collision ring and the lift would read it). And a street that **ends at a hill face**
(lane 27390441 at (293, 348): the ground rises 3 m within 4 m ahead of its last sample, the banks beside it are under 0.5 m, so no cutting is meant
there) needs a head wall at the road's end, which no cutting is.

A cutting is drawn like a portal's: the terrain loses the corridor between the far carriageway edge and the wall line
(`hw + 1.5 m`, the back of the pavement) along the same exact clip, the grid points from a cell inside the wall out to the probe
are **lifted** to the top of the wall so the ground up there lies level instead of sagging in, a paved floor fills the corridor
and a concrete wall with a 0.35 m coping stands on the wall line (`cuttings` tile stage, `js/zuerich-cutting-mesh.js`, the
portals' concrete). The road ribbon and its lamps lie on the cutting floor, the car's ground in the corridor is the floor and on
the bench the top, and a wall is a collision ring, so the car cannot climb the bank; a bridge deck over a cutting still wins.

Where a **street up on the bench** reaches over the wall line, the wall stands nearer, up to 1.2 m inside the carriageway's edge (`kerbs` per
sample, #2762), as an underpass's does; without that the corridor cut the upper street's carriageway away and its ribbon fell onto the
lower floor (the Bucheggstrasse's side lane, 5.7 m beside a trench 4 m deeper). 31 cuttings have such a stretch, 1.1 km together. Where
the upper ribbon's edge still reaches over the wall it keeps its own level (`roadAt`). The lower street's own edge behind such a wall stays on the
floor (#2837): it used to climb the wall as a sand-coloured bank.

A wall that has started **carries on beside a street that comes down to it** (#2837) as long as that street lies more than `keep` (1.5 m) over the
floor, whatever the hill does behind it. It used to stop where the street came under `rise` (3 m), and without a wall the 4 m grid holds one slope
across both streets: bumps of 0.6 m in the Tunnelstrasse, either side of its underpass. 31 road sides have more wall by it, about 0.6 km. No wall
starts at such a street, and a run too short for a wall without it stays one. Beside a street on the bench a wall is no higher than that street: read 8 m behind the wall, its top was the hill's.

Near a cutting a ribbon's edge falls at most 0.25 m per metre off its own centre line and lies over the ground's creases between two of its
rows (`shoulderAt`, #2762), for the grid slants down into the trench under the street beside it.

The hole, the floor and the wall share **one outline, mitred at the bends** (#2391), so nothing is open where two samples meet; a step
in a bend tighter than the corridor is wide keeps its square ends. The grid points inside the corridor count as lifted only for the
ground behind the wall. For the ground across the road they keep their own height (`seatAt`), so the lift does not tilt it.

**`data/cuttings.json` is baked** for the same reason as the portals, from the committed tiles and in seconds:
`node poc/webgpu-zuerich/tools/cuttings.mjs` after every re-tile (and after re-baking the portals: the bake reads their batter), and again after the
road bed (see the order of the bakes above).
`tests/poc-zuerich-cuttings-data.test.mjs` rebuilds it and turns red when it is stale. Without the file every answer is empty and
the page behaves as it did before.

## Ground beside the rail tracks

A track's seat is the raw terrain smoothed along the track, so where the 4 m grid climbs beside it the ground stood over the rails
(#2503, `js/zuerich-rail-bed.js`). There the grid points are **lowered**: a strip 3 m either side of the centre line at the seat, then
a 1:1 bank. Streets keep their ground, and so does a higher track beside a lower one. The hill over a rail
tunnel stays high enough to be drawn. Nine places are left where a street or a higher track holds the ground; the patrol lists them as *Gelände über Gleis*.

**`data/rail-bed.json` is baked** for the same reason as the portals: `node poc/webgpu-zuerich/tools/rail-bed.mjs` after every re-tile
and after re-baking the portals. `tests/poc-zuerich-rail-bed-data.test.mjs` turns red when it is stale. Without the file the ground stays
as it was.

## The ground across the streets (#1877)

The height grid carries a hillside's slope straight through a street, so where the ground banks up across the carriageway it clips the
car's body corners even with the body rolled to the cross slope (#1864). There the grid points near every road the car drives
(`isDrivable`, so the Altstadt's pedestrian ways included) are set to the road's seat -- the ground along its centre line, smoothed --
so the ground across the carriageway is level; past the strip the ground as it is is pulled to the seat by a fade that dies out over
18 times its own offset, so the drawn ground never steps more than a patrol threshold's worth per cell and a street crossing a
neighbour's fade does not read banked. Where two roads' claims meet the two
nearest blend, and a move over 3 m under the carriageway skips and names the road (a retaining wall is a cutting's job). Only
stretches that bank by more than 0.12 per m are treated; 32 roads in the frame are named as skipped by the bake. The water is left
alone: no grid point inside a water body of `data/global.json` or within one cell's diagonal (5.7 m) of its outline moves, so no
triangle that draws a river or lake bed changes (the quays' terraces had raised the Limmat's carved bed over its surface), and roads
on another OSM `layer` (viaducts, underpasses) are not treated, like bridges. Baked bridge decks keep their ground (#2656): the
deck heights and their piers were measured against the ungraded ground, so no road's strip or fade moves a grid point in a deck's
end zone, and under the deck proper none raises a point to within `deckClear` (2 m) of the deck — a ground road's seat where it
meets a deck joint is the deck end's own height, which is the ground the deck end was baked on.

A second pass keeps a lane level that the first pass tilts (#2657). A lane that lies level on its hill claims nothing, so in the
Niederdorf, where the lanes are a few metres apart and steep along their length, a treated neighbour's strip and fade laid the
neighbour's grade across the level lane (0.15 to 0.27 per m on seven lanes, the car leaning hard towards a house wall). So the bake
grades the ground once, then reads every road again: where its carriageway now banks over 0.1 per m and the raw ground does not, for
at least two samples in a row (4 m; a bank at one sample is a junction's corner, and restoring the hill there sank the car 0.35 m at
the #1877 cell 6,-17), the road keeps its own ground there (6 m either way), under its carriageway and one grid step (4 m) past it, fading back into the
neighbours' terrace over the next 8 m, beside the stretch only (never along the road past its ends). It yields to another road's
carriageway and its 4 m (a lane's mouth keeps the street level), and it does not apply within 12 m of the road's own treated
stretch, whose transition is its own terrace. Frame-wide `roadCrossfall` findings went from 907 (345 of them made by the bed) to
591 (61 made by the bed), measured over each road's first tile fragment on 2026-12-26. 50290646 still banks 0.14: it banks 0.15 on
the raw ground already (its T junction with 64442901), so the bed did not make it.

A road the first pass moves off its **own level** gets it back in the second (#2762). The bed never moves a road's own centre line, so where
that stands more than 1.2 m off its ground a neighbour on another level did it: in the north interchange the strips of ways 8 to 10 m apart
and 4 to 5 m apart in height overlap, and the motorway near Irchel climbed 4 m and fell again within 40 m; a lane that ends on a steep street
laid a flat step across it (Chapfstrasse). There the road keeps its own terrace (or its raw ground, where that lies level), and of two such
roads the one whose carriageway is nearer has the grid point. Two lines side by side within 5 m on two levels stay blended, for a 4 m grid
holds no edge between them, and a jump of the raw ground is no level to keep. The price is a little more crossfall at the edges where two
levels part. Service ways and pedestrian lanes are left out: they lie a few metres apart on one slope, and keeping their level brought the
hill back into the street beside them (#1877 cell 6,-17). A third pass protects the lanes the kept levels bank, by the rule of #2657.

In front of a cutting's wall the grid points take the cutting's floor (#2654), but only beside its run: a point whose nearest place on
the **whole** run is one of its ends, and that lies beyond it, has no floor (#2726). Asking each 2 m step of the run by itself let the inner
samples reach up to `hold` past the end. At Central and at the Wasserwerkstrasse that made a plateau 0.3 to 0.5 m over the road and a
crest behind it; 772 of the 1328 run ends in the frame were affected.

Beside its **own** cutting's run a road claims the grid points with the run's floor, and its seat runs into that floor (#2837). The strip of the
last sample before the run reached past the run's end with the raw ground's seat, a step of 0.4 m across the Tunnelstrasse. And a street on the bench
claims no point on the lower carriageway 2 m or more past its own (`underTheWall`): its strip stood as a ridge between the two carriageways.

Three places a road's bed keeps away from (#2834, #2822):

- the **hill over a tunnel it runs into** (`hillsBehind`): behind the mouth's plane, 53 m deep and to either side, it lowers nothing, and
  its fade grows from nothing to full over the 24 m before it. Its seat at the
  mouth is the tunnel's floor, and its strip and fade dug 8 m into the Angererstrasse over the Ulmbergtunnel and 11 m into the hill between the
  Uetlibergtunnel's tubes;
- the **bench behind its own wall** (`benchOf`): beside a run of its own cutting it claims nothing behind the wall line. Its open stretch past the
  run's end reached round the wall and left a pit 6.5 m deep behind the Beckenhofstrasse's;
- the **level past its own cutting's end**: the run's floor stays where it is, so there a neighbour may move the street's centre line by
  `liftKeep` (0.4 m) only, not by `lift` (1.2 m), before the street keeps its level as above. The Ottikerweg made a step of 1.3 m beside the
  Ottikerstrasse's wall end. A street on the hill over a tunnel's mouth keeps its level altogether (`hillsUnder`).

**`data/road-bed.json` is baked** like the rail bed: `node poc/webgpu-zuerich/tools/road-bed.mjs` after every re-tile, after re-baking
the portals, the cuttings, the underpasses and the rail bed. It takes ten minutes or more; bake the cuttings again after it (#2834).
`tests/poc-zuerich-road-bed-data.test.mjs` rebuilds the file and turns red when it is stale; the rule itself is node-tested in
`tests/poc-zuerich-road-bed.test.mjs` over a synthetic slope. Without the file the ground stays as it was.

## Roads and houses (#2803)

OSM draws some ways through a house: a passage, a garage hall, a courtyard path, or a footprint that is a few metres off its street. The page draws
the house solid and the car's capsule (`BULLDOG.collision.r`, 1.0 m) cannot follow a line that runs deeper than that inside it: the car reaches the
facade and stands, the autopilot reports `stuck` (7 of the first night's 8 stuck findings). Measured on the frame's 345 tiles (`tests/poc-zuerich-road-facade.test.mjs`):
98 drivable ground roads run 3 m or more inside a footprint (the issue's 108 counts road pieces per tile: 56 pedestrian, 39 service, 3 residential), but
53 of them (52 pedestrian) lie less than 1 m inside -- the pedestrian zones' outlines are laid on the walls and the car slides along them (its push-out
gives it room), nothing to fix. The other 45 (50 with the shorter runs) are the class that stops the car: 34 dead ends and halls (`covered=yes` service
ways inside big buildings among them), 4 lines through a house deeper than 3 m (real passages, or a footprint over the street) and 12 that cross a footprint
less than 3 m deep (thin houses, sheds). None of the 91 `tunnel=building_passage` ways of the OSM extract reaches the tiles (the tiler drops tunnels), so the tile data carries no
passage mark at all.

`zuerich-road-facade.js` `clearRoad` applies two general rules to every drivable ground road (not a bridge, layer 0, not a TLM underpass) of a tile when it
loads (`tiled-world.js`, before the road grid, the route graph and the ribbons are built; the tile files and the baked road bed are not touched):

- a run less than `FACADE.car` (1 m) deep is left alone;
- a deeper run is cut out and the road ends at the facade (a piece under 3 m is dropped). Of the frame's 48 road pieces: 30 are gone altogether (the halls and stubs
  that lie wholly in a house), 10 got a facade end, 8 are cut in two (the lines through a house). The passage itself is the follow-up of #2803: a way to drive
  through (the building's collision opened along the passage, a rectangular opening with dark walls and a ceiling at least 3.2 m clear, only under a tall
  enough house); until then a passage is a street that ends at each facade.

A third rule, moving a line that only clips a footprint sideways out of it (up to 4.3 m, fading out over 4 m), was built and measured against the frame: it applied
to none of the 48 pieces (every deep run is a dead end or crosses the house), so it is not there.

Traffic: the baked lane network has no footprints. `tools/lane-facade-closures.mjs` finds the ground lanes and junction curves whose line runs 1 m or more
inside a footprint (6 lanes, 4 curves at one junction in the south-east corner of the frame) and writes them to `data/lane-facade-closures.json`, which the page
loads with `data/lane-closures.json` (`{ x, z, r, level, reason }`; `movements: true` closes the junction curves whose middle lies inside instead of the
lanes). A closed lane loses its traffic and a lane left without a way on becomes an exit; the three streets of the issue lose their lane that way
until the lane bake (`pipeline/lanes_osm.py`) knows the footprints. A test fails when the file is not what the tool finds.

Patrol: `roadThroughBuilding` measures the road as the page keeps it (so a finding is a stretch the rule missed: a footprint homed in the neighbour tile, 2 roads
of the frame); 48 road pieces before, 0 after.

## Zebra crossings (#1902)

The OSM crossings with stripes — `highway=crossing` nodes tagged `crossing=zebra` or `marked`, or `crossing:markings=zebra|yes`
(the Swiss Fussgängerstreifen; `crossing=traffic_signals` and `uncontrolled` without a markings tag are not) — on ways the game
draws as drivable road ribbons at ground level. Bridges and tunnels are left out: the stripes would not lie on their decks or
floors, and a crossing node on two road ways becomes one crossing of the wider way. Crossings whose stripes would overlap become one (#2408): two
nodes a few metres apart on one carriageway — one per parallel or merging way, or one on each one-way half of a dual
carriageway — with axes within 20°, centres less than a stripe length (3 m) apart along the axis and stripe bands that overlap
or leave less than one regular 0.5 m gap, transitively (three ways side by side are one crossing). The merged crossing takes the
widest way's axis and spans the union of the ways' widths (2100 nodes → 2068 crossings, 30 merged). They come as the **baked sidecar
`data/crossings.json`** (format `CRX1`: `[[x, z, deg, width, kind], ...]`, x/z world metres at 0.1 m, `deg` the road axis 0..179,
`width` the road width, `kind` 0 zebra / 1 marked — both drawn the same), so **no re-tile is needed** and the tiles stay as they
are (`pipeline/crossings_osm.py`, `pipeline/tests/test_crossings_osm.py`). The count and the 150 kB file budget are checked in the
Weltbau step below.

Each crossing is drawn as **yellow** stripes — Swiss Fussgängerstreifen are yellow (SSV Art. 77, VSS norm), not white as in most
of Europe; lane lines and bike lanes stay white (#2378) — 3.0 m long along the road axis, 0.5 m wide with 0.5 m gaps, spread over
the road width minus 0.6 m and centred on the OSM node (`js/zuerich-crossing-marks.js`, pure, node-tested): the stripes follow the
node and its baked axis, not the tile polyline, which the tiler simplifies by up to about 1 m. They lie 0.04 m over the road surface
**as the roads stage drew it** (polygon offset against z-fighting): each bar is cut to the ribbon triangles under it that a
street at the crossing reaches (the car's 1.5 m deck reach, from the centre's ground or the piece's own, whichever is higher) and
each piece lies on its triangle's plane, so the stripes lie exactly 0.04 m over the road and **end at the road's edge** — a merged
crossing or a node on a way the tiler simplified no longer runs onto the pavement, and no corner drops to the ground under the
higher edge of the ribbon (-500.9/3141.4 was shredded there). A piece whose middle lies under a higher reachable triangle (the
street under a deck that runs over its bank) is left out. The ribbon is flat between its vertices (2 m along, at most 3 m across, #2741), so over a
dip it can still lie a little above the ground, and at a bridgehead the deck piece runs over the bank (Rudolf-Brun-
Brücke, 20.9/-270.8: the deck 1 m over the ground) — on the ground the stripes lay under the drawn surface there, cut up or out of
sight. A bridge overhead is out of reach, so a crossing under it stays on its street. The ribbon is the ground the road lies on — in a
street cutting its floor, in front of a portal its apron; a tile built without its roads stage lays each bar as one quad on that
ground. One `crossings` mesh per tile in the `markings` stage after `roads` (`js/zuerich-crossing-mesh.js`, the `crossing` material; colours in
`js/zuerich-marking-colours.js`). A crossing belongs to the tile holding its centre, so one on a tile edge is drawn once. **Without
`data/crossings.json` the page loads and draws no stripes** (`loadOptionalJson` answers an empty list), so the code ships before
the data does. Bike lanes and tram rails in the pavement are the follow-up #2378.

## Junctions and traffic lights (#1578)

Stages 1 and 2 of #1578: the signals stand and switch. **Stage 3 (red-light detection, the player running a red) is not built.**
Trams run on their timetable and **ignore the signals for now** (#2685, #1585).

**Data.** `data/traffic.json` (format `TRF1`, written by `pipeline/traffic_osm.py`, tests in `pipeline/tests/test_traffic_osm.py`) comes
from the same cut as the tiles and the zebras: `python pipeline/traffic_osm.py --pbf build/cut.osm.pbf --meta build/meta.json --out
poc/webgpu-zuerich/data/traffic.json --tiles poc/webgpu-zuerich/data --crossings poc/webgpu-zuerich/data/crossings.json --no-discs` (about
80 s, under a 2 GB cap). **The next full data rebuild must run it too**, after `crossings_osm.py`: it reads the tiles (carriageways,
tram corridors, buildings, water, sidewalks, bridge decks) to place masts and the zebras to keep stop lines off them. The file is compact
arrays, not the spec's objects: `sets` `[id, x, z, kind, group]` (0 junction, 1 crossing; `group` the lowest set id of the junction area the set belongs to), `heads` `[set, x, z, th, axis, ped, deck]`
(`th` = the way the head faces, towards the oncoming traffic), `stopLines` `[x, z, th, w]` (`th` = travel direction, `w` the width),
`junctions` `[x, z, r]` (empty, see below). **Without it the page loads and draws no signals** (a `console.warn`).
Counts in the frame: **704 sets (240 junction, 464 crossing), 1120 car heads, 1968 pedestrian heads, 1120 stop lines, 0 discs.**

**Rules.**
- A junction is an OSM node with at least 3 drivable arms (bridges count, tunnels do not). OSM `highway=traffic_signals` nodes within 30 m
  along the road belong to it only when the junction is clearly signalled (a signal on its node, or at least two signal nodes in reach);
  a lone signal beside a side street is its own **crossing set** with a head per direction.
- A signalled junction gets a head on **every inbound street arm** (main, unclassified, residential), also where OSM maps none: those are
  inferred, not mapped. Axis 0 is the widest arm (ties: lower way id) and the arms within 45° of it; the others are axis 1.
- A signalled pedestrian crossing (`crossing=traffic_signals`) gets two pedestrian heads (red/green) at the road edges; it joins the set
  within 40 m, else it becomes its own set **with** car heads.
- The mast stands 0.6 m right of the carriageway edge, and is searched outward (up to 4.5 m sideways and 4.5 m along) for a spot that is
  not in a carriageway, tram corridor, building or water; a sidewalk is preferred. On a bridge it stands 0.25 m inside the parapet. A head
  without a free spot is **dropped** (stats of the real run: 1232 masts moved, 184 dropped, 46 duplicate heads merged; "moved" counts any
  shift). Two heads facing the same way within 2.5 m are one (an OSM node per lane).
- A deck head (89 of them) stands on the deck surface. A bridge belongs to the tile its piece is cut into, so when that tile arrives
  after the tile holding the mast the deck is not known at build time: the head first stands on the ground and
  `seatDeckHeads` (every 0.25 s, from `signals.update()`) lifts its mast, housing and lamps onto the deck once it answers. Checked on the GPU
  browser for all 89: the foot of every mast lies within 0.09 m of `__poc.groundAt` (before the lift, 3 of 48 checkable ones stood
  on the ground under the bridge, 1.3 to 10.2 m too low).
- The stop line lies 1.5 m upstream of its head, across the inbound lanes only, at most 6.5 m long, hugging the right kerb, 0.35 m deep,
  and is shifted upstream until it is clear of a zebra. It is laid on the drawn road ribbon like the zebras (`signal-stoplines`, the lane
  marking material).

**Look.** Dark slim mast, black housing with three round lamps (red on top, amber, green) and a visor, a pedestrian head with red and green.
Four meshes per tile in the new `signals` stage after `markings` (`js/zuerich-signal-mesh.js`): `signal-masts`, `signal-housings`,
`signal-lamps` (one instance per lamp, unlit material, per-instance colour switched by the CPU), `signal-stoplines`. The lamps are
emissive, so they glow at night without a white blob; rain reflections come with the wet streets (not tuned here).

**Junction areas.** Sets within 40 m of each other, chained, form one group (the bounding box of a group never exceeds 150 m, so a whole
street does not become one); the group, not the set, picks the offset into the cycle, so neighbouring sets switch together. A car head's
axis is judged against its **group's** main road (the widest way among the group's heads, ties: the lower way id): 0 within 45 degrees
of it, else 1. Heads for one direction of one street therefore show one colour along the group, and a lone signal on a side street goes
with the cross axis. In the frame this makes 462 groups from 704 sets (largest 5). Pairs of car heads facing the same way within 40 m
along one street (78 of them): **77 disagreed at some time before, 3 do now**; the share of the cycle in which a pair disagrees went
from 53 % to 3 %. The 3 left lie across a group border or on two axes of one group.

**Phases are invented.** Stadt Zürich publishes no signal plans. `js/zuerich-signal-phase.js`: a 70 s cycle, the same for every set but
shifted by a per-set hash: axis 0 red+amber 1 s, green 26 s, amber 3 s, all red 2 s; axis 1 the same from 32 s (green 18 s); pedestrians
green 10 s (56-66 s), all red 4 s. The lamps are refreshed every 0.25 s and only where they changed. Build cost of the `signals` stage on the busiest tile (about 100 heads, 30 stop lines, node, fake three): about 2.5 ms in its longest step and 10 extra steps; `signalParts` runs in one go in about 0.2 ms (0.6 ms worst). The minimap and the big map (when the
shown span is 3 km or less) show a dot per head; the debug window names the nearest set and its phase.

**Hooks.** `__poc.signals`: `count()` (sets, heads, pedHeads, stopLines, discs of the loaded tiles), `phase(setId)`, `freeze(t | null)`
(pin the signal clock), `lampAt(index, tileId)` (the lit lamps of a head), `mastFoot(index, tileId)` (where its mast stands), `nearest(x, z, reach)`, `heads(tileId)`.

**Junction discs: not drawn.** The ground height at a junction comes from the road bed and lies under several layered surfaces (sidewalks,
squares, tram tracks, lane markings, zebras); a flat disc would have to dodge all of them or z-fight and make bumps. It was not built;
`traffic.json` therefore carries no `junctions` and the page reads them if a later rebuild adds them (`--no-discs` is the default
for the shipped file). No pictures: the decision rests on the layering, not on a trial.

**Zebras (#1902).** Signalled crossings without any `crossing:markings` tag were not drawn. Eleven of them were compared with SWISSIMAGE
(the aerial photo): **9 lie on or beside yellow stripes**, two show none. So `crossings_osm.py` now
treats `crossing=traffic_signals` without a markings tag as marked stripes (an explicit `crossing:markings=no` or `dots` still is not):
3233 -> 3295 crossings in `data/crossings.json`. No second zebra system, nothing about zebras in `traffic.json`.

## Motorway carriageways (#2808)

Every motorway is drawn where swissTLM3D has it and as wide as its lanes and shoulders. Before, each carriageway was 14 m wide around
its OSM line, so opposite ones overlapped by up to 8.7 m, and on 1.3 km of the A1H OSM itself has the
eastbound line on the westbound side of the median (the motorway is being rebuilt there: the 2022 image shows both carriageways, the
2026 one a building site).

**The measure:** swissTLM3D draws a motorway's axis along the **inner edge** of the carriageway, beside the median, in the direction of
travel: opposite axes lie 1.4 to 1.6 m apart where only a barrier stands between them. The middle of OSM's lanes lies 4.8, 5.6 and 7.4 m
to its right for 2, 3 and 4 lanes (medians over the frame), and the lanes need 3.75, 5.5 and 7.25 m. So OSM is right nearly everywhere and
the drawn width was the fault. Only the A1H between (-5202, -2989) and (-4059, -2416), 1.3 km, lies left of its own edge, by up to 5.8 m.
`pipeline/tlm_motorways_zuerich.json` holds the 192 edges.

**The rules** (`pipeline/carriageways.py`, tests in `pipeline/tests/test_carriageways.py`):

- Width: 0.25 m inner margin, `lanes` lanes of 3.5 m, 2.5 m hard shoulder: 6.25, 9.75, 13.25 and 16.75 m. The asphalt's middle lies
  1.125 m right of the lanes' middle. Ramps keep their 7 m.
- Place: a lane middle over 1 m too close to its inner edge moves right until the lanes fit. We moved lines instead of narrowing lanes because
  the survey shows room for the full lanes. The move fades out by 0.04 m per m along the motorway and by 0.12 m per m along the ramps and
  streets that hang on it, so shared nodes stay shared and decks still find their neighbour's end.
- Tunnel tubes (`Autobahn` in `data/tunnels.json`) lie half their width right of the axis (`tunnels_tlm.py`, `beside_the_edge`). Around it,
  the two Schöneich tubes lay 9 m deep in each other and the right lane ran through the wall. The Milchbucktunnel (`Autostrasse`) is one
  bore for both directions and keeps its axis.

**Reading edges and lanes:** a motorway in the tiles has `w`, `lanes` and `cw: [inner margin, lane, hard shoulder]`, and `pts` is the
middle of its asphalt in the direction of travel. `carriagewayOf(road)` (`js/zuerich-carriageways.js`) gives the polylines `left` (the
median side) and `right` of the asphalt, `leftLine` and `rightLine` (the solid edge lines), `dividers` (between lanes) and `lanes` (their
middles). On a bridge take the deck piece's `pts` instead of the road's. `lanes.json` holds the same lanes for the cars; its edges' `w` is
the lanes alone. `data/carriageways.json` (CWY1) is the source of both and is not loaded by the page.

**Bake:** after `osm.py world` run `carriageways.py build` and `carriageways.py apply`, tile the result, and give the same file to
`lanes_osm.py --carriageways`. `tools/reroad-tiles.mjs --data DATA --before build/world.json --after build/world-cw.json` patches the committed
tiles instead of re-tiling them: roads, paving, bridge decks, `map.json` and `index.json`. It stops when the tiles do not hold the world
before. Then run `street-lamps.mjs apply`, `traffic_osm.py` (it keeps signal masts off the carriageways: one moved by 2 m here), the
portals, the cuttings, the underpasses, the rail bed (unchanged here) and the road bed. The crossings and surfaces do not read what changed.

**The ground under them:** the 14 m strips had covered the ground of neighbouring ramps, so the narrower motorway needed its own rule in the
road bed (`liftedRoads`, `levelShare`): it keeps its own level against every ramp, twin and cutting floor beside it, over a hump under a
bridge as well. Without it the Irchel carriageways got a bump of 2.7 m. Leaving motorways out of the bed altogether was tried and dropped: the
shoulder then slumps into the trench of a street that passes under (A1H, 2.8 m). Motorway places with a bump over 0.8 m went from 12 to 10,
samples that bank over 0.1 per m from 37 to 43. A tunnel end counts as a join only when the other tube's floor lies within 1.5 m (`JOIN_LEVEL`).

**The check:** `node poc/webgpu-zuerich/tools/carriageway-audit.mjs [data] [--list]` counts, every 5 m along each side, where opposite carriageways
overlap within 3 m of height. Both sides count, so 100 m of road give up to 200 m.
`tests/poc-zuerich-carriageways.test.mjs` keeps all three at 0.

| | before | after |
|---|---|---|
| drawn roads | 8530 m, 8.7 m deep | 0 |
| lanes | 1135 m, 3.7 m deep | 0 |
| motorway tunnel tubes | 1225 m, 9.1 m deep | 0 |

## Lane network (#2783)

A directed lane network for car traffic, baked from OpenStreetMap into `data/lanes.json` (format `LAN1`, about 865 KB, 12k lanes).
It is loaded only with `?lanes=1` (the debug view below); no other page code reads it yet. Stage 1b of epic #2782 will drive
and draw cars on it.

**Lane width:** the bake's default edge width is the width the page draws for the road class (`DRAWN_WIDTH` in
`pipeline/lanes_net.py`, a test compares it with `world_roads.WIDTH`: trunk and primary 9 m, secondary 8, tertiary 7,
residential 5.5), not a class table of its own (which made the motorway 7.5 m wide, 2.2 m lanes). A lane is `span / n` wide, clamped
to 2.2 to 3.75 m (`LANE_MIN`, `LANE_MAX`, the same in `lanes_geom.py` and `zuerich-lane-geom.js`, golden vectors in step); `fit_lanes`
adds a lane only while each stays at least `LANE_COMFORT` 3.0 m wide. Lane spacing of neighbours (motorway and trunk): median 2.50 m
before, 3.75 m after, minimum 2.50 to 3.00 m.

**Bake:** `pipeline/lanes_osm.py --pbf <cut.osm.pbf> --meta meta.json --data data --world world-cw.json --carriageways data/carriageways.json --out data/lanes.json --report data/lanes-report.json`
(`pipeline/lanes_net.py` builds, `lanes_geom.py` holds the pure geometry). OSM is read directly; `world.json` only checks
the lanes against the drawn roads and houses. The report (`lanes-report.json`) lists every restriction with its status and
reason, and every violation with its place.

**Rules:**

- Right-hand traffic. Index 0 is the leftmost lane in the direction of travel. Ways are clipped 4 m inside the frame; a cut
  end becomes an exit or an entry.
- One-way (`oneway`, motorways, roundabouts); `oneway=reversible` counts as two-way.
- Lane counts: `lanes:forward/backward`, else `lanes` (odd: the smaller half each way), else 1 per direction (2 on motorway
  and trunk). Lanes closed to cars (bus, psv, access) are dropped. The count is capped to what fits in the drawn road width
  (the drawn width ignores `lanes`; see the patrol proposal below).
- `turn:lanes` is read when its token count equals the lane count. Without it the leftmost lane takes left turns, the
  rightmost right turns, all take straight; a lane with no movement borrows its neighbour's.
- Turn restrictions (`no_*`, `only_*`, `no_u_turn`) are matched over the approach edge and the internal links of the junction;
  ones with `except=motorcar` or on a way closed to cars do not apply. Unmatched ones stay in the report with the reason.
- U-turns are not generated (also not onto a parallel carriageway back to the junction a car came from).
- Junctions: dual carriageways and tram medians within 25 m (diameter 45 m) and signal groups of `traffic.json` (diameter 90 m)
  form one cluster, one conflict area. Movements run from the approach lane end to the exit lane start as a Bezier (handle
  0.38 of the chord) and are dropped past a 40 m chord. Each movement lists its crossing and merging conflicts.
- Controls per approach: signal (group and axis of #1578), stop, give way, priority to the right, roundabout entry (give
  way), minor road (implicit give way), free.
- No dead ends: the network is cut down to its largest strongly connected part, with exits feeding back through entries.
  Cul-de-sacs and dead ends are pruned, so cars stay out of them.
- Levels: ground, bridge, tunnel, underpass (tunnels at the street underpasses of #2773).
- Skipped: pedestrian streets, building passages, driveways and parking aisles, service roads mostly inside houses.

**File:** `edges` rows `[points, attr, width, trimStart, trimEnd, controlStart, controlEnd]`, `pts` as decimetre deltas, `moves`,
`conflicts` and `junctions` flat arrays. Lane ids run edge by edge, forward lanes first. Rails and curves are built lazily
in `js/zuerich-lanes.js`, whose geometry (`js/zuerich-lane-geom.js`) is tested against golden vectors from the Python bake.

**API** (`js/zuerich-lanes.js`): `parseLanes(doc)` returns a network with `lane(id)`, `rail(id)`, `posAt(id, s)` (`{x, z, th}`),
`nextMovements(id)`, `movement(id)`, `curve(id)`, `movementPosAt(id, s)`, `conflictsOf(id)`, `controlOf(id)`, `junction(i)`,
`lanesNear(x, z, r, level?)` (`[{lane, d, s}]`), `exits()`, `entries()`, `edge(id)`, `edgesNear`, `lanesOfEdge`, and
`laneCount`, `movementCount`, `parseMs`. Exports `LEVEL`, `KIND`, `CONTROL`, `CONFLICT`, `CLASS`.

**Simulation:** `node tools/lane-sim.mjs data/lanes.json --cars 200 --minutes 10 --seed 1 [--around x,z,r]` drives cars with
the demo's follow model (IDM: a 2.0, b 3.0, T 1.2, s0 2.0), claims conflicting movements first come first served, honours
signals through `phaseAt`, and reports stuck cars (still for over 150 s) with place and cause, the deviation from the rail
and the cost per step.

**Debug view:** `?lanes=1` draws the lanes around the car (white, by level), the movements (red left, green straight, blue
right) and a ring at each approach control. `__poc.lanes.stats()` and `__poc.lanes.net()` are the test hooks.

**Violations** are counted and listed in the report, not hidden: lanes in a house, movements off road and junction surface,
movements in a house. They come from OSM geometry the drawn road does not follow (wide junction mouths, slip roads).

Credits: OpenStreetMap contributors (ODbL). The curve helper and the follow model are adapted from the demo
(`poc/webgpu/js/road-network.js`, `traffic.js`, MIT, Mr.doob); the demo files are unchanged.

## Car traffic (#2787)

Cars drive through the city on the lane network of #2783: they keep to their lane, keep their distance, turn at junctions and
stop at red lamps, stop signs and give-way lines as the headless simulation does. The player's car is a solid obstacle for them
and they for it.

**Switch:** the key `O` (hint under the keys), remembered in `localStorage` (`zh-traffic`, written only when it is toggled).
`?traffic=0|1` wins over the stored choice. With traffic off nothing is loaded (not `data/lanes.json`, not the drawing module)
and nothing is computed -- except that the lane network is fetched once a tile with a motorway is shown, for its lines and
rails (#2809). The page tests, the patrol and the `__poc` scripted drives run without traffic (a scripted browser,
`navigator.webdriver`, starts with it off; the tests add `traffic=0` because a GPU browser is not one). `?cars=N` sets the count
(up to 200), `?light=1` the light profile (also on touch devices and on machines with four cores or less or 4 GB or less).

**Files:**

- `js/zuerich-traffic-sim.js`: the pure simulation (no three.js), shared with `tools/lane-sim.mjs`. A fixed step of 0.1 s, seeded,
  pooled (no allocation per step), the demo's IDM follow model (a 2.0, b 3.0, T 1.2, s0 2.0). Junction rules: one conflicting movement
  at a time (first come, first served by waiting time), red and amber lamps on the lamps' own clock (so `__poc.signals.freeze` stops
  the cars' lamps too), stop (full stop, then yield), give way, minor road and priority to the right, a left turn yields to oncoming
  traffic, a deadlock breaker after 6 s. Cars look for a leader on their lane, on the movement they are on, on the lane after it
  (through short lanes and links up to 160 m) and on the other movements out of the same lane. The player's car and the tram modules
  are boxes along the car's own path (probed every 1.5 m up to 42 m, same level only): the car brakes in front of them and drives
  on when they are gone. A last safety net (`carsOnPath`) makes a car wait for any car of another lane whose box lies on its path
  (lanes of dual carriageways that cross in junction clusters); after 5 s the car with the higher id goes on, after 15 s any car.
- `js/zuerich-car-kinds.js`: six European kinds (city car, hatchback, saloon, estate, SUV, van; 3.7 to 5.3 m, the player's
  car is 5.05 m) with the sizes the simulation uses (`len`, `wid`, `wheelBase`), and twelve muted body colours. No US taxis, no
  police cars, no brand marks.
- `js/zuerich-car-shape.js`, `zuerich-car-loft.js`, `zuerich-car-paint.js`, `zuerich-car-mesh.js`: the models and their
  drawing, see **Car models** below. Poses are interpolated between steps; the pitch comes from the ground under both axles.
- `js/zuerich-car-traffic.js`: the manager. Cars are put on lanes 45 to 280 m from the player, never in view within 120 m
  (`visible` is the camera frustum), never within 30 m. They are removed beyond 330 m (beyond 530 m even when seen), a car
  that stood for 150 s out of sight is removed, one in sight never vanishes. A beam or a flight over 150 m clears the cars, the next
  rounds put new ones around the new place. The heights come from the drawn ground (`bridges.groundAt` on the car's own level:
  a car under a deck stays under it, on a deck stays on it); a step moves a car at most 0.5 m up or down.
- `js/zuerich-car-traffic-settings.js`: key, storage key, link parameters, profile and counts, the German and English strings.
- `js/zuerich-carsim.js`: the player is pushed out of a car's box like out of a wall (`view.carRingsNear`), but only when the player
  moves (above 0.3 m/s): the pushing force never acts on a standing player, the car brakes for it and the contact ends by itself.

- `js/zuerich-stop-points.js` (#2791): `stopHolds(net, stopLines, crossings)` gives every lane the distance before its end at which
  the virtual obstacle for a red lamp, stop sign or give-way stands. The lanes end in the middle of the junction, the drawn stop line
  is typically 8 to 11 m before that, so the old 3 m stand point lay beyond the line, on the zebra. A hold puts the front bumper
  at least 1.8 m before the furthest stop line and zebra of the lane (capped so that short lanes stand as far back as they fit); a
  car already beyond the point is committed and drives on. `tools/stop-audit.mjs` drives one car up to a frozen red lamp on every
  signal lane with a drawn line (`--before` = the old 3 m point) and counts bumpers beyond the line and on a zebra.
- `js/zuerich-lane-change.js` (#2791): lane changes in the style of the demo's MOBIL (`poc/webgpu/js/traffic.js`, MIT): to the lane
  of the planned turn and to pass a slower car, with an indicator for one second first, only into a gap that needs no hard braking
  from either car, never within a junction. On motorway lanes (#2793) a car keeps right (it moves into the right lane when nothing slower
  holds it up there or in its own lane) and passes on the left; it passes on the right only in a slow queue (both cars under 5 m/s).
  A car held up by the player's standing car passes it through a
  free neighbour lane or on the oncoming side (the oncoming side only when no car comes within 9 s). `sim.laneChanges` counts them.
- `js/zuerich-car-horn.js` (#2791): a car that the player has held up for 5 s hoots (twice at most every 12 s, one horn at a time
  within 3.5 s, within 70 m), positioned in space with a `PannerNode`; `zuerich-sound.js` keeps it silent while the game sound is off.
  The headlight cone at night is an instanced additive mesh in `zuerich-car-mesh.js` (cars within 70 m, no light per car).
- Cross-junction conflicts (#2791): `zuerich-lanes.js` adds MERGE conflicts for movements of neighbouring junctions whose curves
  end within 2 m of each other. Two cars arriving together at crossing movements are ordered by the arrival rule (0.3 s tie).
  Across the junction boundary (#2793) only a car that is *in* the other movement blocks (`conflicts[].neighbour`); the
  first-come-first-served wait of the in-junction conflicts does not apply. With it, a car that waited on a movement blocked by a
  third one held back every free car of the neighbouring junction until it left: on the A1H test area two queues, one per junction,
  stood behind each other for minutes and the cars of the two overlapping carriageways stood side by side (overlap steps 30 to
  243). Found by switching the stop points, the arrival rule and the neighbour merges off one at a time (sums over seeds 1 to 6,
  60 cars, 5 min, around (-5101, -2906, 250): the old route choice with only that rule: 158 overlap steps in data-fault areas,
  with only the neighbour merges 316; the stop points alone 143, the arrival rule alone 155).
- Zip merge (#2793): two MERGE movements of one junction (a slip road into a carriageway) are not exclusive any more. The car that
  comes second enters while the other is still in its movement when the gap between them at the common end is at least 1.5 m and the
  follower brakes no harder than 3 m/s2; each is a leader for the one behind it (`mergeLeaders`). Crossings stay exclusive.
- Merge zones (#2822): where a slip road joins a carriageway the lanes run into each other over their last 15 m (their ends lie 0.4 m
  apart since #2808), so cars on them laid their boxes over each other long before the movements of the junction knew of one another.
  `js/zuerich-merge-zones.js` finds, per lane, the lanes of the same way that end (or start) within 6 m of it and lie closer than
  2.4 m over the last (first) metres: the zone, 16 and 17 m at the two A1H merges (115 lanes in the frame). The sim does two things with
  it. Cars of the two lanes are leaders for each other by their distance to the lane's end (`zoneLeaders`, from 25 m before the zone,
  also cars already in a movement out of the other lane): the one nearer the end leads, beside each other (less than 1.5 m apart) the
  one with the right of way (the faster road, then the one with more lanes) goes first, and a car too slow to make way (under 1.5 m/s)
  is followed by the other whatever the rule says. Of two cars exactly one follows the other, never both. Until the boxes can touch
  (lanes closer than 1.9 m) they may lie beside each other, so the follower brakes early and softly instead of dead. A car that has to
  wait (a conflict, a full exit) stands before the zone, not in it (`earlier`). Lanes that start beside each other (a slip road
  leaving) order their cars by distance from the start (`branchLeaders`). Motorway, 60 cars, 5 min, seeds 1 to 6: overlap steps over
  20 cm in data-fault areas 264 before, 0 after; oncoming 0, stop audit 0 / 0.
- Closed lanes (#2793): `data/lane-closures.json` closes lanes by place (`{ x, z, r, level, reason }`, `parseLanes(doc, closures)`):
  the lane gets `closed`, its movements are removed and a lane left without a way on becomes an exit. The A1H flyover slip road at
  (-5116, -2911) is closed: its two level 2 lanes (10422 and 10423 in the bake of 2026-12-23) run into ground lanes 5 m lower with no
  ramp (the ground under them drops 8.1 to 2.7 m within 3 m), so a car there would jump. `lane-sim --no-closures` shows the old net.

**Debug hooks:** `__poc.traffic.set(on)`, `.on`, `.stats()` (cars, drawn, simMs, renderMs, ...), `.snapshot()` (position, heading, size,
level, lane, speed per car), `.sim()`, `.net()`.

**Cost** (GPU browser, WebGPU, 1280 x 720, 60 cars, near model within 47 m; vsync cannot hide it: `__poc.traffic.renderBench(n)` renders one
frozen frame `n` times and waits for the queue, traffic on against off, five alternating rounds of 3 x 40 renders, median (min to max)
ms per render; the CPU column is the median of simMs + renderMs + manageMs of 40 samples): Bellevue on 3.3 (2.1 to 5.1) against off 3.1
(1.6 to 4.0), CPU 0.8 ms; with the near model within 57 m it was 6.2 against 4.2 (+2.0 ms, too much, hence 47 m; at 37 m: 3.6 against 3.7).
Bahnhofquai (57 m) 4.5 against 3.8, CPU 1.6 ms; motorway 2.1 against 2.3, CPU 0.3 ms. The shared GPU browser makes single rounds noisy by
a millisecond or two; the cost is about 1 ms of a 16.7 ms frame (6 %).

**After #2793** (same method, 24 cars, three alternating rounds, ms per render, GPU shared and noisy): Bellevue before on 6.5 / 8.0 / 7.9
against off 8.4 / 6.8 / 6.8, after on 6.3 / 8.8 / 6.1 against off 6.5 / 6.4 / 6.1; motorway before on 22.5 / 9.3 / 8.4 against off
8.3 / 11.3 / 9.1, after on 8.4 / 6.1 / 4.0 against off 8.6 / 5.7 / 6.3. No difference outside the noise (the first round of a page is
the slow one).

**Headless numbers** (`lane-sim`, 60 cars, 5 min; stuck cars / longest standstill in s / overlap steps over 20 cm in data-fault areas /
overlaps over 20 cm outside them; `old` = before #2791, `#2792` = main before #2793, `now` = this change). Motorway = around
(-5101, -2906, 250), Bellevue (164, 533, 400), Limmatquai (0, 0, 300):

| place, seed | old | #2792 | now |
|---|---|---|---|
| Motorway 1 | 0 / 52 / 7 / 0 | 0 / 52 / 123 / 0 | 0 / 52 / 28 / 0 |
| Motorway 2 | 0 / 75 / 17 / 1 | 0 / 92 / 38 / 0 | 0 / 48 / 61 / 1 |
| Motorway 3 | 0 / 51 / 23 / 1 | 0 / 53 / 42 / 2 | 0 / 45 / 56 / 0 |
| Bellevue 1 | 0 / 48 / 0 / 0 | 0 / 58 / 1 / 0 | 0 / 52 / 0 / 0 |
| Bellevue 2 | 0 / 55 / 0 / 0 | 0 / 63 / 2 / 0 | 0 / 53 / 0 / 0 |
| Bellevue 3 | 0 / 46 / 0 / 0 | 0 / 56 / 0 / 0 | 0 / 53 / 0 / 0 |
| Limmatquai 1 | 0 / 114 / 0 / 2 | 0 / 78 / 0 / 1 | 0 / 66 / 0 / 5 |
| Limmatquai 2 | 0 / 66 / 0 / 2 | 0 / 63 / 0 / 1 | 0 / 71 / 0 / 1 |
| Limmatquai 3 | 0 / 117 / 0 / 4 | 0 / 89 / 4 / 5 | 0 / 55 / 0 / 2 |

**After #2808** (motorway carriageways apart, same method): motorway seeds 1 / 2 / 3 `0 / 52 / 11 / 0`, `0 / 47 / 72 / 0`, `0 / 45 / 36 / 0`;
Bellevue and Limmatquai unchanged. Split by direction over seeds 1 to 6, the overlap steps between **oncoming** cars went from 198 to 0. Those
between cars going the same way went from 110 to 264: they stand at two ramp ends, where the ramp's lane runs into the right lane over its
last 15 m, at (-5083, -2900) and (-4310, -2492).

On the motorway the sum over seeds 1 to 6 is 176 (old), 409 (#2792) and 314 (now) overlap steps in data-fault areas: the rise is
mostly gone, but not at the level before #2792 for every seed. The rest is traffic that goes another way since #2791 (a car picks a
goal among all lanes of its road and changes lane for it, now on the motorway too), over lanes that the data lays on top of each
other (2299 against 7545: the two carriageways of one road on one line). The longest standstill at Limmatquai seed 3 (89 s before this change, 55 s now; 44 s with 15 cars)
is a queue that backs up through a chain of 10 to 25 m lanes behind two signal cycles, not a rule error: it grows with the density
of the 300 m test circle (15 cars 44 s, 30 cars 49 s, 45 cars 68 s, 60 cars 89 s).

### Car models

The cars are lofted bodies, not boxes: rounded in plan and in section, with wheel arches and visible wheels, a glasshouse with
pillars, lamps front and rear, a grille, body-coloured bumpers, door seams, handles, mirrors and a plate without anything to read.
They are the New York demo's cars (`poc/webgpu/js/cars.js`, MIT, Mr.doob), copied and adapted; the demo's files are unchanged.

| File | What it holds |
|---|---|
| `js/zuerich-car-shape.js` | Pure numbers (node-tested): the demo's design tables for a saloon, an SUV and a van, refitted to the six kinds. `SPECS[id]`, `extents(spec)`, `wheelCentres(spec)`, `glassOutlines(spec)`, the loft's sections. |
| `js/zuerich-car-loft.js` | The meshes: `buildCarGeometry` (near), `buildCarProxyGeometry` (far), `buildWheelGeometry`. Every piece carries a `partId`. |
| `js/zuerich-car-paint.js` | One TSL material per kind paints glass, seals, pillars, lamps, grille, seams and the plate from the object-space position, and lights the brake lights, the indicators and, at night, the headlamps and tail lamps (emissive only, no light sources). A second material draws the wheels. |
| `js/zuerich-car-mesh.js` | The instancing behind `createCarMesh({ scene, capacity })`: `begin`, `draw`, `end`, `stats`, `dispose`. |

**Kinds.** The hatchback, the city car, the estate and the SUV are the demo's SUV (a two-box body with a hatch), lowered, each
with its own glasshouse, lamps and doors; the saloon is the demo's saloon; the delivery van is the demo's high-roof van with a
2 m roof and a window in each rear door. A kind's length, width, axle distance and wheel radius are taken from
`zuerich-car-kinds.js`, so the drawn body fills the box the simulation steers (the tests check it); the mirrors stand out of
the box as on a real car. A shape's own origin is the middle between the axles, `spec.centre` is the middle of the length.

**Frame.** The shape, loft and paint modules keep the demo's frame (+z forward, +x the left-hand side); `zuerich-car-mesh.js`
turns it into the page's (a car heading `th` drives along `(cos th, sin th)`).

**Levels of detail and draw calls.** Within 57 m (out again at 63 m: `NEAR_IN`, `NEAR_OUT`, `isNear` in `zuerich-car-kinds.js`, per car so none flickers at the border) a car is the near model (2,160 to 2,370 triangles) and four
wheels that turn (279 triangles each); up to 320 m (`DRAW_METRES`) a proxy of 450 to 490 triangles with the same painted windows
and lamps; beyond that nothing. A soft contact shadow lies under every car up to 160 m; the near models also cast and take the
sun's shadow. The draw calls are fixed: one near mesh and one proxy per kind, one mesh for all wheels, one for all contact
shadows, 14 at most, and a mesh without a car this frame is skipped. Nothing is allocated per frame.

**Colours and trim.** `PALETTE` gives each colour its weight, whether the paint is metallic and its trim (chrome or black window
surrounds, a black roof); the rim pattern (four of them) follows the car's id, so a car keeps its look while it lives.

**Cost of the models** (GPU browser, WebGPU, 1280 x 720, Bellevue, 60 cars, 7 to 11 of them near): 49,000 to 61,000
triangles in 10 to 14 draw calls (the extruded outlines before were about 150 triangles a car in up to 14 calls).
The frame time could not be told apart from the old models': the shared GPU browser draws this page at about 20 frames a second
and in steps of a display frame (16.7 ms), so three rounds of 300 frames each gave a median of +16.7, 0 and 0 ms over
traffic off for the old and for the new models alike. A difference of 1.5 ms needs a faster machine to be seen.

**Measuring.** `carMeshStats()` (exported by `zuerich-car-mesh.js`) returns what the last frame drew: cars, near models, draw
calls, triangles and the count per mesh.

**Known limits:** `lane-sim` names the places where the data itself puts two lanes of different ways closer than a car is wide
(`dataFaultPairs`: carriageways OSM maps on top of each other, e.g. the A1H crossings at (-5217,-3007), (-4954,-2794), (-5010,-2833),
(-5071,-2881), (-5081,-2889), Bellerivestrasse next to Bellevue at (1336,2302), (1361,2340), (-1144,-2694), (-1650,3175),
(-268,-284)): cars there pass through each other, are counted as `overlapsOnDataFaults` and not as `overlapsOver20cm`.
Cars cross the tram tracks on plazas where the lane data runs there. A car's height follows the drawn ground exactly; where the
terrain data has a cliff under a lane (A1H, lane 941: 6.5 m to 2.9 m within 4 m at (-5131,-2899)) the car follows the cliff and tilts
at most 0.35 rad. Cars wait without end behind a standing player car or tram; those are not counted as stuck.
The lamp on the lamps' clock follows the lamp set a lane's `group` names; a group without a drawn lamp stays red or free by data.

## The ground up close (#2446)

Road, sett, paving, gravel, grass and soil are told apart from the driver's seat. Two things make the look, both in the
fragment shader (`js/zuerich-ground-look.js`, `groundLook`), no new mesh:

- **Grain from six greyscale layers** (`assets/ground/*.webp`, one array texture): asphalt, granite, concrete, gravel,
  grass, soil. A layer holds only a surface's brightness over its own mean, baked from CC0 sets of ambientCG by
  `tools/ground_detail_textures.py` (see `assets/ground/LICENSE.md`); the colour stays the ground's own. The same value
  is the height of the relief for the bump. Two samples at two scales and angles are mixed by slow noise, so no repeat
  shows; mipmaps and a fade by pixel footprint settle it in the distance.
- **Everything with a shape is painted from coordinates**, box-filtered over the pixel's footprint: on asphalt darker
  **wheel tracks**, **sealed cracks** (one wandering along the middle over some stretches, now and then one across),
  rectangular **repair patches** of another age with a sealed edge, **manhole covers** in a lane's middle and **drain
  grates** at the edge; **setts** in rows across the street, each stone its own grey, a few dark ones; **paving blocks**
  in a half bond; **slabs** in rows on sidewalks and squares; metre-long **kerb stones** on a sidewalk's upright faces;
  clumps and yellower patches in **grass**, slow light and dark stretches in **gravel** and **soil**.

**Which surface.** A road ribbon reads its road's `sf` (0 asphalt, 1 sett, 2 paving, 3 gravel, 4 grass, 5 soil; absent =
asphalt) from a per-vertex row `surf` = [surface, ribbon width, seed] (`roadSurfaceRow`): one more vertex buffer on the
`roads` mesh (position, uv, surf, normal, tileCell = 5 of WebGPU's 8). The pattern lies in **ribbon coordinates** (metres
across from the middle, metres along), so setts, tracks, cracks and patches follow the street; a paved area (width 0) is
painted in world coordinates. The terrain reads the tile's **material map** (`data/tiles/<id>.gm.png`, a byte a metre,
loaded with the tile and held as a 512 x 512 one-byte texture, nearest, looked up 1.3 m off by noise so texels do not
show; 255 = building or water = no detail). Sidewalks are slabs, their upright faces kerb stones; a square's surface is
read from its flat vertex colour (slabs, sett, asphalt, kerb band). Tunnel floors, portal aprons, cutting floors and
the motorway's carriageway are even asphalt: grain only, no tracks, cracks, patches or covers.

**Colour.** Asphalt is a near-neutral grey that takes the aerial photo's light and dark stretches at half their contrast
around a fixed level (`ASPHALT_LEVEL`): the photo shows sunlit asphalt nearly as pale as paving. It still leans a touch
warm, because the sky fill of a canyon's shade turns a truly neutral road blue (#1577). Sett and paving keep 40 % of the
photo's own colour; gravel, grass and soil keep all of it.

**Budgets.** The set is 6 x 1024 x 1024 x 1 byte with mipmaps = **8.4 MB** of GPU memory and **2.2 MB** of download,
fetched beside everything else and put in when all six are decoded (`__poc.groundDetail()`); the **light profile reads
it at 512 px (2.1 MB)**. Until it is in, and for good if a file fails (one warning), the road keeps the old noise grit
and everything painted is there already. The material maps add 0.26 MB of GPU memory per loaded tile and about 25 kB of download per tile fetched (they were baked by #2445 and not read before). Rebuild the layers with
`python poc/webgpu-zuerich/tools/ground_detail_textures.py <folder with the unpacked 1K-JPG sets>`.

**Not done.** No painted 30 (#2850). Stones on squares, terrain and sidewalks lie on the world's north-south grid: their
meshes carry no street direction. Covers and drains are placed by a hash along the ribbon, not where they really are.

## Motorway look (#2809)

A motorway and its ramps are drawn as a motorway: dark asphalt, white lines, guard rails. Everything is derived at run time
from the lane network (`data/lanes.json`, class 0: motorway, trunk and their links) and the tiles' roads, nothing is baked and
no place is written down, so the look follows the data when the carriageways move (#2808).

**The plan** (`js/zuerich-motorway.js`, pure, no three.js). One *carriageway* is one direction of a class-0 edge. Its lines run
along the lanes' edges (the lane rails ± half a lane):

| Line | Where | Width | Pattern |
|---|---|---|---|
| Edge line (Randlinie) | the outer edge of the outermost lanes | 0.20 m | solid |
| Lane line (Leitlinie) | between two lanes | 0.15 m | 6 m on, 12 m off |
| Ramp line | between the through lanes and an entry or exit lane (the first or last 300 m of a lane that begins or ends at a ramp), and across the mouth of a ramp | 0.30 m | 3 m on, 3 m off |
| Gore | bars from the carriageway's edge line to the ramp's, where the two are 1 to 9 m apart | 0.50 m | every 3 m |

Lines continue through tunnels and over bridges and across the nodes of the network. An edge line is cut where it would lie in
a lane of another edge (overlapping carriageways).

**No kinks** (`js/zuerich-smooth-line.js`). The lane network is a chain of straight pieces, and a line drawn along it bent
sharply at every point: 1815 line vertices in the frame turned more than 2°, 343 more than 5°. Now

- every corner of a line is an arc: it leaves the lane's edge up to 10 m before the corner and meets it again as far behind
  it, never further from the corner than the carriageway's narrower margin less 0.1 m (0.15 m on a motorway, at most 0.4 m on a
  ramp), so a rounded edge line stays on the asphalt and in step with the lanes the cars drive;
- across a node a line runs into the next carriageway's through a curve that leaves and arrives in the two lines' own directions
  (a cubic Bezier, the lane movements' own shape); a rail that swings out along a ramp, and a ramp's outer edge line running into
  the carriageway's, are joined the same way;
- where the lane count changes the lines step aside in a long **S**: 30 times the step, at most 80 m (52 m for the usual
  1.75 m, `MARKING.taper`, `taperMax`). An edge line, the rail and the asphalt's edge take the whole taper on the narrower side
  of the node, so none of them ever stands inside a lane; a line between two lanes takes half before and half after the node.
  The taper runs on through short carriageways (the A1H has one of 8 m before its lane drop at (-5107, -2896)). On the side
  where a ramp leaves or joins there is none: the lane more or less is the ramp's, and the wide dashed line crosses its mouth.

No vertex of a line turns more than 2.15° now, except 10 at the frame's west end where two edges' lanes fold over themselves
in the data. The traffic's lanes are not changed: at a lane drop a car still moves 1.75 m aside within its junction movement
while the lines take 52 m, so near such a node a car is up to 0.9 m off the middle of its drawn lane.

**The asphalt under a taper and at a joint.** The tiles' roads are each as wide as their own lanes ask and meet at their shared
point, so the asphalt's edge jumped 1.75 m on either side where the lane count changes, leaving a grey notch in the median. The
plan lays a strip of asphalt under every taper (`motorway.tapers(box)`, `taperSurface`): from 0.6 m under the drawn road out to
the tapering edge, 0.25 m beyond the edge line at the median and 2.5 m beyond it on the right, in the same mesh as the rest of
the asphalt. Only on the ground: a bridge deck and a tunnel keep their own width, and their lines do not taper outwards.
The roads themselves are not changed, so the ground under a strip is the baked road bed's edge, not levelled for it.

The thin seams across the carriageway were wedges of ground between two road ribbons: every road was cut square to its own last
piece, so two roads meeting at 2° opened 0.2 to 0.5 m at the outer edge of the joint (106 joints of the frame's motorways opened
over 0.1 m). `ribbonJoins` (`js/zuerich-carriageways.js`) finds the road that continues each motorway road and `roadRibbon` cuts
both across their shared direction. Bridges keep their own ends.

*Sources of the dimensions.* That the edge line is solid and the lane line broken, both white, is the SSV's (Signalisations-
verordnung, Art. 73 ff.). The hard shoulder separated by a solid edge line, lanes of at least 3.50 m and marked gores at
junctions are in ASTRA guideline 15002 (2019, ch. 6.2), which refers to SN 640 854a for the details. **SN 640 854a itself is
behind the VSS paywall and was not read**: the 6 m / 12 m rhythm and 0.15 m width of the lane line, the 0.20 m of the edge line,
the 0.30 m and 3 m / 3 m of the ramp line and the gore's bars are the values commonly quoted for Swiss and Austrian motorways
(Austria's Bodenmarkierungsverordnung names 6 m / 12 m / 0.15 m) and stand in one table, `MARKING`, to be corrected from the norm.
A Swiss gore is hatched with slanted bars or chevrons; the bars here run straight across.

**Guard rails** stand on ground-level carriageways only (a bridge has its parapet, a tunnel its wall): a W beam with its top
edge 0.75 m over the road on posts every 4 m (0.75 m and post spacings of 1.33, 2 and 4 m are quoted from the Thurgau cantonal
standard sheets 281.211 / 281.221 after ASTRA guideline 11005; the sheets themselves could not be opened), 0.3 m inside the paved edge and never nearer than 0.6 m to a lane. It is rounded and tapered like the edge line beside it. The paved edge is what the carriageway's width in
the lane network holds beyond its lanes; where that width is the lanes' alone (#2808) the standard margin applies, 0.25 m at the
median and a hard shoulder of 2.5 m on the right (`RAIL.inner`, `RAIL.shoulder`, the numbers of `pipeline/carriageways.py`).
A rail is sampled every 2 m (after rounding and tapering, so the rule holds for the line that is drawn and collided with) and dropped wherever it would stand

- on a lane or a junction movement (0.3 m clearance),
- on the asphalt of another motorway carriageway, or
- in the wedge between two carriageways that run the same way (the mouth of a ramp stays open). The rail on the
  outside of an exit is not in that wedge: it runs on along the ramp, past the start of the carriageway it has left.

Runs shorter than 8 m are dropped. So the median has one rail per carriageway where the two lie apart and none where they
overlap. A concrete barrier is not drawn.

**Drawing** (`js/zuerich-motorway-mesh.js`, `-materials.js`, `-layer.js`). A tile with a motorway gets a group `motorway` of at
most three meshes, three draw calls:

- `motorway-asphalt`: the triangles the road ribbon has for its motorway roads, 1.5 cm over it, in the road material's procedural
  asphalt (grit, puddles, the wet film and its reflections) recoloured dark and without the aerial photo's colour, and the strips
  under the tapers (4 mm lower, rows of vertices every 2 m across so they follow the ground). A tunnel has its own floor.
- `motorway-lines`: all lines and gore bars as strips. The line material widens a strip in the vertex stage so that it never
  gets thinner than 1.4 px and fades it by the share that widening adds; the dashes are box-filtered over a pixel's footprint
  in the fragment stage. A far line turns into an even grey instead of shimmering. No texture.
- `motorway-rails`: beams and posts in one mesh, galvanised steel.

The meshes fade in with their tile like every detail mesh. The lane network is fetched when the first tile with a motorway is
shown (with traffic on it is the same fetch); tiles built before it arrived get their motorway afterwards, in the streamer's
step budget.

**Solid.** Every 2 m piece of a rail is a prop (`kind: 'guard-rail'`, a wall 0.6 m thick behind the rail's face, `onRoad:
false`), so the car's wall response stops it like at any solid prop (#2780). Traffic cars do not react to rails.

**Light profile.** No gore hatching, a flat beam instead of the W section, posts every 8 m: about a quarter fewer vertices.

**Debug.** `__poc.motorway.stats()` (tiles, metres of lines and rails, taper strips, vertices, draw calls), `.show(on)` hides or shows all of
it (the frame-time comparison), `.laneAt(x, z, level)`, `.heightsNear(x, z, r)`.

**Open.** With the data before #2808 the opposite carriageways overlap for long stretches: there the lines of both are drawn
on one strip and there is no median rail. At a few bridge joints the bridge's ribbon overlaps the ground road's by more than
1.2 m in height; lines may be hidden there for some metres. The lanes of a lane drop still squeeze from both sides round a
shared middle (the bake keeps shared nodes shared), so the lines taper on both sides; a real lane drop keeps the median edge
straight. That and a levelled bed under the taper strips need a rebake (`carriageways.py`, `lanes_osm.py`, the road bed).
A road piece cut by a tile's edge is rounded on its own in the plan, not in the tile's ribbon: the asphalt's edge still has
the network's corners, up to 0.15 m (ramps 0.4 m) from the rounded lines.

Tests: `tests/poc-zuerich-motorway.test.mjs` (the plan: patterns, edges, entry and exit, gaps at ramps, overlapping and separate
carriageways, and over the whole frame that no rail point stands on a lane and no edge line lies in a foreign lane),
`tests/poc-zuerich-motorway-mesh.test.mjs` (asphalt, heights, strips, rails, the car against a rail, the layer),
`tests/poc-zuerich-motorway-smooth.test.mjs` (arcs and connectors, the turn per vertex and per metre of lines and rails, the
taper's length and that it stays outside the lanes, the asphalt under it, the joint of two ribbons, the frame's gores).

## Street trees (#1900)

The city's real trees instead of scattered placeholders: the Stadt Zürich register — the **Bauminventar** (height for every
tree, city and private, 37.8k of them TLM3D-derived without a species), joined with the **Baumkataster** for the measured crown
width within 1 m; a kataster point with no inventory tree within 2 m is a newer planting and becomes a tree of its own. Conifers
are told by their genus (7% of them), the rest are broadleaf trees; all of them wear crowns of leaf cards (#2847, *Foliage*
below) on the park-tree trunk, with the soft ground blob instead of a real-time shadow. Trees on ground
road ribbons, within 1 m of a house and inside OSM forests are dropped at bake time. The rows come as **baked sidecars
`data/trees/<i>_<j>.json`** (format `TRE1`: `[[x, z, height, crown, kind], ...]`, x/z world metres at 0.1 m), one per tile (a tile without trees gets an empty one: a missing
file is a 404 console error, which the page tests fail on),
ordered surveyed-first in a fixed hash order — so **no re-tile is needed** and a tile draws at most `TILE_STREET_TREE_BUDGET`
(500) of them as a prefix of that order (`js/zuerich-street-trees.js`, `js/zuerich-trees.js`,
`pipeline/trees_zuerich.py`, `pipeline/tests/test_trees_zuerich.py`). OSM park trees give way where a drawn register tree
stands: mapped ones within 5 m, scattered ones within 12 m (`PARK_DUP_MAPPED`/`PARK_DUP_SCATTER`). **Without
`data/trees/` the page loads and draws only the park and forest trees as before**, so the code ships before the data does.

Bake (the fetch needs network and about 1 GB of memory — run it under a memory cap, like the tiler):

```bash
systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 \
    pipeline/.venv/bin/python pipeline/trees_zuerich.py --fetch --build build/trees --data poc/webgpu-zuerich/data
```

## Foliage (#2847)

The crowns of all three kinds of tree (register street trees, OSM park trees, the scattered forest) are **leaf cards**: flat
squares that show a cluster of leaves and are cut out along the leaves' outline. Before, a crown was a faceted solid of 20
to 80 flat triangles, and the trees were the coarsest thing in the picture.

- **Leaf pictures** (`leafAtlas` in `js/zuerich-foliage.js`): drawn in code, pixel by pixel, at the page's start (about
  0.2 s) — no image file, no third-party texture. An atlas of 2 × 2 cells, one leaf cluster each: round **broadleaf**
  leaves, **chestnut-like** hands of five leaflets, a conifer's **needle sprays**, **small light** leaves. 1024² px on the
  normal profile, 512² on the light one. Alpha is all or nothing; between the leaves the colour is the cell's mean leaf
  colour, so a filtered edge has no dark fringe, and a cell keeps two pixels clear at its border.
- **Crowns** (`crownShape`): one geometry in the old crowns' unit frame (foot at y = 0, top at y = 1, radius 1), so a
  tree's instance matrix is what it was. It holds **two sets**, a broadleaf crown (a shell of cards down to the underside,
  cards inside, a small dark core, and in the fine tier four limbs forking off the trunk) and a conifer (skirts of hanging
  boughs around a thin stem). A tree draws one set; the shader folds the other one's vertices into a point. Broadleaves
  and conifers of a tile are therefore **one draw call** (the conifers' own mesh `street-tree-cones` is gone).
- **Two tiers**: `coarse` (20 or 30 triangles a tree) is drawn for every tree of every loaded tile; `fine` (90 or 60) is a
  second instanced mesh over the same matrices (`street-tree-leaves`, `park-tree-leaves`, `trees-leaves`), **switched on
  only while the camera is within about 130 m of its trees** (`showNearCrowns`, once a frame; a hidden mesh is no draw
  call). Between 75 and 105 m (`NEAR_CROWNS`) the shader dithers the fine crown out and the coarse one in, per tree (the
  crown's middle, `treeSpot`, is what the distance is measured from), so no tree pops and no crown is cut in two.
- **Which look** (`streetTreeLook`, `parkTreeLook`, `forestTreeLook`): the sidecar rows hold height, crown width and
  conifer-or-not, **no species**. So the shape decides: a conifer by its flag; a broadleaf under 7.5 m is a **small
  ornamental** tree with light leaves; one of 10 m or more and no wider than 0.3 of its height is **columnar** (a poplar:
  its crown starts at 0.14 of the height, not at 0.30); a crown of 9 m or more on 12 m or more is **chestnut-like** for two
  in three; the rest are the **round broadleaf**. Park trees: 65 % round, 25 % chestnut-like, 10 % light-leaved. The
  forest is mixed in **stands** of about 45 m, a good third conifers. All of this is a guess from the shape, not botany.
- **Shading** (`createLeafMaterial` in `js/zuerich-foliage-material.js`): the cards' normals point out of the crown and are
  not turned on a card's back, so the crown is lit as one round body; the inside and the underside are darker (a shade per
  vertex); a little sunlight comes through the shaded side by day; each tree has its own green (`treeLook`); no mirror
  light (a Lambert material, the cheapest lit pixel: a crown's cards lie over one another). Up to about 50 m the crowns sway slowly and their cards flutter; where the coarse crowns stand alone the wind has died down. Far away a lower
  alpha threshold keeps a card's cover when the small mip levels blur the gaps.
- **Shadows** are as before: street and park trees have their ground blob, forest trees cast (the coarse crowns, with the
  leaves' outline). The trunks, the collision (`treeProps`) and the per-tile budgets are unchanged.
- **Light profile** (`setLightFoliage`): the fine crowns too, but only up to 46 to 60 m (`NEAR_CROWNS_LIGHT`, tiles
  within about 85 m), and the smaller atlas. It drew the coarse crowns alone at first; seen from close their six big
  cards read as long blades around a black core.
- **Leaf size**: a card of the coarse crown is nearly twice as wide as a fine one, so it shows the leaf picture **twice
  each way** (`cardCells`; the uv run to 2 and are wrapped, the picture's clear border is the seam). Its leaves are then
  as large as the fine crown's, and nothing grows when a tree changes tier. The mip level is taken from the unwrapped uv
  (`.grad`), or the wrap would draw a line. The core is dark green, lit a little whichever way its faces look.
- **Draw calls per tile**: street trees 3 instead of 4; park trees 3, forest 2 as before; plus one per kind for the tiles
  near the camera (at the Bellevue 2 to 3 in all).

## Street lamps (#1903)

The city's real street lights instead of a procedural 30 m grid: the **Öffentliche Beleuchtung der Stadt Zürich**
(`ewz_brennstelle_p`, Stadt Zürich Open Data WFS, CC0) — measured 2026-12-13 at 42,522 points city-wide, 26,833 of
them inside the PoC frame. Each point is classified against the tile's own roads: **hanging** on a span wire over
the carriageway when it lies less than 0.5 m inside the drawn ribbon's edge (measured on a 6,000-point sample,
43.6% of points lie over the ribbon, matching Zürich's wire-hung street lighting — Niederdorfstrasse and
Bahnhofstrasse both light this way), else a **post**, pushed to stand 0.4 m beyond the ribbon edge if it would
otherwise be closer; a point inside a building outline (facade lamps, arcades, courtyards, 1.9% of points) is
dropped. Tunnels (`layer < 0`) are not a carriageway a lamp classifies against; a bridge deck and a pedestrian zone
are. The classification is pure (`js/zuerich-street-lamps.js`, node-tested) and does not know about three.js.

**Span wire ends (#2725).** A hanging lamp's wire is tied at both ends, `wireEnds`: each way along the wire the
nearest **facade** within 25 m (`LAMP_SEARCH`) of a building drawn at least `HANG_HEIGHT + 0.5` m high carries it
(`h` 1); a lower building is skipped and the ray goes on. Where there is none, a **mast** (`h` 0) stands at the
carriageway edge + `WIRE_REACH`, stepped out in 0.5 m while it would stand on a ground carriageway (deeper than
`LAMP_ON_ROAD`) or in a building. The rule for the lamp as a whole:

- facade at both ends: the wire runs from facade to facade, no mast;
- facade at one end: the wire runs from the facade to **one** mast; a mast with no clear place (on a carriageway or in
  a building all along the 25 m search) drops the lamp;
- no facade on either side: **no wire**. The lamp becomes an ordinary roadside **post** (kind 0), POST_CLEARANCE
  beside the carriageway on the side its `off` points to (the other side if that one is in a building or on another
  carriageway). If neither side has a place, the lamp is **dropped**.

**No lamp floats:** a lamp that would hang without a wire is dropped (`dropped: 'noPlace'`, counted by `apply`: 619
points on the committed data: no place for a post, a blocked mast, or a pushed post with no place on either side of
the road). A post pushed out by the clearance into a building takes the other side of the road, else it is dropped too.

**Thinning (#2734).** The city's list has one point per luminaire, not per mast (railings, several heads on one
mast). `thinLamps` runs over the placed rows of the whole city **before** they are cut into tiles: points of the same
kind within 1.5 m give one; then, for posts only, a group of three or more linked at 5 m keeps posts at least 20 m
apart, the group's two ends included where that spacing allows. A lone post and a pair stay; hanging lamps only get
the 1.5 m merge. `apply` prints how many points were merged and thinned. At the Rudolf-Brun-Brücke 46 + 45 points
become a few posts per side.

The points come as a **committed list `data/street-lamps.json`** (fetched from the WFS, CC0, never shipped with
secrets) and are cut into the committed tiles' own **`lamps` key** (`[[x, z, kind, a, half, off, e0, h0, e1, h1], ...]`, x/z world
metres at 0.1 m, `kind` 0 post / 1 hanging, `a` the road axis radians, `half` the span wire's half-length for a
hanging lamp, `off` a hanging lamp's offset from the road's centre line, `e0 < 0 < e1` the wire's ends as signed
distances from the lamp along (-sin a, cos a), `h0`/`h1` 1 for a facade and 0 for a mast; a post is `[x, z, 0, a, 0]`) by `tools/street-lamps.mjs`. A lamp inside a road tunnel (`data/tunnels.json`) is dropped: the tiles
know no tube floor, and on the terrain it would stand on the hill over the tube:

```bash
node poc/webgpu-zuerich/tools/street-lamps.mjs fetch --meta poc/webgpu-zuerich/data/meta.json --out poc/webgpu-zuerich/data/street-lamps.json
node poc/webgpu-zuerich/tools/street-lamps.mjs apply --lamps poc/webgpu-zuerich/data/street-lamps.json --data poc/webgpu-zuerich/data
```

**`apply` must be re-run after every `tile-world.mjs` run**, like the squares and sidewalks patches above — a
world build touched loses the `lamps` key until `street-lamps.mjs apply` patches it again. Running `apply` twice
changes nothing. **A tile without the `lamps` key keeps today's procedural lamp grid unchanged**; a tile whose key
is an empty array draws no lamps at all (the data reached it but placed none there) — so the code ships before
the data does, as with the street trees above.

The roads stage draws real lamps as up to three instanced meshes per tile (`js/zuerich-roads.js`,
`js/zuerich-tile-mesh.js`): `lamp-posts` (the post spots, the same 7.2 m post as the procedural grid, and #2845 the masts),
`lamp-heads` (every spot, rotated to face its road), `lamp-wires` (hanging spots with a wire: a thin steel bar from
`e0` to `e1`, material `lamp/wire`; a row without the end fields draws the old carriageway wire). A mast
is the post stretched: one at every wire end with `h` 0, standing on its own ground and reaching the wire, whose
height comes from the lamp's ground. All of them sit in the tile's `lamps` group and fade with it. The 16 real-time night lights (`createLampLights`) use
whichever spots are loaded, real or procedural, unchanged. `window.__poc.tiles.lamps(id)` reports
`{ real, posts, hanging }` for a loaded tile, `null` where it is not loaded.

## Fountains (#1720)

The city's public fountains (and the private ones in front gardens and courtyards, visible from the street and the
air) instead of none: the Stadt Zürich **Brunnen** register, `wvz_brunnen`, fetched from the city's WFS
(`https://www.ogd.stadt-zuerich.ch/wfs/geoportal/Brunnen`, CC0). `Notwasserbrunnen` (emergency fountains) are
dropped, as is a point landing inside a building outline. Each fountain is one of four generic shapes — the data
carries no size or orientation — **figure** (a `material_figur`), **column** (`material_saeule`), **wall** (a
`material_trog` naming one) or **trough**, figure beating column beating wall beating trough where several apply;
today the wall is one fountain, the **Aqui-Brunnen** (no. 1237) on the Hürlimannplatz, a free-standing blue-green
concrete slab with four water niches, its length and direction measured from the swisstopo aerial image and its
height estimated from a photo (#2732; a wall keeps the city's own point at its measured angle, never aligned with
a street). A fountain's stone colour comes from `material_trog` (bronze/iron,
wood, concrete/artificial stone, natural stone, else grey), and it shows no water where `abgestellt = ja` (switched
off for the winter at the data's own fetch date). Each fountain is aligned with the nearest drivable street within
15 m (none found: it keeps its own angle) and pushed off the road ribbon to 1.2 m clear (trough, column, wall) or
2.3 m (figure, the widest shape) beyond the half-width a car actually drives, so none sits in the carriageway. It stands
level on the ground its own centre reaches — a deck, a sidewalk or square slab (#1634, #1719), or the bare terrain —
never sunk into a raised slab. `js/zuerich-fountains.js` (pure: frame transform, kind/material, placement, shapes),
`js/zuerich-fountain-mesh.js` (the `fountains` tile stage, at most one stone mesh and one water mesh per tile).

Fetched once into a committed list and clipped onto the tiles (`fountains: [[x, z, a, kind, mat, water], ...]` per
tile, `a` the alignment angle, `kind` 0/1/2/3 trough/column/figure/wall, `mat` 0..4 grey/natural stone/concrete/bronze/wood,
`water` 0 or 1); **without `data/fountains.json` applied, every tile is unchanged**, so the code ships before the
data does (as the street trees above). `tools/fountains.mjs apply` must be run after every `tile-world.mjs` run (it
does not carry `fountains`, like the squares and the sidewalks):

```bash
node poc/webgpu-zuerich/tools/fountains.mjs fetch --meta poc/webgpu-zuerich/data/meta.json --out poc/webgpu-zuerich/data/fountains.json
node poc/webgpu-zuerich/tools/fountains.mjs apply --fountains poc/webgpu-zuerich/data/fountains.json --data poc/webgpu-zuerich/data
```

`__poc.tiles.fountains(id)` reports `{ count, byKind: [trough, column, figure, wall], water }` of a loaded tile, or `null`
without one.

`tools/fountains.mjs index` must also run after every `apply` — see Brunnen-Sammler below.

#2681: the fountains are car obstacles. `fountainFootprint` (zuerich-fountains.js) gives each row's drawn basin as a ring (trough, column and wall: the box — for the wall the whole slab, slots closed; figure: the octagon) from the same `FOUNTAIN_SIZE` constants the shapes use; the view's `fountainRingsNear` (built per loaded tile, so unloaded tiles cost nothing) feeds them to the car's wall response like building footprints.

### Solid street props (#2780)

Everything solid that stands at street level stops the car, as the houses, fountains (#2681) and trams (#2685) do: **lamp posts, the masts that hold a hanging lamp's span wire, tree trunks (forest, park and street trees), traffic-signal masts (car and pedestrian heads) and bridge pier columns** (the pier of a bridge piece and the grid piers of a deck area). Each drawing stage lists the props it just drew, from the very list and ground it drew them from, and `buildTile` hands them over as `group.userData.props`: `lampProps` (zuerich-roads.js: a post, and a mast per wire end that a mast holds; a hanging lamp itself has no post), `treeProps` (zuerich-trees.js: the forest `treeSpots` after the tile budget and the house keep-out, the street `streetTreeRows` budget, the park trees `dedupeParkTrees` keeps — nothing is scattered a second time), `signalProps` (zuerich-signal-mesh.js; a deck head is lifted with its mast by `seatDeckHeads`) and `pierProps` (zuerich-bridge-mesh.js, the corners of the drawn column). `js/zuerich-props.js` (pure) indexes them per tile (`createPropIndex`, a 16 m grid; the page does it in `detailSteps` after the tile is built, `view.setTileProps`) and `view.propRingsNear(x, z, r, y)` gives the car's wall response (`pushOutOfRings`) their rings. The index is part of the tile record: freed with it, nothing is searched over the city.

- **Radius** is the drawn foot radius: lamp post and mast 0.13 m, forest trunk 0.26 m, park and street trunk 0.30 m, signal mast 0.06 m (the drawn cylinders' constants are the collider's), a pier its drawn square. A prop is a six-sided ring, the car's capsule (r 1.0 m) and its yaw nudge slide it along the trunk.
- **Height** (`onCarLevel`): the prop's top over the car's ground + 0.3 m, its foot under the car's roof (+1.5 m) and not more than 3 m under the car's ground (a lamp under a deck). So a lamp on a deck does not stop the car below it, a tree on the hill does not stop the car in the tunnel or the cutting, and a flying car passes over. A pier has no lower limit (it stands from the bed up to the slab: solid for the car at its foot, not for the car on the deck over it). The crown, the lamp arm and the signal housing hang over the car and are not part of a prop.
- **On a carriageway** (`propOnRoad`, the rule the lamps are placed by, `lampDepth`/`LAMP_ON_ROAD`): a prop whose foot is deeper than 0.3 m inside the ribbon of a drivable ground road (not a deck, a footway, steps, path, cycleway or a tunnel tube) has **no collision** — the car could not drive round it, so it would be an unfair wall in a street. The test runs the first time the car comes near the prop, against the roads the world has by then (the neighbour tile's too), and the answer is kept.
- **Put down inside a prop** (`setPose`: the start, R, a beam, the patrol's Hin): the props the car overlaps are passed through until it has left them, then solid again.
- Not solid: flat things (markings, rail sleepers, stop lines, kerbs, walks), the hanging parts above, debug posts (road-gap posts), and the trams' displays (on the tram, which is solid already). No overhead-line masts or tram-stop furniture are drawn, so there is nothing to collide with.

Inventory of the whole frame (`node poc/webgpu-zuerich/tools/prop-census.mjs`, 345 tiles; **on road** = no collision):

| prop | drawn | on a carriageway | solid |
|---|---:|---:|---:|
| lamp post | 20 645 | 0 | 20 645 |
| lamp mast (span wire) | 3 994 | 0 | 3 994 |
| forest tree | 83 842 | 2 | 83 840 |
| park tree | 1 415 | 29 | 1 386 |
| street tree | 65 203 | 0 | 65 203 |
| signal mast (car) | 1 119 | 16 | 1 103 |
| signal mast (pedestrian) | 1 968 | 21 | 1 947 |
| bridge pier column | 2 491 | 239 | 2 252 |
| **all** | **180 677** | **307** | **180 370** |

The lamps are already kept off the carriageways by their placement (#2057), the register's street trees are not on a ribbon at all. The 307 on a carriageway are left without collision; most of the 239 piers stand in a street under a viaduct.

Patrol: the autopilot's whole Limmatquai route (r 400, 11 225 m) passes no solid prop closer than the car's radius (one mast at 1.6 m from the line), and a patrol run (`patrol_shots.py --r 400 --modes derived`, 560 s) reported no `stuck` finding, before or after. `__poc.propsNear(x, z, r, y)` lists the props the car collides with around a point (`y` the level, default the ground there: a deck over a pier's foot hides it, so pass `__poc.heightAt`).

Cost: building a tile's index takes 0.5 to 3 ms (the densest tile has 1 122 props, a median tile 600); a step asks the index about 2 to 20 µs more (a 16 m grid cell lookup, no search over tiles' props) than before, and a prop's first-touch carriageway test is under 20 µs.

### Brunnen-Sammler (#2686)

A game mode: `C` or a tap on the ⛲ chip switches it on and off (default off, remembered in `zh-fountains-on`).
Undiscovered fountains are grey dots on the minimap; driving the car's centre within 5 m of a fountain's own centre
finds it — flying, a patrol or a scripted `__poc.drive` run never finds anything. A find turns its dot the colour of
its kind (trough, column, wall) or a larger gold star (figure), updates the chip and the panel, and shows a 2.5 s toast
naming the kind, the material (where the city's data names one) and whether the water is on. The panel shows
found / total for the whole city, the figure fountains and each Stadtkreis (the six fountains in no Kreis as
"Ausserhalb" / "Outside"); found numbers persist in `zh-fountains` (a JSON array of city numbers), empty on broken
or blocked storage.

`data/fountain-index.json` (`{ format: 'FTI1', fountains: [[number, x, z, kind, mat, water, kreis], ...] }`) is the
baked index every drawn fountain reads from: unlike `apply`'s per-tile placement, `tools/fountains.mjs index` places
each fountain row alone against its own tile neighbourhood (`zuerich-fountains.js`'s `fountainIndex`), so its city
`number` (`brunnennummer`) stays attached, and tags it with its Kreis from `data/jump.json`'s already-prepared
`districts`. **Must be run after every `apply`** (a node test checks the committed file against the tiles):

```bash
node poc/webgpu-zuerich/tools/fountains.mjs index --fountains poc/webgpu-zuerich/data/fountains.json --data poc/webgpu-zuerich/data --out poc/webgpu-zuerich/data/fountain-index.json
```

`js/zuerich-fountain-hunt.js` (pure: finds, counts, storage, minimap dot positions, player text),
`js/zuerich-fountain-ui.js` (the chip/panel/toast DOM layer), `js/zuerich-map.js`'s `paintFountainDots` (the minimap
dots). `window.__poc.fountainHunt` reports `{ toggle, state }` for the tests.

#### Churches (#2763)

The same mode counts churches: one switch (`C`, the chip), one panel, one toast. The chip reads `⛲ 143 / 975  ⛪ 12 / 68`,
the panel has a `⛪ Kirchen` row and lists fountains and churches per Stadtkreis. A church is found when the car's centre is
within 25 m (`CHURCH_REACH`) of its **footprint**, not its centre; it counts once, flying, patrols and scripted drives find
nothing, as for fountains. Undiscovered churches are grey crosses on the minimap (`paintChurchCrosses`), found ones violet.
The toast is `⛪ <name>`, a placeholder name (`Kirche <OSM number>`, four of them) reads "Kirche" / "Church", and there is
**no year**: the index's `year` is the GWR construction year of the building register, which is not reliably the year the
church was built (a rebuild or a default fills it: four churches near the Thomaskirche all say 1961).

`data/church-index.json` (`{ format: 'CHI1', churches: [[id, name | null, cx, cz, kreis, x0, z0, x1, z1, footprint | 0], ...] }`)
holds the 62 churches of `assets/landmarks/churches/index.json` plus the six landmark churches (Grossmünster, Fraumünster,
St. Peter, Wasserkirche, Kirche Enge, Liebfrauenkirche): 68. The footprint is the OSM outline from
`landmarks-churches.yaml` (simplified to 0.3 m); the landmark churches have none, their model box stands in. Both are in
the page's world frame (the same `origin` as `data/index.json`). Rebuild with `python3 poc/webgpu-zuerich/tools/church_index.py`
after the church set changes (`tests/poc-zuerich-church-index.test.mjs` checks the file against the two model indexes).
A church index that fails to load toasts "Kirchen konnten nicht geladen werden" and the fountains carry on alone. Found
churches persist in `zh-churches` (a JSON array of ids), separate from `zh-fountains`.

## Free-standing roofs (#2853)

The roofs that stand on posts instead of walls: the **Bellevue** rotunda's roof, tram and bus shelters, petrol station
canopies, platform and bicycle roofs, the canopies beside houses. OSM maps them as `building=roof`, and the world build
skips that type (`SKIP` in `pipeline/world_buildings.py`), so until now only the kiosk under the Bellevue's roof stood.
Each roof is a level slab with a top, an underside and an edge of its own thickness, on round posts; a kiosk mapped as
the roof's inner ring stands in a hole of the slab.

- **Kinds** (`pipeline/roofs_osm.py`, `roof_kind`): **fuel** (`amenity=fuel` on the roof or within 15 m), **platform**
  (a train platform within 2 m), **stop** (a shelter, or a tram or bus platform within 2 m), **bike** (bicycle parking),
  else **plain**. The kind sets the slab's thickness, the posts' radius and the colours (`ROOF_STYLE` in
  `js/zuerich-open-roof-shape.js`): a petrol station has a 0.7 m white fascia on 0.22 m columns, a shelter a 0.14 m dark
  slab on 0.07 m posts.
- **Height** of the slab's top over the ground: the OSM `height` tag, else **measured** — the median of the
  swissSURFACE3D samples on the roof minus swissALTI3D under its centre; no measurement where most samples see the
  ground (glass, or built after the flight) or spread by more than 2.5 m (a tree crown over it). A roof without one, or
  with one implausible for its kind, gets the kind's **default**: plain 3 m, stop 3.4 m, fuel 5 m, platform 4.5 m, bike
  2.3 m — raised to 4.6 m over a street's carriageway, 2.6 m over a service road and 6.5 m over a railway track. Over a
  tram way every roof is at least 5.6 m high. The slab stands level on the highest ground under its outline.
- **Posts** are not in OSM; they are **placed by rule** (`postSpots` in `js/zuerich-open-roofs.js`): one row along the
  middle of a roof under 3.2 m wide, else rows 0.4 m inside the long edges (and every 14 m at most between them), a
  petrol station's columns a quarter of the width inside. No post stands outside the outline, in the kiosk's hole, in
  a building (its wall carries the roof), on a carriageway, on a tram way or on a railway track.
- **The Bellevue** (Hermann Herter, 1938; relations 3082962 and 3082963, and the two waiting halls of 2015, ways
  503589441 and 503589442) has its own look (`LOOK.herter`, named by id in `tools/open-roofs.mjs`): a cream slab that
  thins out to a 0.12 m rim and is 0.5 m deep 2.6 m inside it, on round columns that flare out into mushroom heads; the
  underside is lit warm at night, as the indirect light from the column heads does there. The outlines are OSM's, the
  rotunda's height (4.4 m) and the east hall's (3.8 m) are measured; the other two roofs take 4 m. Rim, depth, column
  size and column positions are **estimated from photos**.
- **Left out** (`placeRoofs`): a roof under 8 m² (a door canopy), one over 10 000 m² (the Hauptbahnhof's platform roof, way 107635528: 44 208 m² over the whole track field are a hall beside the landmark's, no slab on posts), one that buildings cover by 40 % or more (a station
  hall, a glazed courtyard — a landmark's outline counts, its buildings stay in the tile data), one whose area lies by
  20 % or more in a bridge's corridor (on or under the deck) or in a street cutting, one on an upper level
  (`layer` >= 2), one that lies by 60 % or more inside a bigger kept roof, and one nothing would hold up (no post
  found a place and no wall within 1 m). Roofs underground (`layer`/`level` < 0, `tunnel`, `location=underground`)
  never leave the extract.
- **Drawing**: one `open-roofs` mesh per tile with one shared material (`js/zuerich-open-roof-mesh.js`,
  `js/zuerich-open-roof-material.js`: vertex colour, and a per-vertex `glow` that lights the underside of a shelter, a
  petrol station and the Bellevue once the time preset turns the interior glow up), whatever the number of roofs: the
  frame rate hangs on the number of meshes (#2845). A roof belongs to the tile its centre of area lies in; the mesh casts
  and receives shadow. `buildTile` adds it after the stages (`group.userData.openRoofs` = `{ count, posts, vertices }`).
- **Collision**: a post is a solid street prop (`kind: 'roofPost'`, #2780), the slab is not — the car and the trams pass
  below. The camera does not collide either: it passes through a slab.
- `?roofs=0` leaves the roofs out (the frame-time comparison's baseline).

The data is **its own file**, `data/open-roofs.json` (format `ORF1`: `{ counts, tiles: { "i_j": [{ id, k, h, s?, r, o?,
p? }] } }` — `id` the OSM way `w…` or relation `r…`, `k` the kind 0..4 plain/stop/fuel/platform/bike, `h` the top's
height, `s` 1 for the Herter look, `r` the outline, `o` the holes and `p` the posts as flat x/z lists in world metres at
0.1 m). Of the 2510 `building=roof` areas of the frame (3326 in the extract) **2177 are drawn** in 218 tiles (1962 plain, 35 stop, 44 fuel, 31 platform, 105 bike; 121 in the fullest tile, 6 in a median one) on 11 326 posts; 333 are left out (286 small, 1 hall, 18 without support, 17 on an upper level, 5 covered by buildings, 4 at a bridge, 1 in a cutting, 1 duplicate). 5 heights are OSM's, 1101 measured, 1071 defaults. The file has 473 KB (154 KB gzip). The page loads it once with `js/zuerich-open-roof-data.js`; without the file the page draws no roofs.
The tiles are not touched. Two steps: the first needs the OSM extract and the surface rasters (on `agent-jobs`), the
second places the raw roofs against the committed tiles (buildings, roads, bridges, railway tracks), `cuttings.json`,
`underpasses.json` and `tram.json`, and must be **run again after a `tile-world.mjs` run** or a change to those files:

```bash
python pipeline/roofs_osm.py --pbf build/cut.osm.pbf --meta build/meta.json --index poc/webgpu-zuerich/data/index.json \
  --dsm pipeline/cache/swisssurface3d --dtm pipeline/cache/swissalti3d --out build/open-roofs-osm.json
node poc/webgpu-zuerich/tools/open-roofs.mjs --roofs build/open-roofs-osm.json --data poc/webgpu-zuerich/data
```

**Street lamps under a roof** (`lampsClearOfRoofs`): the city's light points under a shelter are ceiling lights, so the
roads stage leaves out a lamp row whose point lies under one of its tile's roofs — 50 lamps in the frame (46 posts, 4
hanging), one of them under the Bellevue rotunda's roof; a 7 m post would stand through the slab.

Not done: pitched or curved roofs (every slab is flat), glass, the posts' real places, the platform roof of the
Hauptbahnhof (left out, see above), a camera that stays out of a slab (it passes through), and a tree
whose point lies under a roof still stands through it (88 trees in the frame).

## Landmarks

Nineteen landmarks stand as real 3D models (all of them, and the Universität, Sihlcity and the Masoala Regenwald, are in the J directory: 22 Wahrzeichen, #1782; `tests/poc-zuerich-jump.test.mjs` checks the model landmarks against `data/jump.json`) instead of an extruded outline: **Hauptbahnhof**, **Landesmuseum**, **Grossmünster**,
**Fraumünster**, **St. Peter** (nave and tower), the **ETH Hauptgebäude**, the **Sternwarte Urania**, and from the second
batch the **Opernhaus**, the **Kunsthaus** (Moser building) and its **extension** (Chipperfield), the **Rathaus**, the
**Wasserkirche**, the **Helmhaus**, **Kongresshaus and Tonhalle** (one object), the **Schauspielhaus Pfauen**, the **Kirche
Enge** and the **Liebfrauenkirche**. The models are swissBUILDINGS3D 3.0 © swisstopo (LoD2: real roofs, towers and domes; no
windows, no textures), exported by the `ch-landmarks` skill from `landmarks.yaml` into `assets/landmarks/` (Draco GLB, 41 k
triangles and 145 kB in all). `index.json` also lists the **Prime Tower** and the **Mobimo Tower**: they stand 800 m
and more west of the Altstadt, inside the tiled frame (#1551), so `landmarksInBox` keeps them (19 models in all) and the page
has ground there. In the far city a replaced building's box is left out (see Tiles).

- **Frame.** The export's origin is the page's world frame (`data/meta.json` origin and base height), so a model is added
  untransformed (`tests/poc-zuerich-landmarks.test.mjs` checks that both files name the same origin). The walls of these
  models go down to the lowest cellar, 2 to 15 m under the terrain, so none floats.
- **Loading.** `js/zuerich-landmarks.js` starts the downloads right after the world data and puts each model into the
  scene when it arrives; nothing waits for them. The Draco decoder comes from the same three release as the loader
  (`import.meta.resolve('three/addons/libs/draco/gltf/')`, jsDelivr), as in the game.
- **Nothing stands twice.** `assets/landmarks/replaces.json` lists per model the OSM buildings it stands in for. It is
  written by `tools/landmark-replaces.mjs`: the model's triangles, seen from above, are its footprint (0.5 m grid), and a
  building is replaced when half of its outline lies in that footprint or it holds half of the footprint. Those buildings
  are left out of the city, but stay in the world: the car hits their outlines as before, and the map, the jump directory
  and the debug window still know them. If a model does not load, its buildings are built after all.
- **Look.** Faces are told apart by their normal (`classifyFaces`): walls, roofs (dark tiles, zinc) and, above a height per
  landmark, the helmet or dome (copper on the Fraumünster and the Urania); colours from `LANDMARK_LOOK`. Triangles that are
  in the export twice are dropped at load (`withoutDuplicates`: a third of each model).
- **Windows and portals.** The models have none, so the walls are drawn with the houses' facade shader
  (`createLandmarkFacadeMaterial` in `js/zuerich-facades.js`: recessed openings, glass, surrounds, string courses), not a
  second system. `wallPanels` cuts a model's walls into flat panels (one plane, no gap) with the length, the lowest top edge,
  the highest bottom edge and the highest ground along each; `panelOpenings` lays each panel out by `LANDMARK_STYLE`, the
  first rule whose `when` fits: Hauptbahnhof tall round-arched windows in bays and the great arch with two smaller ones in
  the block towards the Bahnhofplatz; ETH window axes on every storey over a rusticated base; Landesmuseum small windows in
  about half of the bays; the churches a few tall pointed windows on the nave and louvred sound openings under the top of the
  towers, no storey grid; the Urania windows on the building and openings only at the top of its tower. A panel shorter than
  the rule's `minLength` (5 m as a rule) stays plain, nothing opens under the ground or over the lowest point of the top
  edge, and `storeys` rows count from one datum per model so they line up around the corners. The shader got four optional
  inputs for this (pointed head, louvres, share of bays with a window, rusticated base, vertex attribute `dExtra`); the
  houses' materials do not set them. The walls use the vertex layout `WALL_BUFFERS.landmark` (6 buffers, WebGPU allows 8).
- **Second batch.** Opernhaus: tall round-arched windows on two storeys over a rusticated base, a taller order of arches
  on the walls towards the Sechseläutenplatz. Kunsthaus: closed stone walls over one row of windows. Its extension is a
  plain box in swissBUILDINGS3D (four walls): narrow slits between stone fins from base to eaves, no storeys. Rathaus:
  regular rows with string courses over a rusticated base, and on the walls that stand in the Limmat low arches over the
  water. Helmhaus: an arcade on the ground, windows over it. Wasserkirche: tall pointed windows between the buttresses.
  Kongresshaus: tall windows in the high walls of the halls, rows on the wings. Schauspielhaus: regular rows. Kirche Enge and
  Liebfrauenkirche: round-headed windows (neo-Renaissance, neo-Romanesque) and louvred openings under the tower tops, copper
  on the dome and tower of Enge. Three additions to the plan and the material carry this:
  - `arcade` on a `storeys` rule: the walls that reach down to the arcade's floor (`arcade` m under the first row) get the
    houses' arcade ground storey, an arch per bay; the others keep their rows. Models with such a rule use a second
    landmark material (`createLandmarkFacadeMaterial('arcade')`), so the other models' shader is unchanged.
  - `notched` on a style: a wall behind a porch, a wing or buttresses has a notched bottom edge (and a lower part beside it
    a notched top edge), so its strict clear height is zero. `wallPanels` also gives `usualTop` and `usualBottom`, the edges
    along 70 % of the wall, and a notched style lays the wall out by those; an opening where the other part stands is
    hidden behind it. The first seven models are laid out as before.
  - `glass` on a style (the two towers): a curtain wall. `dExtra.w` switches the facade shader to a band of glass per
    storey between thin posts, flush with the wall and without surround; `LANDMARK_LOOK.wall` is the spandrel. It is the
    houses' glass (sky reflection, lit rooms at night), not a new material. Not on screen until the towers are loaded.
- **Museum wing.** The Landesmuseum model is the old castle alone, while OSM has castle and 2016 wing as one outline (and
  `world.json` keeps no courtyards). `tools/landmark_remainders.py` writes `assets/landmarks/remainders.json`: what of a
  replaced outline lies outside the convex hull of the model's footprint, parts of 150 m² or more. The page draws these as
  ordinary buildings with the outline's height and derived or era facade and a flat grey roof (`remainderBuildings`): the
  museum wing, and two parts of the Hauptbahnhof outline (360 and 430 m²) outside its model. If the model does not load, the whole
  outline stands instead. Collision is unchanged (the full outlines).
- **Known gaps.** Openings are laid out by rule, not from photos: counts and positions are plausible, not the real ones. The
  opera's curved porch is made of panels under 2 m and stays plain; the columns of its front are not modelled. The Helmhaus
  and Rathaus arches are as wide as the window bays over them. The
  middle block of the ETH towards the Polyterrasse is a relief of 1.2 m strips in the model and stays plain. The part of
  the museum wing that reaches into the castle's hull (towards the courtyard) is not drawn.
- `window.__poc.landmarks`: `state()` (status, bounds, triangles, panels, openings, wallSet per model), `replaced`,
  `drawnBuildings()`, `wings()`, `groundUnder(id)`.

## Churches (#1717)

Every church in the frame can stand as a real swissBUILDINGS3D model, not only the 6 hand-picked ones among the 19
landmarks above (Grossmünster, Fraumünster, St. Peter, Wasserkirche, Kirche Enge and Liebfrauenkirche). A church is
a separate set,
`assets/landmarks/churches/` (its own `index.json` and `replaces.json`), so it does not touch the 19 hand landmarks'
files, and it is loaded with its 500 m tile instead of all at once, like the roof shapes (#1661).

- **Selection.** `pipeline/churches_osm.py` turns an OSM cut into `landmarks-churches.yaml`: a candidate is
  `building=church|cathedral|chapel`, or any `building=*` with `amenity=place_of_worship` and `religion=christian`,
  with a footprint of 120 m² or more and its centre inside the frame. A bell tower within 3 m of the nave is joined
  into the selection polygon (buffered 2 m); the hand-landmark churches above, and anything under 120 m² or outside
  the frame, are skipped with a reason instead of exported. No coordinate is typed, guessed or remembered -- every
  selection polygon comes from OSM node positions. The `ch-landmarks` skill's `fetch_landmarks.py` then exports the
  set like any other landmarks.yaml-style config, checking each hit's `OBJEKTART` starts with `Sakral`
  (`--require-objektart-prefix`) and dropping anything over 12 000 triangles (`--max-triangles`) into `skipped.json`
  instead of forcing `expect` to fit.
- **Look.** One shared facade rule instead of one hand-written rule per building (`js/zuerich-church-look.js`):
  walls by `osm % 3`, a clay-tile roof, and above 60 % of the model's height (on a model 25 m or taller) a helmet or
  spire, copper for a GWR year of 1850 or later or unknown, dark slate before. Openings: pointed windows for a GWR
  year under 1530 or 1840-1914 (Gothic, neo-Gothic), slits from 1950, round arches otherwise or unknown; a belfry
  rule of louvred sound openings near the top of a tower, a nave rule below it. `landmarkGeometry` (plan.js) takes an
  optional `{ look, style }` override for this -- the 19 hand landmarks render exactly as before, from their own
  `LANDMARK_LOOK`/`LANDMARK_STYLE` entry.
- **Tile homing.** `js/zuerich-church-plan.js`: a church's index entry carries the id of the 500 m tile it homes to
  (or, failing that, is homed by its model bounds' centre); `churchTileFetch` wraps a tile's own fetch so its
  churches' GLBs load alongside it (a church whose GLB fails stays `missing`, the tile fetch itself still
  resolves), and the buildings layer adds each loaded church's model into that tile's own group -- it fades and
  unloads with the tile, like every other building. A church replaces its OSM outline (and leaves it standing
  again if its GLB does not load) through the very same `replaces`/`missing` mechanism as a hand landmark
  (`assets/landmarks/churches/replaces.json` merges into the same lookup `js/main.js` passes to
  `buildTileBuildings`).
- **Budget.** 12 000 triangles per church, 300 000 for the whole set, 60 000 in any 3 x 3 block of tiles
  (`BUDGET` in `zuerich-church-plan.js`; checked by a `node --test` that skips itself until the set exists). An
  over-budget church is skipped at export, never simplified.
- **Known gaps.** Collision stays on the OSM outline, so a church tower that swissBUILDINGS3D draws outside it can
  be driven through. A church's far box (the far city's grey placeholder) is not hidden the way a hand landmark's
  is, so it shows until the church's own tile loads.
- `window.__poc.churches.state()`: id -> `{ tile, status: 'idle' | 'loading' | 'loaded' | 'missing', triangles }`.

**The set (run of 2026-12-26).** 96 churches selected from OSM, 62 exported: 40 068 triangles and about 289 KB in all,
the largest model 4 809 triangles. 29 are in `skipped.json` because swissBUILDINGS3D does not class them as `Sakral`;
5 have no swissBUILDINGS3D hit at all and stand only in the run's log (OSM 332759055, 34105149, 292437788, 326113484,
352138956). All of these keep their OSM building. `landmarks.lock.json` is not checked in for this set: the export ran
as parallel tile groups that overwrote each other's lock.

### Operator export run (agent-jobs)

The heavy swissBUILDINGS3D export is an operator step, not part of the implementing PR (as #1661's roof shapes).

1. `osmium extract -b "<frame bbox WGS84 + 1 km>" -s simple switzerland-latest.osm.pbf -o zuerich-churches.osm.pbf`
   from a current Geofabrik Switzerland extract.
2. `python pipeline/churches_osm.py --pbf zuerich-churches.osm.pbf --meta poc/webgpu-zuerich/data/meta.json
   --frame poc/webgpu-zuerich/data/index.json --replaces poc/webgpu-zuerich/assets/landmarks/replaces.json
   --tiles poc/webgpu-zuerich/data/tiles --out poc/webgpu-zuerich/landmarks-churches.yaml`.
3. `fetch_landmarks.py --config poc/webgpu-zuerich/landmarks-churches.yaml --inspect` first, then the real export:
   `--draco --require-objektart-prefix Sakral --max-triangles 12000 --out poc/webgpu-zuerich/assets/landmarks/churches`,
   as a transient user service so a run that dies keeps its finished tiles (`systemd-run --user --collect
   --unit=churches -p MemoryMax=8G -p MemorySwapMax=0 …`, see the `ch-landmarks` skill's "Hintergrundlauf"), one
   swissBUILDINGS3D tile group per run.
4. `node tools/landmark-replaces.mjs` against `assets/landmarks/churches` for the church set's own `replaces.json`.
5. Check: the OSM church beside Neptunstrasse 70, 8032 Zürich (Röm.-kath. Pfarrei St. Anton -- the address is the
   parish office, the church is the building next to it; GWR building 61412467, Neptunstrasse 68) is in the
   written `index.json`.
6. `node --test tests/poc-zuerich-churches.test.mjs` (the budget test is active once the set exists); commit.

## Patrol

`?patrol=1` (or `P`) lets the car drive the tiled frame on its own and lists what looks wrong (#1535), for watching in a normal tab.
`?patrol=1&cx=..&cz=..&r=..` sets the centre (world metres; default where the car is, i.e. Limmatquai) and the radius of the
outermost loop (default 600 m; at most the tile load distance minus 200 m, so the roads of the route are loaded).

- **Route** (`js/zuerich-patrol-route.js`, node-tested): the drivable roads as a graph (no footways, nothing narrower than
  3 m: the Altstadt lanes are too narrow for the car), and from the centre one loop per 100 m of radius, each a chain of
  shortest paths through waypoints about 80 m apart on its circle. A leg much longer than the straight line (the other bank of
  the Limmat) is skipped, an edge driven before costs more. Deterministic. From Limmatquai, r 400 is about 10.7 km.
- **Autopilot** (`js/zuerich-autopilot.js`, node-tested with the car's own simulation): gas, brake and wheel along the route at
  about 32 km/h, slower into bends, in the chase camera. It re-poses the car only to turn at a dead end of the route, to get it
  going again after 3 s without getting 1.5 m further (a *stuck* finding), or when it has lost the route.
- **Checks** (`js/zuerich-patrol-checks.js`, each node-tested against a real case in `world.json` and a clean one), for every
  house, water sample, deck end and road within 60 m of the car; a house's roof in the facade mode on screen. They measure what is drawn: since #1541 the terrain mesh is
  the 4 m data's own triangles (`js/zuerich-terrain.js`) and `heightAt` samples exactly those, so the drawn ground is the
  ground buildings, roads and the car are placed on; road ribbons get a cross-section every 2 m along and, on the ground, a row at least every 3 m across (#2741), so they follow it.

  | Kind (panel) | Measured | Threshold |
  |---|---|---|
  | Haus schwebt | wall foot (`plinthBase`) over the lowest drawn ground along the footprint | 0.5 m |
  | Dach schwebt | the roof's walls in the facade mode on screen (#1547): none, or a wall mesh over WebGPU's 8 vertex buffers (WebGPU draws none of it), or the roof's lowest point over the walls' lowest top | 0.3 m |
  | Gelände an der Fassade | per wall, the highest drawn ground along it over where that wall's window rows start (counted up from the street datum, #1543, #1576; a wall with no rows under the eaves is left out) | 1.5 m |
  | Erdgeschoss über der Strasse | the street datum (storey grid origin) over the lowest drawn ground along the street wall | 0.5 m |
  | Gelände im Wasser | drawn ground over the water level, 3 m or more inside the outline, not under a road or house | 0.3 m |
  | Brückenstufe | a road deck's end against the ground road or the deck it meets | 0.4 m |
  | Strasse vs. Gelände | a ground road's ribbon edges against the drawn ground (bridges left out) | 1.5 m |
  | Strasse im Tunnel sichtbar | a drawn ground road or track inside a tunnel tube (#1590): half or more of the 10 m around a sample runs along the tube; a road on a hill the tube keeps (the ground over its floor at least `KEEP` of its kind, 3.6 m for an underpass) is no road in the tube (#2795) | 10 m from a portal |
  | Gelände über Gleis | the drawn ground over a ground track's seat, two samples in a row or more (#2503; raised and hidden samples left out) | 0.3 m at the centre line, 0.5 m at a sleeper end |
  | Auto stürzt | the car lands lower than where it left the ground; the autopilot's snap (`uturn`, `stuck`, `lost`) starts the watch afresh (#2795) | 1 m |
  | Auto im Gelände | the drawn ground over the car | 1 m |
  | Auto versinkt | the drawn ground over a corner of the car's body (capsule ends and sides, 2.75 m ahead/behind, 1 m aside), the body pitched and rolled as it is drawn -- the roll to the ground's cross slope of the driving car included -- and at its drawn height (ride height 0.06 m, #1547, #1864); inside a cutting's or underpass ramp's corridor the car drives on the corridor floor, so that is what it is measured against, not the raised grid over the open hole (`carGroundOf`, #2795). The corners lie on the wheels' plane, the drawn bumpers hang 0.28 m over it (`CAR_DRAWN`, read off `bulldog.glb`), so the bodywork or a wheel has to be in the ground as well (#2834) | 0.25 m at the corner, and 0.05 m of bodywork or 0.2 m of a wheel |
  | Auto steckt fest | no 1.5 m of progress in 3 s while the autopilot drives | 3 s |
  | Strasse durch Haus (`roadThroughBuilding`, #2803) | per drivable ground road (not a bridge, layer 0, width 3 m or more, no TLM underpass), its line every 1 m inside every footprint of its tile: the deepest run's distance from the wall; the page clears such stretches when a tile loads (`zuerich-road-facade.js`, below), so a finding is one that rule missed (a footprint in the neighbour tile) | 1.0 m (the car's collision radius) |
  | Einschnitt endet mit Stufe | a cutting's FREE end (#2404): the steepest rise of its baked bench top over the ground at the wall foot, per m, over the first 12 m in from the end | 1 m per m |
  | Stützmauer fehlt | per drivable road side, every 2 m: the bank as the bake reads it (the ground 8 m past the carriageway edge over the road's own ground, less the slope that carries on), where no wall stands within 2 m and no tube owns the ground (#2621) | 3 m over a run of 12 m |
  | Fahrstreifen breiter als Strasse (`laneOverRoad`, proposed) | a baked lane (`data/lanes.json`) whose rail leaves the drawn carriageway; the drawn road width is class-default and ignores OSM `lanes` | any lane | #2783 (340 lanes had to be capped to the drawn width) |
  | Auto in Auto (`carOverlap`, proposed) | boxes of two traffic cars on one level overlapping, taken from `__poc.traffic.snapshot()` | over 0.5 m for over 2 s | #2787 (corner overlaps at junctions, lanes the data puts on top of each other) |
  | Gelände über Fahrbahn | the drawn terrain (the tile's own cut surface, `surfaceHeightAt`) standing over the drawn road ribbon at the same point (the highest one there, #2834; before, the centre line's height: every street across a slope read as buried) inside the carriageway (lat -hw … hw, every 1 m along and across since #2834); a point the surface does not cover -- a tube, a corridor -- or that hides the road's own edge under the bench behind its own cutting's wall (#2837) is skipped (#2621); so is a ribbon that runs on a tube's floor (`tunnels.inTube`), where the ground stays over it by design (#2795) | 0.5 m |
  | Mauer steht frei | a cutting's peak wall height and the length of the part within 10 % of it: a spike with no plateau (#2621); or both ends free and the peak over 0.4 of the plan length (`CUTTING.freeRatio`, #2635) | peak ≥ 6 m and the plateau < 4 m, or peak / length > 0.4 |
  | Mauer hat Lücke | two cuttings' wall feet less than 1.5 m apart, each wall ≥ 3 m one sample in from its end: the wall falls to the ground between them (#2621); not where they meet in one point at the same full height (#2837) | the gap |
  | Mauerende springt | a cutting's DEAD end (the case Einschnitt endet mit Stufe skips): the same measure endRise takes, over the first 12 m in from the end (#2621); proposed: name what stopped the run -- house, road, tube or road end | 2 m per m |
  | Strasse hängt quer | per ground road, every 2 m: the height difference between the two edges of the road's drawn ribbon over the width (#2834; before, the raw grid, which banks under a cutting whose floor is level) | 0.1 per m over 6 m (#1877) |

  **Planned kinds** — not checked yet. Each comes from a bug found by hand and goes into the table above once it is implemented:

  | Kind (panel) | Measured | Threshold | Found in |
  |---|---|---|---|
  | Flussufer ohne Mauer (`bankWithoutWall`, proposed) | per drivable road within 6 m of a water body's outline: the drawn ground's drop from the carriageway edge to the water surface over 6 m, with no wall or quay in the scene | drop over 3 m within 6 m | #2795 (service road 543888837 at (-683, -87): the Limmat bank falls 8 m, smeared over 4 m of grid, the car drives off it) |
  | Flachtunnel unter Strasse (`shallowTubeUnderRoad`, proposed) | a road ribbon whose ground track lies over a rail tube with less than `KEEP.rail` of ground over the floor and the drawn terrain cut open over the tube | ground over floor under 8.5 m | #2795 (roads 1053555711 and 4730409 at (-828, 54) to (-854, 142): the ribbon hangs 5.5-7.1 m over the open cut) |
  | Stützmauer fehlt | drawn ground at the kerb line over the road ribbon, no cutting wall within 2 m, three or more samples in a row | 3 m over 6 m | #2621 (Weinbergstrasse over the Hirschengrabentunnel) |
  | Portalwand im Boden (`buriedPortalWall`, proposed) | a portal's closing or head wall in the drawn scene (any class that gets a wall) whose crown lies more than 1 m under the drawn ground across its whole opening, sampled every 2 m | wall top over the ground, crown + 1 m under it | #2777 (rail portal 16: a 15 m wall stood 0.5 m out of the Bahnhofplatz over 7 m of ground) |
  | Boden in der Tunnelröhre (`groundInTube`, proposed) | per open or hill road portal, from 8 m before the mouth to 45 m in, every 0.5 m along and across the tube: the drawn ground or a road ribbon between the tunnel's floor and the drawn ceiling (`clearAlong`) | over 0.1 m inside the clear section | #2821 (Schöneichtunnel, south mouths: a wall of road across the tube, ground hanging from the opening; 1284 such samples of terrain at 24 of the 39 road portals, 0 after) |
  | Unterführung fehlt (`missingUnderpass`, proposed) | the end of a drivable street where OSM has a `tunnel=yes` way (or TLM an `Unterführung`) going on, no road tube starting within 6 m, and the drawn ground climbing along that way's line | 2 m within 12 m | #2773 (the Bahnhofquai's ramps climbed back up to the square) |
  | Strasse neben ihrer Höhe (`offSurvey`, proposed) | per drivable ground road every 4 m: the drawn carriageway's centre line against the road's surveyed profile (`zp` in the tiles), places on a bridge, in a cutting's or portal's run and within 8 m of a road's end left out | 1.5 m over 12 m | #2876 (the Wasserwerkstrasse lay up to 4.4 m over its level on the smeared slope beside its gallery) |
  | Mauer quer über Kreuzung (`wallAcrossStreet`, proposed) | a collision ring of a tunnel (side wall, wing) that crosses a drivable street's centre line within the car's height | any | #2876 (the Milchbucktunnel's wings stood across five carriageways of the Wasserwerkstrasse) |
  | Gelände über Fahrbahn | drawn (cut and re-seated) terrain over the ribbon inside the carriageway | 0.5 m | #2621 |
  | Mauer steht frei | a cutting wall's peak over its higher end, where the part at 90 % of the peak or more is under 4 m long; and a both-ends-free wall whose peak is over 0.4 of its length (the trapezoid the quarter fade left, #2635) | peak 6 m | #2621 (Seilergraben), #2635 |
  | Mauer hat Lücke | two walls on the same side whose ends are under 1.5 m apart, each at least 3 m tall | gap 1.5 m | #2621 |
  | Mauerende springt | rise per metre at a cutting's dead end (the end the existing step check skips) | 2 m per m | #2621 |
  | Flussbett zu hoch | drawn ground under a water body's surface (`waterAt`), sampled every 4 m inside the ring and 2 m in from its outline | ground over surface − 0.2 m | PR#2641 (the road bed raised the Limmat's bed at the Rathaus and the Rudolf-Brun-Brücke) |
  | Horizont zu dunkel | in a day preset, the ring's pixels (the frame with the horizon on against `__poc.horizon(false)`) darker than the sky row just above the horizon line; a shader haze outside 0..1 extrapolates the colour to black | luminance under 0.35 of the sky's on more than 0.5 % of the ring's pixels | PR#2653 (the colour node's haze used exp(+x): −2 to −6 on 35 % of band 1, black streaks along the horizon) |
  | Horizont-Dunst andersfarbig | the ring's first pixel row behind the frame edge against the world's fogged terrain right in front of it (both near full haze from the air) | colour distance over 0.08 (RGB 0..1) | PR#2653 (the ring hazed into the preset's beige `fogColor`, the world into the baked sky radiance: a sand band behind a white one) |
  | Horizont klarer als die Stadt | per weather and day preset: the haze share of the ring at the frame edge (`horizonHaze`, or `sceneFog` with `horizonFog`) against the scene fog's share of the world right in front of it (`sceneFog`) | scene fog over 0.95 while the ring's haze is under 0.6, in the rain | #2769 (hills hung dark over the lake while the city below them was gone in the rain haze) |
  | Alpen-Grat am Datenrand | the distance of `horizon.zhr`'s layer-0 ridge points from the frame centre: the share within 3 km of `ridges.from`, and whether layers 1–2 hold any point | over 50 % near `from`, or layers 1–2 empty | PR#2653 (the ridge DEM covered band 1's 25 km square only and clamped beyond it: every ridge on the border at 25–28 km, the Alps missing) |
  | Mauer quer über Weg | a cutting wall's foot within the carriageway plus kerb of another way the car drives (`isDrivable`, pedestrian ways included) whose ground lies within `rise` of the cutting floor | any sample | #2654 (the Oetenbachgasse wall across the Schipfe ramp, terrain 4.8 m over its carriageway) |
  | Bett über Einschnittsohle | the graded ground (`heightAt`, road bed written in) inside a cutting run's corridor and on its far side out to the hold, over the run's floor | 0.5 m | #2654 (the Hirschengraben's road-bed fade lifted the Seilergraben 4 m over its cutting floor) |
  | Gelände unter Deck | the drawn ground within 1.6 m under a road deck proper's surface, every 2 m, run-on stretches left out | 3 samples in a row | #2656 (the road bed lifted the ground 1.7 to 3 m under the Urania helix ramps, to 0.8 m over the deck) |
  | Bett kippt Gasse (`bedMadeBank`, proposed) | a `roadCrossfall` finding whose road reads under `THRESHOLDS.crossfall` on the bed-less ground: the road bed made the bank | 0.1 per m | #2657 (the Niederdorf lanes tilted by their neighbours' strips and fades) |
| Schürze über Fahrbahn | a terrain tile's skirt (`withSkirts`) top edge over the road ribbon where a drivable road or its corridor crosses the tile edge, sampled every 1 m along each tile edge inside the carriageway and kerb | 0.5 m over the ribbon | Weinbergstrasse wedge (the skirt of tiles 15_5 / 15_6 hung off the grid edge through the cutting's corridor at the tile corner (124, -628), 9.9 m over the kerb) |
| Trottoir schwebt / versinkt | a sidewalk or traffic-island slab's top (`walkAt` + `WALK_TOP`) against the drawn ground beside it at the kerb, sampled every 2 m along the outline | over 0.35 m above or 0.05 m below | PR#2671 (the slab took the terrain under a cutting floor and a bridge ramp) |
| Lampe über Tunnel | a street lamp post (`lamps` key) whose foot lies inside a road tunnel's footprint (`data/tunnels.json`, half its width) | any | PR#2677 (563 city lamps stood on the hill over the Uetlibergtunnel and others) |
  | Spannseil in der Luft | a hanging lamp's wire end (`e0`, `e1`) farther than 0.3 m from a tall-enough facade outline and from every mast the tile draws | 0.3 m | #2725 (a lamp's wire hung in the air on Weinbergstrasse: neither end held by anything) |
  | Lampenwald | more than 3 lamp posts (`lamps` key, kind 0) within 10 m of each other | over 3 | #2734 (a dense row of full-height posts along both footways of the Rudolf-Brun-Brücke: the city lists one point per luminaire) |
  | Fester Gegenstand auf der Fahrbahn (`propOnRoad`, proposed) | a solid prop the car would collide with (`group.userData.props`: lamp post or mast, tree trunk, signal mast, pier column) whose foot lies deeper than `LAMP_ON_ROAD` inside a drivable ground road's ribbon (`propOnRoad`); the car drives through it, so a finding says where the placement should move it | 0.3 m inside the ribbon | #2780 (307 of 180 677 props: 29 park trees, 37 signal masts, 239 pier columns, 2 forest trees; the lamps are placed clear since #2057) |
  | Tram knickt | slope between two neighbouring modules of a drawn tram (height difference over distance), `__poc.trams.modules()` with trams on | 0.12 | PR#2717 (deck or ground was picked by the OSM span alone, so trams dived up to 5 m where a deck ran on past its span or had a gap) |
  | Gegenfahrbahnen überlappen (`carriagewayOverlap`, proposed) | per motorway road of the loaded tiles, every 5 m: the space between its drawn edge and that of the nearest opposite carriageway within 3 m of height (`opposedOverlaps`), and the same for the lanes of `lanes.json` | under -0.05 m, 2 samples in a row | #2808 (A1H (-5095, -2901): both directions 14 m wide on centre lines 6 m apart, cars criss-cross on one strip) |
  | Trams ineinander (`tramOverlap`, proposed) | two trams heading the same way whose bodies (43 m behind the front) are closer than 2 m, from `__poc.trams` positions | under 2 m | #2765 (trams drove into each other at shared stops: 5703 events on a Tuesday, 2215 on a Sunday) |
  | Spannseil zu lang | a span wire's ends against the kerbs of the road it hangs over: either end beyond the ribbon edge + `WIRE_REACH` | 1 m | PR#2677 (the wire was centred on the lamp, the far end 3 m past the kerb on median, up to 17.8 m) |
  | Einschnittstrasse ohne Bett (`cuttingRoadUnbedded`, proposed) | a `roadCrossfall` or `sinking` finding on a road listed in `data/cuttings.json` at a point farther than `ROAD_BED.cutHold` (3 m) from all of its runs | any | #2684 (the Oetenbachgasse below the Urania helix: its neighbours' strips and fades banked the open stretch past the cutting's run, the car sank 0.44-0.62 m) |
  | Boden durch Fahrbahn (`groundThroughRibbon`, proposed) | the drawn ground over the drawn road ribbon, sampled inside its triangles, cutting corridors and tubes left out | over 0.02 m in three sections in a row | #2741 (ribbons had vertices at their edges only: ground showed through the Stampfenbachstrasse) |
  | Bett hinter Einschnittende (`floorPastCutting`, proposed) | the graded ground against the bed-less ground on a cutting road's centre line, over the first 8 m past a run's end | 0.2 m higher | #2726 (the cutting's inner floor samples claimed two grid rows of the junctions at Central and the Wasserwerkstrasse) |
  | Strassenrand passt nicht zum Boden (`roadEdge`) | the ground grid's edge gap (`edgeGaps` of `groundgap.js`) measured on the drawn road ribbon of a drivable ground road (`tile.ribbon`, the heights the roads stage wrote, own tile and loaded neighbours), every 0.5 m along its edges; the smaller of the gap and the ribbon's lift off the ground under the edge point; only a ribbon OVER its ground; edges under a deck, in a cutting or on a tunnel floor left out (`edgeViewOf(view).excused`) | over 1.0 m | #2746 (the 2.4 m wedge of the Stampfenbachstrasse across the Wasserwerkstrasse junction and the 1.7 m one at Central, #2726: a ribbon kept the coarse grid's height past its tile edge) |
  | Buckel in der Fahrbahn (`roadBump`) | two measures on the drawn ribbons, one finding per place: the centre line (every 2 m) against the chord between the points 6 m before and after it, and a ribbon over another ribbon drawn at the same point (the wedge); both left out under a deck, in a cutting and on a tunnel floor | line over 1.5 m, ribbon over ribbon 1.0 m | #2746 (the Weinbergstrasse crest at Central, 0.5 m, the two ribbons across the Wasserwerkstrasse junction, 2.4 m) |
  | Bett hebt Strasse (`bedLift`, proposed) | the graded ground against the bed-less ground on a drivable road's own centre line, cutting runs and tubes left out: the seat is that line's own height, so any move is a neighbour's | 1.2 m over 6 m | #2762 (motorway near Irchel 4 m, Bucheggstrasse, Hirschwiesenstrasse, Chapfstrasse 1.3 m) |
  | Strasse fällt ins Portal (`ribbonBelowGround`, proposed) | a road's ribbon under the terrain on its own centre line, where the road runs neither through a mouth nor along the cutting whose floor it took | 3 m | #2762 (the Winterthurerstrasse 15 m down to the Milchbuck's floor, its links 6.4 m, the Bucheggstrasse's side lane 3.5 m) |
  | Strasse klettert im Tunnelmund (`mouthClimb`, proposed) | the ribbon of a street that runs through an open mouth, over TLM's floor at the mouth line | 0.5 m | #2762 (3.2 m at the Hirschwiesentunnel, 2.6 m at the Wasserwerkstrasse) |
  | Böschung auf Fahrbahn (`batterOnStreet`, proposed) | a portal's `batter` point under a drivable street's carriageway in front of the opening, over the raw grid | 1 m | #2762 (up to 6 m on the ramps into portals 74, 57 and 46) |
  | Bett aus dem Portal (`bedFromMouth`, proposed) | a road-bed point on the hill over a road portal whose raw ground stands more than `KEEP.road` over the seat it was given | over 1 m moved | #2834 (Angererstrasse (-812, 592): the Tunnelstrasse's seat, 17.6 m, pulled two grid points of the street above it down from 25.9 m) |
  | Rampe endet blind (`blindRamp`, proposed) | an axis of `underpass-axes.json` with a drivable street into both mouths that `underpasses.json` lists under `left`, at whose mouth the street lies in a cutting | any | #2834 (the Tunnelstrasse under the Bleicherweg, the Bändlistrasse under the A1H: a pit before a wall) |
  | Grube hinter der Mauer (`benchDug`, proposed) | the graded ground against the bed-less ground behind a cutting's wall, from the wall foot to 20 m out beside the run | 1 m lower | #2834 (6.5 m behind the Beckenhofstrasse's wall) |
  | Portal schneidet Strasse (`portalCutsStreet`, proposed) | a drivable street's own ground on the floor of a hill portal's cutting (`ring`) that belongs to a tube no street runs into | over 1 m apart | #2834 (portal 36, a 3 m footpath tube at the Ulmberg: its cutting took the ground from under the Angererstrasse and paved the Tunnelstrasse 3 m too high; closed in #2837) |
  | Boden hängt über Portalmauer (`groundOverPortalWall`, proposed) | per hill portal: the drawn ground's cut edge along the head wall and the wings over the wall's baked top there | over 0.05 m | #2858 (Milchbucktunnel north 3.1 m, portal 62 5.2 m, 58 2.4 m, 47 1.3 m: the road bed had lifted the ground after the walls were baked) |
  | Grat vor dem Portal (`ridgeBeforePortal`, proposed) | the drawn ground within 3 m before a hill portal's cutting, as wide as the opening, over the ground 4 m further out | over 0.5 m | #2858 (6.1 m at the Milchbucktunnel's north mouth: the batter's grid points inside the cutting) |
  | Trottoir hängt in den Tunnelmund (`walkInMouth`, proposed) | a triangle of the `walks` mesh in or 1 m behind a hill portal's cutting whose corners are more than 2 m apart in height | any | #2858 (Milchbucktunnel north, Ulmbergtunnel east) |
  | Strasse auf dem Deckel (`streetOnSlab`, proposed) | a street with OSM `covered=yes` whose ground halfway stands over the ground 8 m outside its two ends | 3 m | #2762 (the Bullingerstrasse climbs 6.8 m onto the park slab it runs under; the only one of 97 covered ways in the frame) |

The proposed rows `floorPastCutting` and `groundThroughRibbon` stay proposed (the cause in the data and the ground over a ribbon's
triangles: neither is what `roadEdge` and `roadBump` measure); `ribbonAtTileEdge` is gone, the two kinds above cover it (#2746).

- **Panel** (top right): progress, a counter per kind, the findings newest first (one per object and kind). *Hin* beams the
  car to a viewpoint about 15 m from the finding, facing it, marks the spot with a red column and pauses; *Weiter* puts the car
  back where it was and drives on; *Ende* stops. While paused the keys drive.
- **Funde kopieren / Liste leeren** (#1547): the findings stay in `localStorage` (`zh-patrol-findings`, the newest 500) and are
  back in the panel after a reload; a new patrol adds to the list. *Funde kopieren* puts a plain-text list on the clipboard
  (`js/zuerich-patrol-report.js`, node-tested): a header with the page version (`version.js`), the world's build date, date
  and time, the patrol's centre and radius and the count per kind, then one line per finding, oldest first:
  `Dach schwebt · 21.4 m · x 42.0 z -158.3 · id 285612569 · Abgeleitet @42.0,-158.3 id=285612569 mode=derived kind=roof`
  (the tail after `@` is for tools). Without `navigator.clipboard` (plain http) it copies through a hidden textarea. *Liste
  leeren* empties it; *Ende* asks whether to empty it too.
- **Auto-reporting** (#2631): with a service URL set explicitly — `?patrol=1&reportservice=<url>` or the one `X` stored
  in `localStorage` (the same rules as `X`'s URL; without one the patrol never posts, so a normal visitor sends nothing) —
  every new finding goes to the report service as one envelope:
  `{game: "zuerich", kind, id, value, text, pose, repro, version, run, source: "patrol", png}`. The pose describes the
  finding's spot (LV95/WGS84, heading from the viewpoint *Hin* would use), the repro link beams a reproducer to that
  viewpoint, and the `png` is the canvas snapshot of the frame that detected it — taken on the next rendered frame, so it
  shows the finding: road-surface kinds in the chase view, everything off the road (a pier under a deck, a floating roof, a
  bridge step) from a camera aimed at the finding for that one frame (#2661, `js/zuerich-finding-camera.js`; the car may be
  out of the picture). Beaming the car per finding would disturb the patrol. Only a fingerprint the page has not sent
  before carries a PNG, and at most 40 new fingerprints go out per run —
  the rest stay in the list and in *Funde kopieren*. A network error, a 5xx or a 401 never reaches the patrol. The shared,
  game-agnostic reporter is `anomalyreporter.js` at the repo root (node-tested, `tests/anomalyreporter.test.mjs`); the
  wiring is `onFinding` in `js/zuerich-patrol.js` and the queue in `js/main.js`. The receiver dedups on the fingerprint
  `game:kind:id` and keeps one record per defect — see `tools/anomaly-receiver/`. The patrol runner
  (`tools/patrol_shots.py`) serves `version.js` with the latest `zuerich-v*` tag, so patrol reports carry the release
  version; a plain local dev server keeps the `0.0.0` placeholder.
- `window.__poc.patrol`: `running`, `paused`, `progress` (`s`, `total`, `ring`, `rings`, `centre`, `r`), `findings` (newest
  first, each with `kind`, `id`, `x`, `z`, `value`, `text`, `view`, `mode`), `counts`, and `start`, `stop`, `pause`, `resume`, `show(key)`,
  `report()` (the clipboard text), `copy()`, `clear()`.
- **Shots for review**: `tools/patrol_shots.py` runs the patrol in the GPU browser (`PW_CDP_ENDPOINT`, as the tests) at 1920x1080
  without the HUD, once per facade mode (`--modes`, default `derived,procedural,photo`, a fresh page each, output in
  `--out/<mode>/` and the counts of all modes in `--out/summary.json`), photographs every finding from its viewpoint (at most `--max-per-kind`, all stay in `findings.json`) and the
  chase view every `--every` metres, and writes `findings.json` and 4x4 contact sheets (ffmpeg) into `--out`. `?warp=` (1 to 8)
  runs the simulation faster; the script uses 6 so r 400 fits its 9-minute `--budget` per mode (about 5.5 min in the GPU browser). Run it in the foreground:

  ```bash
  direnv exec . pipeline/.venv/bin/python poc/webgpu-zuerich/tools/patrol_shots.py --out "$(mktemp -d)" --r 400
  ```

  `--loops N` (#2631) repeats the patrol, a fresh page each time — from the second loop on the pages land in
  `--out/<mode>-<loop>/`. `--budget` stays the wall-time cap per loop, and the loop ends on arrival (`running == false`):
  the simulation clamps `dt` (0.05 s), so a slow headless renderer makes the route advance slower than wall time, and a
  loop cut by the budget is reported as `incomplete`, never as clean. With `--report-service <url>` the run reports its
  findings to the anomaly service: `reportservice=<url>` joins the page URL, so the page's own reporter sends each
  finding with its snapshot, and after each loop the runner reads `window.__poc.patrol.findings` and itself POSTs
  whatever `GET /reports?game=zuerich` does not list yet, in the same envelope, without a PNG (`urllib`, bearer from
  `ANOMALY_TOKEN` — which reaches the page as a `localStorage` init script, never the URL). The service must allow the
  page's origin (`ANOMALY_ORIGINS` on the receiver). The run ends 0 after printing one summary line per loop (counts per
  kind, new vs known fingerprints, `reached_m` of `route_m`, `complete`/`incomplete`), or 3 when the browser is refused:

  ```bash
  direnv exec . pipeline/.venv/bin/python poc/webgpu-zuerich/tools/patrol_shots.py --out "$(mktemp -d)" --r 400 \
      --modes derived --loops 2 --report-service https://anomaly.home.freaxnx01.ch
  ```

  **Nightly (#2645):** `.github/workflows/patrol.yml` runs this script every night (05:30 Europe/Zurich, dispatched by the
  homelab timer, see `docs/ci/nightly-timer.md`) for both games on the Windows GPU runners, `--report-service` set and the
  repo secret `ANOMALY_TOKEN` as env. Dispatch it by hand with `game`, `radius`, `loops`, `budget` (minutes per game, split
  over modes and loops) and `pool`. Where to look: the findings in the service (`GET /reports?game=zuerich`), and in the
  run the job summary (findings per kind, new fingerprints against the service's state before the patrol) and the
  `patrol-<game>` artifact (summary.json, findings.json, contact sheets, 7 days). A dead service leaves the job green with
  a warning; a page that never gets ready or a software renderer fails it. Contact sheets use ffmpeg when it is on the
  PATH, else Pillow (the Windows runners have no ffmpeg).

  `--from-list funde.txt` replays a pasted *Funde kopieren* text instead (#1547): the page reads the lines back
  (`parseFindingsReport`, the `@x,z id=… mode=… kind=…` tail), and for each finding the script sets its facade mode, beams the
  car to the viewpoint *Hin* uses (`window.__poc.patrol.showAt`), marks it with the red column and takes a shot; `replay.json`
  and a contact sheet go into `--out`. The header and any chat text around the lines are skipped.

## Debug window

`F3` or `Ctrl+D` (the keys never reach the drive keys) or `?debug=1`, top right, refreshed every 250 ms, a click copies
the lines. It uses the game's `debug.js`: world x, y, z and bearing, LV95 E/N, WGS84, fps and renderer counts, and the
buttons OSM, Maps and Street View for the car's spot. It also describes the building the car is in or nearest to, with
the numbers the PoC draws it from (`js/zuerich-building-facts.js`, shared with `zuerich-buildings.js`): OSM `h`, `rh`,
roof tag and height source; the terrain height at its centre (what its walls stand on) and the lowest and highest ground
under its corners; eaves height; the ridge rise of the gable as drawn. The GWR line comes first, in German (`js/zuerich-gwr-names.js`):
`Baujahr 1924 · Zwischenkriegszeit · Wohn-/Geschäftshaus (GWR)`, or `Baujahr unbekannt (kein GWR)`. Meant
for reporting spots where a gable roof seems to float. While the window is open it marks that building in the scene (#1511): a yellow
outline of thin boxes along the footprint at ground and eaves height and up every corner, drawn over everything, and a label over
the roof (`1924 · bldg 285940485`, or `Baujahr ? · …`) kept on screen with the game's `clampLabelY`. The building line names the
direction from the car (`bldg 89973398 · links, 9.2 m`). All of it hides when the window closes.

#1783 adds `Strasse:` (the nearest named road within 40 m of the car or the flying camera), the Kreis and Quartier (`Kreis 1 · Rathaus`, from the districts in `data/jump.json`, which the first open of the window fetches), `PLZ: nicht in den Daten` (the PoC's data carries no postcode: tiles, jump.json, districts and the GWR rows have none, so none is guessed), and `Fläche 11.5 × 7.5 km = 86.25 km²` (the drawn frame, from `index.json`, so it grows with the frame). The names of the up to six landmarks within 500 m hang over them as cyan labels (`js/zuerich-landmark-labels.js`; `__poc.state().debugLandmarks` = `{ near, visible }`). The pure parts are `js/zuerich-debug-place.js`.

**Bodengitter / Ground grid** (#2735): the second checkbox of the window, beside the `K` grid's (which stays: a flat 1 m / 10 m pattern painted on the surfaces). It is the Hochrhein game's ground grid (`groundgap.js`, #2422) on the PoC's world, for driving up to a broken road or slope and seeing at once where the ground and the road edges do not fit. On, with the window open, it draws a wire lattice of 2 m cells and a post at every road edge within 40 m of the car (or the flying camera): the lattice lies on the ground the page draws (terrain, cutting and tunnel floors) and on a bridge deck the viewpoint's height reaches; a post stands from the road edge to the ground beside it, coloured by the gap exactly as in the game (green up to 10 cm, yellow up to 30 cm, red beyond, blue where the ground stands over the road). The road's height is the **drawn ribbon's** (`roadRibbon`'s vertices every 2 m lifted onto the ground, straight in between), not the ground's height at each point, so a hill or kerb between two vertices shows. The window adds the line `Bodengitter gap near 0.06 m · mean … · max … · n …` for the nearest edges. Off at a first visit; remembered in `localStorage` `zh-ground-grid` (blocked storage tolerated). Rebuilt only after the viewpoint moved 8 m (or rose or sank 2 m), or when a tile within reach loads or unloads, in slices of about 3 ms per frame with the old picture drawn until the new one is ready; with the switch off or the window shut nothing is drawn or computed. `__poc.groundGrid`: `on` (settable), `segments`, `posts`, `stats`, `builds`, `lastBuildMs`, `maxSliceMs`. `js/zuerich-ground-grid.js`, `tests/poc-zuerich-ground-grid.test.mjs`, the page test `test_debug_ground_grid_*`.

## Tiles (#1551)

The page loads `data/` (`./data/`) instead of one world file: a 23 x 15 grid of **500 m tiles** over the frame (world x -7376 ... 4124, z -3628 ... 3872), of which all **345 hold data**. The page draws the tiles within **1500 m** of the car (**1000 m** on a touch screen, `?rt=` below) and builds them in small steps between frames; tiles beyond that are unloaded 300 m further out. Where a tile is not ready the player sees the coarse terrain and the far city, never a hole.

| File | Content |
|---|---|
| `data/index.json` | grid, totals, which tiles exist |
| `data/meta.json` | frame, origin, base height |
| `data/global.json` | what belongs to no single tile (the water, the global lists) |
| `data/tiles/<i>_<j>.json` | one tile: buildings, roads, rails, bridges, parks, ground cover, landmark slots; a forest tile also `treeKeepOut`, the outlines of other tiles' houses within 7 m of its box (#1786); a tile the survey reaches also `walks`, its sidewalks and traffic islands (#1634) |
| `data/tiles/<i>_<j>.zth` | the tile's terrain heights (binary, 31.82 KB each) |
| `data/coarse.zth` | the whole frame's coarse terrain, drawn until a tile is there |
| `data/far.json` | every building as a grey box, per tile (the far city) |
| `data/map.json` | the map (M): roads and the green areas (`green`: grass parks and gardens, woods, meadow fields; #1778) of the **whole frame** |
| `data/jump.json` | the jump directory (J); fetched on the first `J` (or `__poc.jump.load()`), not with the frame |
| `data/facade-params.json` | the facade rules' parameters |

**Road surfaces** (#2442): a tile road record can carry `sf`, the material its OSM way is made of — `0` asphalt, `1` sett, `2` paving, `3` gravel, `4` grass, `5` soil. **Absent means asphalt**: the id is written only when it is not 0, and an untagged way counts as asphalt too. `pipeline/surface_osm.py` patches the ids onto the tiles in place by the road's `origId` and writes the closed paved areas (pedestrian squares, parking, pitches, playgrounds, landuse) to `data/surfaces.json` (format `SFC1`, the bake's OSM prior; the page does not load it). Nothing draws the materials yet (parts 4 and 5 of #2439).

**Ground maps** (#2444): `pipeline/aerial_bake.py` bakes two maps per tile from the SWISSIMAGE aerial photo (© swisstopo) — `data/tiles/<i>_<j>.gc.webp`, the ground colour as the photo shows it with cars, markings, shadows and tree crowns filtered out, and `data/tiles/<i>_<j>.gm.png`, one material id per texel (`0` asphalt, `1` sett, `2` paving, `3` gravel, `4` grass, `5` soil, `255` building, the ids of the road surfaces above). Both are **512 x 512 with their texel centres on the tile box edges** (pitch 500 / 511 m), so two neighbouring tiles carry the same colour on their shared edge and nothing has to be gutter-padded. `data/ground-coarse.webp` is the whole frame at 8 m for the coarse ground. `index.json` then holds `ground: { px, materials }` and `gnd: 1` per tile with maps, and `meta.json` names SWISSIMAGE as a source. The colour comes from the per-pixel median of every survey year the photo has (2019, 2022, 2025 over this frame) that shows the pixel neither in shadow nor under green; where no year does, the brightest one is lifted by the tile's lit/shadow gain. The material comes from OSM where OSM knows it (road ribbons by `sf`, `surfaces.json` areas, park ground, forests) and from the photo elsewhere. The run writes `build/ground-report.json`: per tile the share of ground the light reaches and the confusion matrix of the photo rule against the OSM prior, which is what the thresholds get tuned on. The page draws the colour map on the ground (part 4 of #2439) and reads the material map for the terrain's detail up close (part 5, #2446).

**Roof colours from the same read** (#1630): `pipeline/roof_photo.py` samples the pixels inside every building outline of the tile — shrunk by 1 m, so the wall edge and the gutter stay out — and writes the roof's colour `pc` (`"#rrggbb"`) and, on a roof the page draws flat, the material `pm` (`gravel`, `green`, `tiles`, `metal`) onto the tile's building record. Shadow and tree pixels are dropped and the colour is the median of what is left; under 50 usable pixels (2 m²) the building keeps the palette. The years are asked **least green first** (the leaf-off flights show the roofs through bare crowns) and the first one that answers wins; a flat roof is only called green when two years agree, and a pitched roof whose colour comes out green — moss, or a crown that never clears — keeps the palette. The sampled tiles get `roofs: 1` in `index.json`, `meta.json` the second SWISSIMAGE line, and `build/ground-report.json` the counts per tile and for the frame. `--only ground` or `--only roofs` bakes one half of the run, e.g. to sample the roofs again after a roof-shape change. The photo is a low-sun winter flight, so the roofs come out grey-brown: `boost_chroma` scales the OKLab chroma of each `pc` by `CHROMA_BOOST` 1.8 (lightness and hue kept, fitted into the sRGB gamut) before it is written.

**Measured on the real data** (raw / gzip level 9): tiles/*.json 34.77 MB / 9.08 MB, tiles/*.zth 7.03 MB / 4.90 MB, jump.json 2.42 / 0.60 MB, far.json 1.23 / 0.45 MB, map.json 0.85 / 0.20 MB, global.json 0.62 / 0.16 MB, coarse.zth 0.28 / 0.23 MB, index.json 0.04 / 0.01 MB. Everything except `jump.json` is loaded as needed; the first frame needs only the files near the start.

Tiles within reach of a spot, counted as buildings in the tiles whose box lies within the distance (tiles / buildings):

| Spot | 750 m | 1000 m | 1500 m |
|---|---|---|---|
| Limmatquai | 14 / 3,226 | 19 / 4,404 | 41 / 9,731 |
| Altstetten | 8 / 844 | 11 / 1,226 | 17 / 2,375 |
| Zoo | 15 / 424 | 21 / 814 | 36 / 2,334 |
| frame worst case, most buildings | 16 tiles / 4,656 | 23 / 6,408 | 45 / 11,286 |
| frame worst case, most tiles | 16 / - | 24 / - | 45 / - |

**Build budget.** A tile is built by a generator that yields in steps bounded by *counted work* (buildings planned, rail pieces, bridge railings), not by one tile per frame. Each frame the streamer spends `clamp(0.25 x median frame time, 4, 12)` ms on it: 4 ms at 60 fps, more on a slow frame so that weak devices still settle. The cap of 12 ms keeps budget plus one build step under 25 ms; on SwiftShader (about one frame a second) the start ring therefore settles about 4x slower than with the earlier 50 ms cap (roughly 8 min instead of 2 at `rt=1000`). Teleports are not affected. The nearest tile comes first; when the car moves, tiles ahead (2 s of travel) are loaded before it gets there. A tile that fails to load **stays coarse** (the page does not retry in a loop and the car keeps driving on the coarse ground). `?rt=` and `?rb=` set the distances (below).

**No long build steps** (#2845). A step ends when the counted work is used up (`js/zuerich-step-work.js`), so work nobody counts is a hitch. Rules that came out of it:

- A builder never does a whole sidewalk, road, church or tram way between two yields; it calls `spend` per cell, piece or quad.
- A query that is dear only in some places charges itself with `note(kind, count)`: a ground height beside a street cutting tests up to some hundred sample steps, in the open none. The builder's next `spend` then ends the step.
- Whoever cuts one ring into a lattice clips it once per column (`clipToColumn`) and that piece per cell (`clipToRow`); together they are `clipRing`, bit for bit.
- Frame-wide data is asked by place: the road bed's 617,000 points are sorted into 500 m squares once (`indexBed`), portals and tram ways are looked up by cell or box.
- To find the next one, profile single steps, not the whole load: the hot spots of the long steps are not those of the sum.

**Fade.** A tile fades in over **500 ms from its first drawn frame** (not from the end of its build), dithered through a 4 x 4 Bayer mask: the detail and buildings layers draw where their fade value reaches the threshold, the far city exactly where it does not, so neither draws both nor neither during a fade. The **shadow pass is not dithered**: a fading tile's shadow appears whole. A tile that is unloaded **releases its render objects** (geometries, textures, instanced matrices), so a load, unload, reload cycle comes back to the same `renderer.info.memory` counts.

**Fewer meshes, whole tiles culled** (#2845). three.js prepares every mesh it draws on the CPU and visits every mesh of the scene in each of the three passes of a frame (the picture and two shadow cascades). So:

- The walls of a tile are one mesh per kind of ground storey (`walls shop`, `walls plain`), not one per era and category; the era rides per vertex (see the facades below).
- The coarse ground and the far city are one mesh per block of 3 x 3 tiles (`js/zuerich-tile-block.js`). The streamer still shows and hides single tiles through a handle with `visible`: a hidden tile's indices or matrices are zero in the block's buffer.
- `js/zuerich-tile-cull.js` tests a tile's group once per pass with one box around all of it (`scene.onBeforeRender`) and switches it off for that pass when the camera cannot see it; the matrices of a tile, which never moves, are worked out once. **Whoever adds meshes to a built tile calls `culling.renew(group)`**, or they are culled by the old box.
- Measured on the GPU browser (1600 x 900, no traffic, all tiles loaded): draw calls 901 to 614 at the start, 1160 to 736 at Bellevue, 951 to 625 in the Bahnhofstrasse, and a quarter to a third less time per frame.

**Far city.** Beyond the buildings layer every building is a grey box at its true height (`far.json`, one instanced mesh per block of tiles), also where a landmark model stands in for a building (that box is left out).

**Teleport and patrol.** A jump (`J`, the map, a spot key) places the car, then **waits until the tiles around it have settled**, so the car does not fall through unloaded ground. The patrol (`P`) likewise waits for settled tiles before each leg. The jump list is loaded lazily (above).

**Known limitation.** After a teleport single build steps can still exceed 25 ms because of GC pauses while parsing the JSON tile data (allocation rate of the tile JSON); follow-up #1748 (typed-array tile data or parsing in a worker).

**URL parameters.** `?rt=<m>` sets the tile load distance (default 1500, 1000 on a touch screen; unload is always load + 300 m). `?rb=<m>` sets the distance of the buildings layer (default: as `?rt=`). `?r=` stays the patrol radius and is ignored by the tiles. The tiles within 750 m of the start are built before the first frame (with `?rt=` the whole load ring).

**`__poc.tiles`** (test and debug hooks): `loaded` (ids drawn), `queued`, `building` (id being built or `null`), `fade(id)` ({ detail, buildings }), `facade(id)`, `stats()` (tiles, buildings, terrain vertices, draw calls, `lastBuildMs`, `maxBuildMs`, `maxStepMs`, far instances), `resetMaxBuildMs()`, `rail(id)`, `lamps(id)` ({ real, posts, hanging }, #1903), `fountains(id)` ({ count, byKind, water }, #1720), `memory()`, `render()` (the renderer's counts of the last frame; unlike `stats().drawCalls` they leave out what the camera culled), `farShown(id)`, `farBox(id, k)`, `hideDetail(id, hidden)` for the seam test, and `cullFar(on)` (the far city's frustum culling, on after the first frame). `__poc.waitTiles()` resolves when the streamer is idle; `__poc.frames` counts rendered frames.

The west edge (#1775) is the city boundary (OSM relation 1701557, westmost point E 2676224.69) rounded out to the 500 m grid; the
north edge likewise (N 1250860.40). `osm.py world --base 392` pins the height that becomes 0: the grown frame reaches 388 m at
the Limmat, and without the pin every height and the landmark models (built on base 392) would shift 4 m. Re-cutting
`data/tunnels.json` over a frame that has data already: `tunnels_tlm.py --keep-ids data/tunnels.json`, so the old tunnels keep
their ids (tests and portals pin them) and new ones follow. The tunnel jump list drops a mouth whose pose lies outside the frame
(Weinbergtunnel's north mouth) or in no Kreis (Aeschertunnel and the Uetlibergtunnel west mouth, in Schlieren and Urdorf).
Measured over the new frame: 646 cuttings with 28.1 km of wall (#2621: ways that meet end to end join into one wall; #2635: a both-ends-free wall taller than 0.4 of its length is dropped, the Seilergraben arch), 75 portals, 91 tunnels.

**Build commands** (tiler `tools/tile-world.mjs`; the sidecars on `agent-jobs`, every step under a memory cap; the cut box for the sidecars is osm.py's own, the frame plus 1 km: `8.430847,47.327428,8.611301,47.41454`):

```bash
python pipeline/osm.py world --lv95 2676000 1243500 2687500 1251000 --origin 47.371939 8.542539 --max-side 12000 --base 392 \
  --extract cache/osm/switzerland-latest.osm.pbf --out build/ --all-buildings
osmium extract -b 8.430847,47.327428,8.611301,47.41454 -s simple -o build/cut.osm.pbf cache/osm/switzerland-latest.osm.pbf
python pipeline/gwr_ch.py fetch --canton zh --bbox 8.430847 47.327428 8.611301 47.41454 --out build/gwr_rows.json
python pipeline/gwr_ch.py join --world build/world.json --gwr build/gwr_rows.json --out build/gwr.json
python pipeline/parks_osm.py --pbf build/cut.osm.pbf --world build/world.json --out build/parks.json
python pipeline/stations_osm.py --pbf build/cut.osm.pbf --meta build/meta.json --out build/stations.json
osmium tags-filter cache/osm/switzerland-latest.osm.pbf r/boundary=administrative -o build/boundaries.osm.pbf
python pipeline/districts_osm.py --pbf build/boundaries.osm.pbf --meta build/meta.json --out build/districts.json
python pipeline/places_osm.py --pbf build/cut.osm.pbf --meta build/meta.json \
  --ids r9344765 w377214522 w28733849 n7780852122 --out build/places.json
python pipeline/carriageways.py build --pbf build/cut.osm.pbf --meta build/meta.json --out poc/webgpu-zuerich/data/carriageways.json
python pipeline/carriageways.py apply --pbf build/cut.osm.pbf --meta build/meta.json \
  --carriageways poc/webgpu-zuerich/data/carriageways.json --world build/world.json --out build/world-cw.json
node poc/webgpu-zuerich/tools/tile-world.mjs --world build/world-cw.json --terrain build/terrain.mmh --gwr build/gwr.json \
  --parks build/parks.json --stations build/stations.json --districts build/districts.json --places build/places.json \
  --facade-params poc/webgpu-zuerich/data/facade-params.json --meta build/meta.json \
  --tunnels poc/webgpu-zuerich/data/tunnels.json --out poc/webgpu-zuerich/data
node poc/webgpu-zuerich/tools/galleries.mjs  # data/tunnels.json: the tubes beside an open street (#2876)
node poc/webgpu-zuerich/tools/portals.mjs
node poc/webgpu-zuerich/tools/cuttings.mjs
python pipeline/tunnels_tlm.py --meta poc/webgpu-zuerich/data/meta.json --underpasses --out poc/webgpu-zuerich/data/underpass-axes.json
node poc/webgpu-zuerich/tools/underpasses.mjs
node poc/webgpu-zuerich/tools/rail-bed.mjs
node poc/webgpu-zuerich/tools/road-bed.mjs
node poc/webgpu-zuerich/tools/cuttings.mjs   # again: the walls' ends rise out of the bedded ground
node poc/webgpu-zuerich/tools/portals.mjs    # again: so do the portals' walls (#2858)
python pipeline/crossings_osm.py --pbf build/cut.osm.pbf --meta build/meta.json --out poc/webgpu-zuerich/data/crossings.json
python pipeline/traffic_osm.py --pbf build/cut.osm.pbf --meta build/meta.json --out poc/webgpu-zuerich/data/traffic.json \
  --tiles poc/webgpu-zuerich/data --crossings poc/webgpu-zuerich/data/crossings.json --no-discs
python pipeline/surface_osm.py --pbf build/cut.osm.pbf --meta build/meta.json --out poc/webgpu-zuerich/data/surfaces.json --tiles poc/webgpu-zuerich/data/tiles
python pipeline/aerial_bake.py tiles --tiles poc/webgpu-zuerich/data/tiles --meta poc/webgpu-zuerich/data/meta.json \
  --index poc/webgpu-zuerich/data/index.json --surfaces poc/webgpu-zuerich/data/surfaces.json
systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 pipeline/.venv/bin/python pipeline/av_walks.py \
  --meta poc/webgpu-zuerich/data/meta.json --global poc/webgpu-zuerich/data/global.json \
  --out build/walks.json --cache cache/av
node poc/webgpu-zuerich/tools/tile-walks.mjs --walks build/walks.json --tiles poc/webgpu-zuerich/data/tiles \
  --meta poc/webgpu-zuerich/data/meta.json
python pipeline/squares_osm.py --meta poc/webgpu-zuerich/data/meta.json --global poc/webgpu-zuerich/data/global.json \
  --out build/squares.json --cache build/squares-overpass.json
node poc/webgpu-zuerich/tools/tile-squares.mjs --squares build/squares.json --tiles poc/webgpu-zuerich/data/tiles
pipeline/.venv/bin/python pipeline/walks_clip_squares.py --tiles poc/webgpu-zuerich/data/tiles
node poc/webgpu-zuerich/tools/street-lamps.mjs fetch --meta poc/webgpu-zuerich/data/meta.json --out poc/webgpu-zuerich/data/street-lamps.json
node poc/webgpu-zuerich/tools/street-lamps.mjs apply --lamps poc/webgpu-zuerich/data/street-lamps.json --data poc/webgpu-zuerich/data
node poc/webgpu-zuerich/tools/fountains.mjs fetch --meta poc/webgpu-zuerich/data/meta.json --out poc/webgpu-zuerich/data/fountains.json
node poc/webgpu-zuerich/tools/fountains.mjs apply --fountains poc/webgpu-zuerich/data/fountains.json --data poc/webgpu-zuerich/data
node poc/webgpu-zuerich/tools/fountains.mjs index --fountains poc/webgpu-zuerich/data/fountains.json --data poc/webgpu-zuerich/data --out poc/webgpu-zuerich/data/fountain-index.json
python pipeline/roofs_osm.py --pbf build/cut.osm.pbf --meta build/meta.json --index poc/webgpu-zuerich/data/index.json \
  --dsm pipeline/cache/swisssurface3d --dtm pipeline/cache/swissalti3d --out build/open-roofs-osm.json
node poc/webgpu-zuerich/tools/open-roofs.mjs --roofs build/open-roofs-osm.json --data poc/webgpu-zuerich/data
```

`open-roofs.mjs` (#2853, the free-standing roofs) writes its own `data/open-roofs.json` and leaves the tiles alone; run it
again after a `tile-world.mjs` run, since it places the roofs against the tiles' buildings, roads and bridges.

Run both squares commands after every `tile-world.mjs` run (it does not carry `squares`/`squareRoads`, #1719): a tile the
world build touched loses those keys until `tile-squares.mjs` patches it again. The same goes for `fountains.mjs apply`
(#1720) and `street-lamps.mjs apply` (#1903): a tile the world build touched loses its `fountains`/`lamps` key until
`apply` patches it again. `fountains.mjs index` (#2686, the Brunnen-Sammler game mode) must run after every `apply` in
turn, or a node test fails against the (now stale) committed `fountain-index.json`.

The aerial bake reads about 3.2 GB of ranges off `data.geo.admin.ch` and takes 40-90 minutes; it skips tiles whose
maps are already there (and whose roofs are sampled), so a stopped run resumes with the same command (`--force` bakes
them again, `--ids 8_6 9_6` bakes single tiles, `--only ground` or `--only roofs` one half of the bake).

The tiler needs about 1.2 GB (run it under `systemd-run --user --scope -p MemoryMax=2G -p MemorySwapMax=0`) and takes about two and a half minutes (raw 64.77 MB, gzip 22.05 MB). It prints the tile count, the building count (40,489) and the raw and gzip sizes. `--fixture-grid` cuts the fixture's 4 x 4 grid instead (see below).

**A ribbon past its tile's edge** (#2726): a road beside a tile edge has up to 7 m of its ribbon in the next tile, which may not be
loaded when the ribbon is built. The road's ground (`tileTerrainAt`, `js/zuerich-tile-mesh.js`) is then the height of the nearest point on
the tile's own edge, never the 20 m coarse grid: that stood 2.4 m too high at the Wasserwerkstrasse and 1.7 m at Central, and the mesh
kept it after the neighbour had loaded. Over the frame, ribbon vertices more than 0.3 m off went from 2496 to 183.

## The data

The **page** reads the tiles above. This section describes the **fixture**, the 2.25 km slice around the Limmatquai in `tests/fixtures/poc-zuerich/` (world, terrain, meta, GWR, parks, stations, districts): the node tests and the tile tests cut it with `FIXTURE_GRID` (4 x 4 tiles of 580 m, ids `0_0` ... `3_3`). `data/` holds the generated tiles and `facade-params.json`; `facades/` sits next to the page.

**World** (`tests/fixtures/poc-zuerich/world.json` MMW1, `tests/fixtures/poc-zuerich/terrain.mmh` MMH1, `tests/fixtures/poc-zuerich/meta.json`), built on `agent-jobs` with the
generated-world pipeline (#166) from the Geofabrik Switzerland extract (OSM data as of 2026-12-06 21:21 UTC), first on
2026-12-07, rebuilt on 2026-12-08 with every building (#1555):

```bash
python pipeline/osm.py world --bbox 8.528 47.362 8.556 47.382 \
  --extract cache/osm/switzerland-latest.osm.pbf --out out/zuerich --all-buildings
```

The bbox is snapped to 250 m LV95: frame E 2682250 … 2684500, N 1246250 … 1248500 (2.25 km square), origin
47.371939 / 8.542539, base 399 m. 4653 buildings, 2341 roads, 41 water areas (the Limmat and the north end of the
lake). Since #1620 every generated world keeps **every** building (the < 20 m² and SKIP rules still apply); `--all-buildings`
is a no-op kept so older commands work, so the Altstadt around the Lindenhof is whole:
3990 → **4653 buildings** (+663; 17 → 98 within 120 m of the Lindenhof). Every other key of the world, and every
one of the 3990 earlier buildings, is unchanged (a rebuild without the flag reproduces the 2026-12-07 file exactly).
Still left out, as before: building types such as `roof` and `construction`, and footprints under 20 m².

**Construction era** (`tests/fixtures/poc-zuerich/gwr.json`), from the federal building register, Kanton Zürich extract:

```bash
python pipeline/gwr_ch.py fetch --canton zh --bbox 8.515 47.352 8.569 47.392 --out cache/gwr/zuerich.json
python pipeline/gwr_ch.py join --world tests/fixtures/poc-zuerich/world.json \
  --gwr cache/gwr/zuerich.json --out tests/fixtures/poc-zuerich/gwr.json
```

The fetch box is wider than the world bbox so that it covers the snapped frame. **4567 of 4653 footprints (98 %) match** a register point. Where several points fall into one footprint (merged
Altstadt houses) the oldest known year wins. The 86 without a match get a deliberately **neutral** look (flat grey, a
plain grid), never a guessed era.

**Limmatquai photos** (`facades/`), rectified Mapillary crops cut by `pipeline/facades.py` (#1367):

```bash
python pipeline/facades.py --world tests/fixtures/poc-zuerich/world.json --mmh tests/fixtures/poc-zuerich/terrain.mmh \
  --gemeinde Zürich --street Limmatquai --decisions pipeline/facades_zuerich.json \
  --out pipeline/cache/facades/zuerich-limmatquai
```

The world has no Gemeinde boundary, so the whole frame counts as Zürich. Of 52 candidates, **21 were accepted** by eye
and 31 rejected (tram, cars or umbrellas in front, trees, ground floor only, thin strips, wrong building); the
decisions with notes are in `pipeline/facades_zuerich.json`. The crops are at most 512 px, 889 KB in total.

## Roof shapes (#1661)

Where the OSM data has no roof shape a house is a flat-topped box — 9,734 of the frame's 29,848 buildings, most of the
Altstadt among them, though they really carry pitched clay roofs. `pipeline/roof_shapes.py` measures the real roof over
every shipped building from the swisstopo LoD2 triangles of
[swissBUILDINGS3D 3.0](https://www.swisstopo.admin.ch/en/landscape-model-swissbuildings3d-3-0-beta) and writes one
**roof record** per building into the sidecar `pipeline/roof_shapes_zuerich.json`. The page is not touched by this
step: parts 2 and 3 of #1661 bake the records into the tiles as roof meshes.

```json
"roofs": {
  "37024808": ["flat"],
  "37024809": ["gable", 4.8, "egeg"],
  "37024810": ["gambrel", 4.5, "egeg", 3.0]
}
```

A record is `["flat"]`, `[name, rr, roles]` or `[name, rr, roles, rb]`:

- **name** — `gable`, `hipped`, `gambrel` or `mansard`, the OSM `roof:shape` words. A mono-pitch roof is a `gable` with
  a single eaves edge; it gets no name of its own.
- **rr** — the ridge rise above the eaves in m, clamped to 1.0 … 8.0, one decimal.
- **roles** — one character per footprint edge, in the ring's own order, edge `i` running from ring vertex `i` to
  `i + 1`: `e` where the roof slopes down to that wall (eaves), `g` where the wall rises to the roof (a gable or a
  party wall). A row house that slopes to the street and to the yard comes out `egeg`, a pyramid `eeee`. This is what
  puts the ridge of a row house parallel to the street and gives an L-shaped house two ridges.
- **rb** — a mansard's break above the eaves in m, only on `gambrel` and `mansard`.
- **lowCover** (top level, next to `roofs`) — ids of listed buildings whose footprint the roof triangles cover under
  75 %. Their edges without any roof underneath read as `e` (a plain slope: a gable needs evidence), so the bake may
  prefer a hip or flat roof for them.

Measured, not modelled: a face tilted under 10° counts as flat and a roof is `flat` when at least 70 % of its area is;
a mansard needs faces of 55° or steeper over 30 % of the pitched area with other faces above them. A building is left
out — and stays exactly as it looks today — when the roof triangles cover under half of its footprint, when its ring has
more than 40 vertices, or when a pitched roof came out without a single eaves edge.

The run is a session step on `agent-jobs`, not part of the world build: it downloads the newest tiled CityGML item of
each of the sixteen map sheets over the frame since #1775 (about 2 GB, cached by SHA-256, so a re-run downloads nothing) and scans
each in well under a minute.

```bash
systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 \
  python pipeline/roof_shapes.py build \
    --tiles poc/webgpu-zuerich/data/tiles --meta poc/webgpu-zuerich/data/meta.json \
    --cache pipeline/cache/sb3d --out pipeline/roof_shapes_zuerich.json
```

An XML tree parser is no use here — one sheet is a 2.46 GB GML file with 3.54 million polygons, and `iterparse` ran out
of the same 2 GB cap twice. The reader scans the file as lines and keeps the `posList` lines inside a
`bldg:RoofSurface`, which the FME output writes one per line.

**The bake into the tiles** (`tools/roof-mesh.mjs`, `tools/roof-shapes-tiles.mjs`, part 3) turns the records into roof
meshes on level eaves: every `g` edge's line is pushed 30 m outward (the **eaves polygon**), the straight skeleton of
that polygon is cut back to the inner side of each `g` edge, and the faces get their heights from the skeleton time `t`
(single profile `h = rr · t / tmax`; a mansard or gambrel in two stages, the break at `rb` at up to 70° tilt and at most
0.8 of the way in). A gable's ridge runs wall to wall and its `g` walls rise to it (`rm.w`, part 2); all other walls stay
level at the eaves. A mesh ships only when its plan area matches the footprint within 1 %, every node lies inside it and
no height is out of range — otherwise the **ladder** gives the building a hip (all edges `e`, `gable` → `hipped`,
`gambrel` → `mansard`), then `roof: "flat"` without a mesh; rings over 40 vertices are baked flat. The tool patches the
shipped tiles in place — `roof`, `rr`, `rs: "sb3d"`, `rm` — and moves each building's `far.json` box top by the change of
its drawn rise, updates the `index.json` byte counts, adds the source line "Roof shapes: swissBUILDINGS3D © swisstopo"
once, and drops `pm` and the tile's `roofs` flag whenever a building's flat-ness changes, so #1630's
`aerial_bake.py --only roofs` samples it again (the roof bake runs first; the flag reset makes the other order safe
too). A building under a rail-bridge deck (`deck`, #1788) keeps its flat roof up to the deck. The run is idempotent: a
second run changes no file.

The skeleton comes from the npm package `straight-skeleton` 3.0.0 (CGAL compiled to Wasm), a bake tool installed
**outside the repo** — no `package.json`, nothing of it ships with the game, and the CGAL licence (GPL) touches only
the machine that runs the bake:

```bash
npm i --prefix <scratch> straight-skeleton@3.0.0
node poc/webgpu-zuerich/tools/roof-shapes-tiles.mjs \
  --records pipeline/roof_shapes_zuerich.json \
  --skeleton <scratch>/node_modules/straight-skeleton/dist/index.js
```

The CLI prints ms per roof, bytes per roof and the growth of the tiles and exits 1 over a budget (20 ms, 300 B,
+8 MB). A full dry run with hip records on every ring of the frame: 35,502 of 40,279 buildings meshed at 2.0 ms and
189 B per roof, 10 rings the CGAL Wasm refused (they fall to flat), +7.3 MB of tiles.

## What it draws

- **Procedural facades on every building** (`js/zuerich-facades.js`, rules in `js/zuerich-facade-rules.js`): a look
  per era (before 1850, 1850–1918, 1919–1960, 1961–1990, after 1990, unknown), read from one table by the wall's `era`
  vertex attribute, so all eras share a TSL material per kind of ground storey (#2845: shop or plain). Each wall gets a whole number of bays, so windows are never cut at corners; storeys are whole.
  Mixed buildings get shops on the ground floor, the others a house door and windows. At dusk and night windows light
  up per cell.
- **Street walls at close range** (#1572): the walls are still flat quads, the detail is in the shader.
  - *Storeys* (`storeyLayout` in `js/zuerich-facade-rules.js`): a ground storey of its era's height (a shop is taller
    than a flat, `STOREY_HEIGHTS`) and whole upper storeys sharing the rest of the wall, instead of the eaves height cut
    into equal parts. The house at the Limmatquai start is 8.2 m to the eaves: that was two storeys of 4.1 m with shop
    windows five metres tall, and is now a shop of 3.4 m under two storeys of 2.4 m, as in its photo. The GWR data in
    `tests/fixtures/poc-zuerich/gwr.json` has no storey count, so the count comes from the swissSURFACE3D eaves height and the era.
  - *Ground storey* (`js/zuerich-shopfront.js`, pure and unit-tested; the result rides in the wall's `shop` vertex
    attribute): shops are whole bays, about 5.5 m wide, each with one glazed door beside a pier, panes between mullions
    over a riser, and a painted fascia with a plain panel where the name would be (no text, no logos); every second shop
    is mirrored. `ground: arcade` draws an arch per bay with the passage behind it (floor, ceiling, shop windows at the
    back). A ground storey without shops has a smaller window per bay and a panelled house door under a fanlight in one
    bay of every group of about four.
  - *Openings are recesses*: for every window, door and arch the shader follows the view ray to the back of the opening
    (`recess` in `js/zuerich-facades.js`), so head, sill and jambs show and shift as the car passes, the sunlit jamb is
    brighter than the other, and the wall casts the sun's shadow onto the glass. Behind the glass are a casement with a
    post and a transom, and a dark room, drawn curtains or a blind; shop windows show goods 0.7 m behind the glass that
    move against the mullions. A pane mirrors the sky above a skyline and the dark street below it, stronger at a
    grazing angle.
  - *Relief*: stone surrounds and sills with a shadow under them, shutters as slatted leaves (era facades: on a share
    of the houses by era; derived: where the photo has them), a belt course over the ground storey, string courses and
    window hoods where `cornice` is set, a cornice under the eaves, a stone plinth, and plaster with clouds of a few
    metres, a finer mottle and a grain that only shows close up (value noise in wall metres: nothing tiles).
  - *Derived bays*: the bay count read off a photo is for the whole house front, but the footprint's street edge can be
    a short piece of it (282514039: eight bays on 4.4 m). `streetBays` keeps a bay at 1.5 m or more.
  - *Cost*: the derived walls are still one mesh (`walls derived`) but with one material per kind of ground storey over
    geometry groups (3 draw calls instead of 1): a shader that worked out shop, arcade and plain for every pixel cost a
    third of the frame rate right in front of such a wall. `window.__poc.lookFrom(eye, target)` holds the camera for
    close-up shots.
- **Three facade modes on Limmatquai** (#1504, `Shift+F`): **Foto** (below), **Abgeleitet** (derived) and **Prozedural**
  (the era facade, as everywhere else). *Abgeleitet* draws each of the 21 photographed houses from values read off its
  crop, not from the pixels: the crops show signs, trees, cars and people and carry the light of the moment they were
  taken, which clashes with the scene's own sun. The values were **read by eye** from the crops in `facades/`, with the
  warm golden-hour cast of the photos corrected, and live in `data/facade-params.json` (the `fields` block there says
  what each means): plaster and frame colour, shutters and their colour, window axes, pane size and shape (rect, arch,
  band), string courses, balconies and the ground storey (shop, arcade, plain). Only these derived values are stored,
  no image data. `js/zuerich-facade-params.js` parses and validates the file (a missing file or a bad entry just leaves
  that house procedural). The walls are the same; one extra material (`createDerivedFacadeMaterial` in
  `js/zuerich-facades.js`) draws them from four per-vertex attributes, so 21 houses are one draw call. The four ride in
  one interleaved vertex buffer (#1547): a WebGPU device binds 8 vertex buffers unless more are asked for, and with one
  buffer each the derived walls needed 9, so WebGPU drew none of them and the 21 roofs floated (the WebGL2 test path drew
  them; Limmatquai 76 "looked the same in both modes" there). `WALL_BUFFERS` in `js/zuerich-building-plan.js` lists the
  buffers of both wall meshes; `derivedSelection` says for every house of `facade-params.json` whether it gets the derived
  facade or why not, and `window.__poc.derivedDrawn` lists the houses whose derived walls are drawn (all 21). The street wall
  gets `bays` whole bays (fewer where the wall is too short for them, #1572), the other walls of the house reuse that bay
  width in whole bays. Panes glow at night as on every other house. Houses without an entry always stay procedural.
- **Window rows on a slope** (#1543): the storey grid of a house starts at the terrain height at its centre, but each wall
  starts its window rows at the first whole storey that the highest ground along *that* wall rises at most 1 m over
  (`rowStart` in `js/zuerich-building-plan.js`, about a sill's height); below it the wall is plain plinth. The per-wall
  start rides in a `rowStart` vertex attribute that the procedural, derived and photo facades all respect (the photo band
  starts there too, its texture cut to match). On flat ground nothing changes; 1014 of the 3990 houses have a wall that starts
  higher. A wall that climbs along its length starts all its rows at its highest point, so its low end shows more plinth.
- **Photo street:** on 21 Limmatquai buildings the crop sits on the wall that faces the street, over the derived
  wall, but only **above the ground storey** (#1494): the crops show parked cars, people, signs and trees at street
  level, so the ground floor with its shops is drawn. The quad starts at the top of the ground storey (`storeyLayout`)
  and the same share of the texture's height is cut off, so the upper floors are not stretched more than before. A
  single-storey building has nothing above its ground floor and gets no photo. The crop still spans the full wall width
  and reaches the eaves, so a mismatch between photo and footprint shows.
  **Near the camera the photo fades out** (#1572, `PHOTO_FADE` in `js/zuerich-facades.js`: gone within 22 m, complete
  from 45 m): a crop is at most 512 px across a wall of 10 to 35 m, so at 1600 px a texel is bigger than a pixel from
  about 25 m in and the band was a blur over a sharp ground floor. Under the fading photo the *derived* wall shows (the
  same house read off the same photo), so photo mode now draws the derived walls, not the era ones.
- **Sidewalks and traffic islands** (#1634, `js/zuerich-walks.js`, `js/zuerich-walk-mesh.js`): the official survey's exact polygons for **Trottoir** and **Verkehrsinsel** (amtliche Vermessung, Bodenbedeckung, © Kanton Zürich via geodienste.ch) instead of a 25 m distance rule. Each one is a **paved slab raised 0.18 m over the terrain** (the road's own 0.06 m lift plus a **0.12 m kerb**) with a kerb-stone edge distinct from the paving; the road surface is not trimmed, so the slab simply sits over it. Gaps in the survey polygon — crossings, driveways — stay at road level; there is no separate ramp rule yet (that is #1578). The car's existing kerb-step behaviour (`vehicle.js`, `js/zuerich-drive.js`) carries it up onto a sidewalk without a new physics rule. Fetched frame-wide into a sidecar (`pipeline/av_walks.py`) and clipped into the tile data (`tools/tile-walks.mjs`); **without the sidecar fetched, every tile is unchanged** (the code ships before the data does, as with the street trees above). **Squares win over sidewalks** (#2680, `pipeline/walks_clip_squares.py`): after both patches, each tile's walks are cut by the rings of its own squares (holes respected, pieces under 0.5 m² dropped), so a square stays level with its own paving and no kerb runs across it; walk overlap with squares went from 21 % of the square area to under 0.01 %. Run it after `tile-walks.mjs` and `tile-squares.mjs` (it only ever removes walk area, so it is safe to repeat).
- **Squares** (#1719, `pipeline/squares_osm.py`, `js/zuerich-squares.js`, `js/zuerich-square-mesh.js`): OSM `place=square`,
  `highway=pedestrian` areas (and pedestrian multipolygon relations) and `area:highway=pedestrian|footway` — paved only
  (a gravel/grass square stays the #1555 park ground), not a bridge, tunnel, covered or indoor area, not a traffic
  island or a carriageway `area:highway`. Fetched once from Overpass (272 squares over the frame: 174 pedestrian areas,
  59 `area:highway`, 45 `place=square`; 160 slabs, 65 asphalt, 47 sett) and clipped into 96 tiles (321 parts, 190 outline
  and inner-ribbon roads hidden). Of the four named squares in the issue, **Helvetiaplatz**, **Paradeplatz** and
  **Bellevueplatz** have an OSM area and are drawn; **Kreuzplatz** is mapped as a `highway=pedestrian` multipolygon
  relation and is drawn too. Drawn **flush with the street** — paving at the road's own ground plus 0.04 m, under the
  road ribbon's 0.06 m — on a 4 m world-aligned lattice so it follows a slope, with a 0.15 m kerb-stone band only along
  the outline beside a drivable street (#1634's sidewalks are not raised to meet it yet, a follow-up once that lands
  everywhere). The outline ribbon and any pedestrian/footway/path ribbon lying wholly inside a square are no longer
  drawn; a street crossing a square still is. Re-run both commands below after every `tile-world.mjs` run.
- **Paved ground** (#1494, `js/zuerich-pavement.js`): until real OSM areas come (#1488) the ground is grey cobble wherever a vertex lies within 25 m of a building footprint or a road centreline (darker when wet), grass only further away (river banks, bigger green), forest floor as before.
- **Parks and squares** (#1555, `tests/fixtures/poc-zuerich/parks.json`, `js/zuerich-parks.js`): the OSM `leisure=park`, public
  `leisure=garden` and `place=square` areas of the slice. Their ground is a lawn, gravel or pavement (the `surface`
  tag; parks default to lawn, squares to pavement) and wins over the 25 m pavement rule. The **Lindenhof** is drawn as
  gravel, as it is, although OSM tags it `unhewn_cobblestone`. Trees: a park's mapped `natural=tree` nodes where it has
  any (the Lindenhof's 55 limes), else a scatter one per 14 m cell at most, 2.5 m off paths, 2 m off road edges and 3 m
  off walls; paved squares get only their mapped trees. Broadleaf trees with crowns of leaf cards
  (#2847, *Foliage* above). They cast **no real-time
  shadow**; a soft blob on the ground, turned to the slope, stands in for it. All park trees of a tile are three instanced
  meshes (blobs, trunks, crowns), three draw calls, and a fourth with the fine crowns near the camera. `__poc.parkTreeShadows(true)` switches the real shadows back on (a
  measuring hook). 88 park polygons, 880 trees (671 mapped, 209 scattered). Built from the same cut as the world
  (`pipeline/parks_osm.py`, the game's worlds are not touched):

  ```bash
  python pipeline/parks_osm.py --pbf cut.osm.pbf --world tests/fixtures/poc-zuerich/world.json \
    --out tests/fixtures/poc-zuerich/parks.json
  ```

  `cut.osm.pbf` is the region's own cut (`osm_cut.cut` over the frame plus 1 km, as `osm.py world` makes it).
- **Railway tracks** (#1553, `js/zuerich-rail.js` pure, `js/zuerich-rail-mesh.js` meshes): the track field behind the
  Hauptbahnhof and every other `railway=rail` track of the slice that runs in the open. `world.json` has 385 `rail`
  polylines (one per OSM track, two of them exact copies) and 2 `railBridges`; 273 are drawn (21.3 km), 110 left out as
  underground (17.7 km). Four kinds of mesh: one **ballast bed** for all tracks (marching triangles over the distance to the
  nearest track on a 2 m grid, so parallel tracks and switches share one surface and nothing overlaps), **sleepers** as
  instanced boxes (about 38 000), the two **rails** per track merged, and **slabs** under the stretches
  that ride above the ground (the spans over the Sihl, the two rail bridges). Colours are the game's `TEX.rail`.
  - **Seat:** the terrain under the centreline every 2 m, as the upper envelope smoothed over 6 m along the track
    network (the 4 m height data steps at platform edges; a rail laid on it sample by sample waves). Tracks that meet
    have one height where they meet. Over water the track runs level from bank to bank. On a rail bridge it follows the
    measured deck profile, as in the game, and a ground track that meets the bridge leaves it at 4 % at most.
  - **Underground rule** (#1590). The OSM data carries no `tunnel` or `layer` for rail (the pipeline drops them), so the
    tunnels of swissTLM3D say which tracks run underground: a polyline is left out as a whole when half or more of its
    samples run along a rail tube of `data/tunnels.json` (`tunnelRail`, `undergroundShare`). No hand-picked ids, and no
    guessing from what lies on top of a track any more (the #1553 heuristic: road crossings, cover by houses or water,
    short links). The tiler needs `--tunnels`; the tiles committed before #1590 are filtered again by the mesh builder
    when they load, so they stop drawing a track over a tunnel. Samples of a drawn track inside a house get no sleepers
    or rails.
  - **Cost** (PR#1560): the bed is drawn in 250 m chunks, sleepers and rails in 100 m chunks (at most 125 draw calls,
    fewer in view), so the renderer skips what is out of view. A chunk more than 120 m from the camera is drawn in a far
    version (a sleeper is its top face, a rail its head). The near version's sides thin out through the dither from 60 m and
    are gone at 120 m (#1784, `sideShare`), so the swap does not show: seen from the air, a swapped chunk used to turn the
    tracks ahead darker 100 m at a time. Sleepers fade into the ballast from 180 m and are not drawn beyond 300 m. The rails are not metallic: the pipeline marches a screen-space reflection ray for every metallic
    pixel, which was the biggest single cost. The tracks are drawn before the ground, top down, so a pixel of the field
    is shaded once.
  - **Not drivable.** Nothing in the drive world changes; the car drives through the rails. The ground under the
    tracks is paved, not grass.
  - **Known gaps:** the tracks of the Museumstrasse ramp cross the surface tracks west of the hall on one level; at
    Stadelhofen the height data puts neighbouring tracks at different heights; no piers under the Sihl spans; no
    catenary, platforms or signals.
  - **Buildings under a rail-bridge deck** (#1788, `js/zuerich-under-deck.js`): a building with 2 or more bridge-track
    samples inside its footprint (the Im Viadukt arches, the Markthalle; 45 in the frame) is drawn flat up to the
    deck's underside instead of its own roof. The surface model measures the deck there, not the arch roofs beneath
    it, which used to give them gable roofs the rails ran through. Applied in `cutWorld`; the checked-in tiles were
    patched once with `tools/under-deck-tiles.mjs` (the full world is not in this repo), and `far.json` keeps its old
    boxes until the next regeneration.
- Terrain, roads with lamps, water, trees and gable or flat roofs as in Sisseln. Nineteen landmarks as 3D models (see Landmarks).
- **Roof colours per building** (`js/zuerich-roof-colours.js`, `roofStyle(building, gwrRow)`): the colour the aerial bake measured in the photo comes first (#1630) — `pc` in the building's record, taken as it is (no id hash shifts it: the variation is real now) but times `PHOTO_GAIN` 0.8 (the bake has already scaled its OKLab chroma by 1.8, because the winter photo is grey-brown), because the scene's light lifts a roof by a bit under a factor of two. `pm` names the family of a flat roof (`gravel` → gravel, `green` → green, `tiles` → clay, `metal` → sheet metal), otherwise the colour itself does, as for a mapped one; and a photo roof weathers only half as much as a palette roof, because the photo shows its soot and moss already. Next comes an OSM roof colour (`rc` in `world.json`, from `roof:colour` / `roof:material`; its hue is kept, loudness and brightness capped). Otherwise the GWR year picks the mix for a pitched roof: before 1900 nearly all weathered clay (6 % slate and grey), 1900–1949 clay with 15 % slate, Eternit and sheet metal, from 1950 about half grey (Eternit, sheet metal). Red is one clay tone among several (#1785): about a quarter of the pitched roofs are an aged red-brown, the rest of the clay is brown, greyed by soot, mossy or a dark engobed tile. Churches (GWR class 1272) get copper green in a third of the cases, other public buildings from before 1950 in a tenth. A roof drawn flat is never tile-coloured (#1785): gravel in a near neutral grey, bitumen, sheet metal and green roofs in every year band (an eighth green before 1950, a sixth to 1979, a third after 1980), even though a flat roof from before 1950 is often a pitched one whose shape OSM does not name. A stable hash of the building id picks the tone and shifts it a little lighter, darker, warmer or cooler, so a house keeps its roof and neighbours differ. The colour rides on the roof vertices (`roofTint`: linear rgb, and how weathered), so all roofs are still one mesh and one draw call; the roof material adds the tile grain and slow patches of soot and moss. The palette is darker than it reads on screen: the scene's light lifts a roof by about a factor of two.
- **Gable roofs sit on the footprint** (#1494, `js/zuerich-roof.js`): the ridge runs along the long axis of the fitted rectangle, the footprint is cut there and each half is one slope (`eaves + rise · (1 − |v| / halfWidth)`, `v` across the ridge). The walls under it rise to the roof line with a vertex on the ridge, so gable ends are closed wall and nothing overhangs. Window rows stop at the eaves.
- **Baked roof meshes** (#1661, `js/zuerich-roof-mesh.js`): a building may carry its real roof as a mesh in its tile, `rm = { n: [dx, dz, h, ...], t: [i, j, k, ...], w: [[edge, i, ...], ...] }`. `n`: the mesh's own nodes as integers in decimetres, `dx`/`dz` from `ring[0]`, `h` above the eaves. An index under `ring.length` is that ring vertex at the eaves, any other is node `index − ring.length`. `w` (optional): per wall that rises to the roof (a gable) the stored ring edge and the indices of its top from the edge's start to its end; all other walls stay level at the eaves. Every triangle is drawn facing up whatever its winding; a bad index throws with the building id. Beside it: `rr`, the roof's rise above the eaves in metres (the facts panel and `far.json`'s box top take it from there), and `rs: "sb3d"`, the source marker. The mesh joins the existing `village`/`industrial` roof batch — no UVs, no new material; a meshed roof is never named `flat`, so it takes the pitched colour palette. A building without `rm` is drawn as before; nothing changes on screen until the bake (#1661 part 3) writes the key. `__poc.state().roofShapes` counts the meshed roofs per roof name, `.roofMeshGap` the largest gap between a mesh's base and its walls' tops (0 with none drawn).

## The car

The car drives with the game's handling, not the Sisseln arcade controller. `js/zuerich-drive.js` is a copy of the
drive branch of `stepCar` (`game.js:6110`) and the wall response of `collide()` (`game.js:6109`), both at commit
`cb3bb187`. It imports the game's pure helpers (`vehicle.js`, `world.js`) and reads `drive` from `bulldog.js`. The car
is the bulldog's collision capsule (`r` 1.0 m, `hl` 1.75 m along the heading, circles spaced as in `bus.js`
`capsuleOffsets`) against building and water rings: per ring only the deepest circle pushes, the velocity response is the
game's (1.25 bounce, speed loss by impact and mass), and `wallYaw` (gain 1, clamp 0.05 rad per push) turns the car along
the wall so a shallow hit glides on instead of sticking. On bridges the water does not count. The crash sound and damage
of a hit are not ported. The body mesh tilts as at the end of `stepCar`
(`js/zuerich-body.js`, `bodypitch.js`): the nose follows the ground slope (`atan(slope) * 0.8`, samples 2 m ahead and
behind, a deck edge or kerb sample is left out), the body rolls to the cross slope of the ground (`CROSS_REACH` 1 m
aside; a kerb sample is left out like the pitch's, 0 in the air, #1864) -- eased in with the speed, full from
`ROLL_EASE_SPEED` 1 m/s on, so a car just put down with <kbd>R</kbd> stands upright -- and with the sideways slip (`-vs * 0.01`), and
tips with the vertical speed in the air. The game has no brake dive or squat, so the PoC has none either. Only the body mesh tilts,
collision and camera stay on the chassis. The
chase and near cameras are ported from `stepCamera` (`game.js:6183`, same commit), without the obstacle pull-in.
Left out: wreck, tipping, water sinking, autopilot, network, damage, SURP turbo.

## Horizon (#1657)

Beyond the frame the world no longer ends in haze: a ring of real terrain surrounds the tiles — the **Uetliberg with the Albis chain**, the **Zürichberg**, the **Pfannenstiel** and the **Lindenberg**, drawn from swissALTI3D with OSM land-use colouring (forest, water flat at its level, the far towns as a flat grey-brown) — and behind it the **Alps** stand on the horizon as up to three ridge curtains of true 3D points from Copernicus GLO-30, tinted rock above 1800 m and snow above 2400 m a.s.l. It is not drivable: the car stays clamped to the frame.

- **`data/horizon.zhr`** (format `ZHR1`, `js/zuerich-horizon-data.js`; built by `pipeline/horizon_ring.py`, at most 1 MB) holds two height bands — 50 m over the frame plus 6 km, its hole the frame and its rim copied from `coarse.zth` so the ring joins the frame's coarse terrain without a step, and 200 m out to the 25 km square around the centre — plus the ridge points every 0.125° of azimuth, each layer a ridge at least 1° lower and 5 km nearer than the one above it. The page fetches the file **after the first rendered frame**: the loading overlay never waits for it, and when it is missing (a 404, an old deploy) the page runs on with one console warning and the frame edge keeps today's haze. `?nohorizon=1` skips the fetch.
- **Draw.** One material, three meshes (two bands, one curtain set), drawn backdrop-style like the game's `#593` horizon: every vertex is scaled towards the camera — a uniform fifth within 28.5 km, beyond that tapering so the farthest ridge lands at 5700 m inside the 6000 m far plane — and sunk behind the earth's curvature. The fragment's depth is written into a 1e-7 window behind every world fragment, strictly increasing with the true distance, so **the world always covers the ring** and a nearer ridge covers a farther one from anywhere in the frame (the sky stays behind the ring's smallest depth). The ring carries **its own haze** — 0.15 where the preset's scene fog reaches half, tending to 0.97 far out (the maintainer's variant C of 2026-12-25: the plan's 0.5 plus a valley term hid the hills) — and the night presets darken it by the preset's ambient factor. The hills' own light also falls with the preset's `sunIntensity` (they glowed green at midnight). The scene fog (`TIME_PRESETS`' `fogDensity`) was thinned to about 0.55 of its first value on 2026-12-27 (owner): the frame's far terrain vanished in it while the ring behind stayed clear, so its hilltops seemed to float; a page test pins the values.
- **Seam.** The tiles on the frame boundary hang **25 m skirts** on their frame edges (`frameEdgeSkirts`, never shallower than their own), so a grazing view along the edge shows no sky between the frame and the ring; inner tiles build exactly the geometry they did before.
- **Hooks.** `__poc.horizon()` → `{ loaded, visible, bands: [band triangles], ridges, tris, ms, bytes }`; `__poc.horizon(false)` hides the whole group and `__poc.horizonPart('curtains', false)` one mesh (debug only, the GPU checks' negative controls). The GPU checks live in `tests/test_poc_webgpu_zuerich_shots.py`: the Uetliberg ridge over the rooftops from the Quaibrücke, the Alps' edge against the sky from Uto Kulm, the near Albis covering the curtains, no gap from the air over each frame corner, the **Limmatquai fps within 5 % of `?nohorizon=1`** (the number is printed by that check once `horizon.zhr` is built), and the drive up the Uetliberg. They skip until `data/horizon.zhr` exists.
- **Build** (agent-jobs; ~2000 swissALTI3D tiles are downloaded and discarded one stripe at a time, several GB of transfer, no disk growth):

  ```bash
  python pipeline/horizon_ring.py --index poc/webgpu-zuerich/data/index.json \
      --coarse poc/webgpu-zuerich/data/coarse.zth --extract cache/osm/switzerland-latest.osm.pbf \
      --cache cache --out poc/webgpu-zuerich/data/horizon.zhr
  ```

  The ring is static: whenever the frame moves again (#1775 or later), `horizon.zhr` must be rebuilt — its hole is the frame.
- **Uetliberg.** The road up, `Uetlibergstrasse` from **Ringlikon**, has been inside the streamed tiles since #1775; the car drives it to the summit **parking**, where the OSM road ends — 400 m below **Uto Kulm**, the last stretch is pedestrian as on the real hill. The observation tower, Uto Kulm and the Swisscom transmitter mast as swissBUILDINGS3D landmark models are inspected in this issue's follow-up on the maintainer's machine (the pipeline runner has no agent-jobs access for the GLB exports).

## Sources and licences

- Demo code: <https://github.com/mrdoob/slop-newyork>, MIT, © Mr.doob (see `LICENSE`), via `poc/webgpu-sisseln/`.
- three.js 0.187.0 from jsDelivr via the import map (MIT).
- Map data, including the tram rails, lines and stops: © OpenStreetMap contributors, ODbL.
- Tram timetable (`data/tram-timetable.json`): opentransportdata.swiss, GTFS feed 20261219, [terms of use](https://opentransportdata.swiss/en/terms-of-use/).
- Terrain and building heights: swissALTI3D, swissSURFACE3D, swissTLM3D © swisstopo, Open Government Data.
- Horizon heights and the Alps ridges: swissALTI3D © swisstopo and Copernicus DEM GLO-30 (c) DLR e.V. 2010-2014,
  (c) Airbus Defence and Space GmbH 2014-2018, provided under COPERNICUS by the European Union and ESA (adapted data);
  land-use classes from OpenStreetMap.
- Landmark models (`assets/landmarks/`): swissBUILDINGS3D 3.0 © swisstopo, Open Government Data, free use with attribution
  (see `CREDITS.md`).
- Construction years and categories: Gebäude- und Wohnungsregister, GWR © BFS, Open Data.
- Street trees: Stadt Zürich Open Data (Baumkataster, Bauminventar), CC0. The leaf pictures of the crowns are drawn in code (`js/zuerich-foliage.js`, own work).
- Ground detail layers (`assets/ground/`, #2446): derived from PBR sets of ambientCG (Lennart Demes), CC0 1.0, one entry per file in `assets/ground/LICENSE.md`.
- Sidewalks and traffic islands: Amtliche Vermessung, Bodenbedeckung © Kanton Zürich, via geodienste.ch, Freie Nutzung (OGD).
- Street lamps: Öffentliche Beleuchtung der Stadt Zürich (`ewz_brennstelle_p`), Stadt Zürich Open Data, CC0.
- Free-standing roofs (`data/open-roofs.json`, #2853): outlines © OpenStreetMap contributors, ODbL; heights from swissSURFACE3D and swissALTI3D © swisstopo.
- Facade photos: Mapillary contributors, CC BY-SA 4.0, one entry per crop in `facades/LICENSE.md`. The crops stay
  under CC BY-SA 4.0 and are not covered by the game's licence.
- Car: `assets/bulldog.glb`, see `CREDITS.md`.
- Traffic cars (#2787): the car models (bodies, wheels, paint) are adapted from the demo's (`poc/webgpu/js/cars.js`, `vehicles.js`, MIT, Mr.doob), without its taxi and police cars and without any brand mark; no third-party model file; the follow model and the instancing idea are adapted from the demo as well (`poc/webgpu/js/traffic.js`); the lanes are © OpenStreetMap contributors, ODbL.

## Tests

- Grass (#2846): `tests/poc-zuerich-grass.test.mjs` (the green map from material, slope, parks, meadows, squares and rails, its soft edges, the same bytes in steps, the blob shade, the field's window: nearest first, only the column that comes in, empty until filled, refresh; the layers of both profiles, the tuft's winding, the lattice, the link switch).
- `node --test tests/poc-zuerich-*.test.mjs`: facade rules (era, category, bay fitting, the storey layout, photo or procedural), the ground storey's layout (shops of whole bays, door and panes, the house door; #1572), facade params (parsing, validation, bay fitting, the street wall's bays, the Shift+F cycle), the flight (keys, take-off, terrain floor, slice bounds), the recording's file name,
  start pose, the spot table, the car body angles, the German GWR names, the map transform, the engine input, the building facts, the gable roof maths, the roof colours (one style per id, the mix on the slice, the OSM roof colour first), the pavement rule, the ported drive step, the drive world helpers, the bridges, the untagged crossings (#1545), the water bed, a drive across every Limmat road bridge and the Rathausbrücke, the building plan (derived houses, wall sets per facade mode, the wall meshes' vertex buffers), the patrol's route, autopilot and checks, and the drawn terrain against `heightAt` (#1541), the parks (parsing, ground under a point, the slice cut, #1555), and the railway tracks on the real polylines (underground rule, seat, sleepers, rails, bed, slabs; #1553), and the street trees (the sidecar fetch with the tile, the record data, the shape, the budget, the park dedupe, the instanced meshes; #1900), the Uetliberg road inside the frame, the ZHR1 format round-trip and sampling, the horizon's geometry, haze, depth window and colours, the rim against `coarse.zth` (once `horizon.zhr` is built) and the frame-boundary skirts (#1657), and the street lamps (the frame transform, the post/hanging classification against roads and buildings, the per-tile cut across a tile edge, the posts/heads/wires meshes and the procedural fallback; #1903).
- Free-standing roofs (#2853): `tests/poc-zuerich-open-roofs.test.mjs` (area, samples, the bounding rectangle, the inset ring, the height rule, the posts' places, what is left out and why, the tile of a roof, the lamps under a roof), `tests/poc-zuerich-open-roof-shape.test.mjs` (top, underside and edge, the winding, the hole, the posts as obstacles, the Herter look), `tests/poc-zuerich-open-roof-mesh.test.mjs` (one mesh and one material per tile, built in steps), `tests/poc-zuerich-open-roofs-data.test.mjs` (the committed file: the four Bellevue roofs, every roof in its tile, no post in a hole) and `pipeline/tests/test_roofs_osm.py` (kind, underground, the measured height, the raw row).
- Landmarks: `tests/poc-zuerich-landmarks.test.mjs` (which buildings a model replaces, wall, roof and helmet faces, duplicate triangles, wall panels, the openings per style, arcades, notched walls, the curtain wall flag, which models lie in the slice, the rest of an outline, the shared origin, the checked-in `replaces.json` against `world.json`) and two tests in `tests/test_poc_webgpu_zuerich.py` (the nineteen models load inside their `index.json` bounds, reach under the ground, their OSM buildings are not drawn; a model that fails to load leaves its building standing).
- `pipeline/tests/test_gwr_ch.py`: the canton download and the footprint join.
- `pipeline/tests/test_horizon_ring.py` (#1657): the two bands' layout over the frame, the 25 km disc, the rim against a synthetic coarse grid, water flattened per component, the land-use rasterisation order, the ridge layers' horizon and secondary rules, the ZHR1 encoder byte-identical to the JS one (`tests/fixtures/poc-zuerich/horizon-small.zhr`), the size budget and the Copernicus fallback.
- `pipeline/tests/test_parks_osm.py`: which areas are parks or squares and their ground, the Lindenhof as gravel, mapped trees over the scatter, the scatter off paths, roads and walls (#1555); `pipeline/tests/test_buildings.py` and `test_region.py`: generated worlds keep every building (#1620), `osm.py build` keeps the 30 m rule for hand-made regions.
- `tests/test_poc_webgpu_zuerich.py`: gate, WebGL2 path, world built, look, drive, camera, HUD, facade, spot, map, audio and debug keys, the car driving onto the Rudolf-Brun- and Münsterbrücke and across the Rathausbrücke from both banks, the Limmat above its bed, every wall mesh within WebGPU's vertex buffer limit, photo mode drawing the derived walls under the photo walls (#1572), the patrol's findings copied as text and kept across a reload, the patrol (it starts, drives and flags a floating house; P and Hin), the rail meshes with sleepers in the track field behind the Hauptbahnhof, and the horizon ring (#1657: a routed-in ZHR1 loads after the first frame, a hanging fetch never holds the overlay, a 404 leaves the car driving with one warning, the scene fog of every preset unchanged), and `window.__poc.tiles.lamps(id)` against every loaded tile's own `lamps` key (#1903).
  Run it in the **foreground** on the **GPU browser** (`PW_CDP_ENDPOINT`, further endpoints in `PW_CDP_FALLBACKS`); a software renderer (SwiftShader, llvmpipe) fails at once, always.
- **Shared page (#1763).** The page tests of `tests/test_poc_webgpu_zuerich.py` share one loaded page per backend (`tests/poc_shared_page.py`) instead of rebuilding the world per test: `window.__poc.reset()` puts the page back to a fresh load (car at the start pose, look, dialogs, maps, patrol, drive, flight, recording, PoC `localStorage` keys, counters, tiles beyond the load distance), and `window.__poc.stateFingerprint()` (`js/zuerich-poc-fingerprint.js`, node-tested) is compared with the one taken after the fresh load; any difference loads the page afresh and logs the field on stderr (`POC_SHARED_PAGE ... reload`; run with `-s`). Tests that check the loading itself or change what a reset cannot undo (routes, init scripts, a custom URL, a reload, screenshots) are marked `@fresh_page` and get a page of their own. Only one world is kept alive at a time (a second one slows every test, even frozen), so `collection_order` in the test file runs the shared-page tests together, WebGL2 first, then WebGPU, then the `@fresh_page` ones. A new test that leaves state the reset does not undo is not wrong: it costs a reload, named in the log; teach `reset()` to undo it.
- **Local-only GPU checks.** The fps checks (`test_fps_limmatquai_holds`, `test_fallback_buildings_distance_1km_keeps_fps`), the horizon checks of `tests/test_poc_webgpu_zuerich_shots.py` (#1657) and all WebGPU-backend tests are hardware-bound (real adapter, the GPU the baseline was measured on) and run only with `PW_GPU_LOCAL_CHECKS=1` (set in the local direnv, not on the CI runners); without it they skip and name the variable. `test_teleport_zoo_then_altstetten` is an expected failure until #1748 (GC pauses after a teleport): XFAIL or XPASS, never a red run.

Design: `docs/superpowers/specs/2026-12-07-webgpu-zuerich-poc-design.md`

## Trams (#2685)

Trams drive on the real lines, stop 20 s at each stop and are obstacles for the car. 30 runs (15 lines in both
directions) are in `data/tram-lines.json`, baked from OSM on 2026-12-26 (42 relations, 0 chain breaks).

- **Data:** `pipeline/tram_lines_osm.py` turns the OSM `route=tram` relations into `data/tram-lines.json` (`TRL1`: per line and
  direction the points in driving direction, the stops and the bridge/tunnel spans). Longest variant per direction, 500 m
  minimum in the frame. `python pipeline/tram_lines_osm.py --fetch --meta poc/webgpu-zuerich/data/meta.json --out poc/webgpu-zuerich/data/tram-lines.json`
  (one Overpass request); `--in FILE` reads a saved answer instead.
- **Time:** a tram's place is a pure function of line, weekday and Zürich wall time. With the timetable (#2723) every tram leaves
  its stops in the published minute: `data/tram-timetable.json` (`TTT1`, 134 kB, 12 kB gzipped) holds the VBZ trips (and Aargau
  Verkehr line 20) as patterns plus start minutes for four day types, Monday to Thursday, Friday, Saturday and Sunday, taken from
  the reference week of Monday 2027-01-11. After midnight the previous service day's late trips still run. Between two stops a tram
  drives the first cut's speed profile, stretched up to 1.5 times where there is time, and waits at the stop (20 s, down to 8 s);
  a departure falls inside its published minute, so it may slide up to 59 s. Short runs and depot runs show the part that lies on
  their own line; trips with fewer than two stops in a row on a line are left out. Public holidays run the plain weekday
  timetable, and special nights are not shown. Where lines share track, the baked `holds` in the timetable file keep two trams heading the same way at least 2 m apart: a tram waits a little longer at a stop, or queues up to 92 m short of it, until the track ahead is free, then runs the delay down again (spare standing time, a shorter stretch). On a Tuesday the median delay against the timetable is 0 s, p95 15 s and the worst 356 s (Sunday: 0 s, 0 s, 130 s). A tram's place is still a pure function of line, weekday and time. Left over (measured over a full day, step 1 s): a Tuesday keeps 10 short touches and a Sunday 1, mostly where two lines start at the same minute at the same spot near (-2700, 2200). Measure with `node poc/webgpu-zuerich/tools/tram-overlap.mjs --day 2 --step 1` (`--no-holds` shows the timetable without the holds). `?t=HH:MM` starts the clock there and lets it run
  on (the weekday moves on at midnight), `?day=1..7` sets the weekday (1 = Monday), `?trams=0` switches the trams off and loads
  neither tram file. **Fallback:** the page asks for the timetable only when `tram-lines.json` has a `"timetable"` key; without it
  (or with an unusable file) the trams run every 7.5 min between 05:30 and 00:30, as in the first cut, without a console error.
  A patrol or a scripted drive never sees trams (their findings must not depend on the time of day).
- **Timetable bake:** `pipeline/tram_timetable.py` cuts it from the Swiss GTFS (download by hand, ~140 MB, no access code, read
  streaming) and writes the `timetable` key into `tram-lines.json`, once per timetable year (the scheduled refresh is #684):
  `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 python pipeline/tram_timetable.py --gtfs gtfs_fp2027_20261219.zip --monday 2027-01-11 --lines poc/webgpu-zuerich/data/tram-lines.json --out poc/webgpu-zuerich/data/tram-timetable.json`.
  Then bake the holds that keep trams out of each other (#2765, about 3 min, writes a `holds` key per line into `tram-timetable.json`): `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 node poc/webgpu-zuerich/tools/tram-conflicts.mjs --write`. Re-cutting the timetable with `tram_timetable.py` drops the holds, so run it again afterwards.
  Re-baking `tram-lines.json` from OSM drops the key, so the trams run the fixed headway until the timetable is cut again.
  `tests/fixtures/zuerich-tram-gtfs.json` holds sampled departures and full departure boards read straight from the GTFS file;
  `tests/poc-zuerich-tram-timetable-data.test.mjs` checks the baked file against them.
- **Drawing:** the trams within 600 m of the car (or the flight camera), at most 32, one instanced mesh per module shape
  (`zuerich-trams.js`). Each module sits on the rail height: the road ground in the street. Near a bridge span (the OSM span
  plus 20 m) it follows the drawn deck, and what is not known there (a gap in the deck, a span without a deck, the abutment where the
  terrain falls to the river) is interpolated between the known heights, so the tram neither dives nor kinks at the span ends. A module
  in a tunnel span is not drawn.
- **Livery (#2766):** blue skirt, white band under the windows, blue over the windows and the windscreen, no logo, wordmark or
  coat of arms. The blue is chosen by what the page draws, not by the paint constant, because tone mapping shifts it: paint
  `#469abc` (`PAINT.blue`, `zuerich-tram-model.js`) comes out as `#1483c1` on a sunlit skirt at midday and `#003a7a` on the
  shaded side, the same on WebGL2 and WebGPU. Photos of the real cars (Wikimedia Commons) give `#1484c1` in the sun and
  `#043d6b` to `#014a73` in shade. The old paint `#2a74d8` came out as `#0034cd` (WebGL2) and `#2548de` (WebGPU), ultramarine.
- **Displays (#2766):** every tram shows its line number on the line's colour (dark digits on the light colours of 13 and 8)
  and its destination in amber LED letters: on the front, on both sides of the two heads and the two short modules, and the
  number alone on the tail. The destination is the stop the trip really ends at; a trip that runs on past the line's end in
  the frame shows the line's `to`. "Zürich, " is left out (`Zürich, Auzelg` reads `Auzelg`, `Zürich Flughafen, Fracht` reads
  `Flughafen, Fracht`). A display is 144 x 18 cells (`zuerich-tram-display.js`): short names in double width, longer ones in
  single width, the longest on two lines; the 5 x 7 font is the shared `busdisplay.js`, which already has ä, ö and ü. All
  displays are **one** instanced mesh of quads (10 per tram, `zuerich-tram-displays.js`) reading one atlas texture
  (144 x 2304 texels, a row per line and destination, written when it is first shown), so a line or a destination more costs
  neither geometry nor a draw call. Measured at the Bahnhofquai with 20 trams in view (GPU browser, 1920 x 1080): 1069 draw
  calls against 1068 before and 400 triangles more on 3.75 million; the frame time did not move beyond the noise of the shared
  browser (WebGL2, 10 s means, main and branch alternating in one session: 65 to 114 ms before, 62 to 71 ms after).
- **Car:** the drawn modules are boxes (2.4 m wide) in the car's wall response, like the fountains. The tram is never pushed;
  a contact counts as one hit per 2 s, shown as a toast (`Kollision mit Tram (3)`).
- **Test hook:** `__poc.trams` = `{ visible, modules(), displays(), hits, timetable, freeze(seconds | null, day) }`; `timetable`
  is true when the real timetable drives the trams, `displays()` lists what every drawn tram shows (`{ tram, line, colour,
  destination }`). `__poc.tramPreview(pose, { display: { line, colour, destination } })` stands a straight tram for look shots.
- **Not in yet:** live delays, signals, braking for the car, overhead line, stop islands, rails on bridge decks.

## Not in the PoC

No real roof shapes (swissBUILDINGS3D, LoD2) except on the nineteen landmarks, no Zürich 3D mesh, no traffic, pedestrians, horn and crash sounds,
races, i18n, release or hub card. Zürich is not a game region. The Sisseln and New York PoCs are unchanged.

## Jump directory (J, #1538)

`J` opens a searchable directory (German UI, keyboard first: type, arrows, Enter jumps, Esc closes): the spots, nine landmarks
(OSM buildings looked up by address, `js/zuerich-jump.js` `LANDMARKS`), the railway stations (below) and **one row per named street**.
Search is case- and umlaut-insensitive and matches word starts (`lim` finds `Limmatquai`). A jump uses the map's beam: the nearest
drivable road point, facing the house.

**House numbers are a second step (#1569).** Enter on a street opens the street's numbers from the buildings' `st`/`addr` (ranges such as `3–5`
and lists such as `34,36` expanded), naturally sorted (2, 2a, 4 ... 10), with `Strasse (Mitte)` first for the street's midpoint. Type to
filter the numbers, arrows move through the grid, Enter jumps, Esc (or Backspace in the empty field) goes back to the street list.
`limmatquai 76` in the first step still shows only the street, and Enter jumps straight to Limmatquai 76 (a number the street does
not have opens the number step with it typed).

**Kreis and Quartier (#1569).** Every row shows `Kreis 1 · Lindenhof` (a street across several Quartiere lists all of them), found by
point-in-polygon in `tests/fixtures/poc-zuerich/districts.json`. The same districts filter every group and the number step: click or Tab into the Kreis
chips (Enter toggles, Esc returns to the field), or type a token: `k1`, `kreis 1`, `kreis1`, or a Quartier name (`lindenhof gasse`,
`muehlebach`). A Quartier name alone stays a search for a place of that name (`rathaus` is the landmark), and lists the Quartier
only when nothing is called so. Without `districts.json` the page has no Kreis/Quartier text and no chips.

`tests/fixtures/poc-zuerich/districts.json` comes from `pipeline/districts_osm.py` (run on `agent-jobs` on 2026-12-08): OSM `boundary=administrative`,
`admin_level=9` are the twelve Stadtkreise (`name` `Kreis N`; Kreis 1 `Altstadt` and Kreis 5 `Industriequartier` carry the number in
`alt_name`), `admin_level=10` the 34 Quartiere, each assigned to the Kreis it overlaps most. Polygons are in world metres, clipped to the
frame plus 100 m and simplified to 2 m (11 Kreise and 30 Quartiere reach the frame; they are part of `data/jump.json`, 2.4 MB):

```bash
osmium tags-filter cache/osm/switzerland-latest.osm.pbf r/boundary=administrative -o boundaries.osm.pbf
python pipeline/districts_osm.py --pbf boundaries.osm.pbf --meta tests/fixtures/poc-zuerich/meta.json --out tests/fixtures/poc-zuerich/districts.json
```

### Bahnhöfe (#1568)

The group **Bahnhöfe** lists every `railway=station` and `railway=halt` of the frame (S-Bahn, SZU, funicular stations such as the
Polybahn; no tram or bus stops, no `station=subway`), named as in OSM, with its kind (Bahnhof, Haltestelle, Standseilbahn) as the
second line. `tests/fixtures/poc-zuerich/stations.json` comes from `pipeline/stations_osm.py` (a cut of the Swiss extract, run on `agent-jobs` on 2026-12-08):

```bash
osmium extract -b 8.525,47.359,8.560,47.385 -s simple -o cut.osm.pbf cache/osm/switzerland-latest.osm.pbf
python pipeline/stations_osm.py --pbf cut.osm.pbf --meta tests/fixtures/poc-zuerich/meta.json --out tests/fixtures/poc-zuerich/stations.json
```

The frame holds 32 stations (of the 1,478 entries in `data/jump.json`, with Zürich Altstetten at its west end); in the Altstadt: Zürich Hauptbahnhof, Zürich Stadelhofen, Zürich Selnau, Zürich Enge, Central Polybahn and Polyterrasse ETH.
A station mapped several times under one name is merged to one entry (the station node wins over an area outline). Search matches
with and without the `Zürich ` prefix (`stadel`, `stadelhofen` and `zürich stadelhofen` all find Zürich Stadelhofen). The jump goes to
the nearest drivable road point, facing the station. Without `stations.json` the page simply has no Bahnhöfe group. `x`/`z` are world
metres (`x = E - origin.E`, `z = -(N - origin.N)`), so the file carries over to the tiled world (#1551) by re-running the script with its frame.
