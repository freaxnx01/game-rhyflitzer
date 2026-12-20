# Schupfart airfield on the map (#2267) Design

**Issue:** #2267, test feedback 2026-12-19: "auf der map den flugplatz/piste einzeichnen als landungshilfe".

## Decided (by the user)

- **D1** The runway strip and the airfield are shown **always**, on the minimap and on the big map, like a landmark. Not only while flying a plane or Venom.
- **D2** No runway numbers (07/25) as labels: they are painted nowhere and the airfield has a single runway. A plain label "Flugplatz Schupfart" / "Schupfart airfield" is wanted if cheap.

## Design

Geometry is already there: `plane.js` `RUNWAY = { a, b, width: 30 }` (world frame, x east, z south) and `STAND`. The map is drawn in `game.js`: `paintScene(g, cv)` paints the cached base layer (water, buildings, roads, bridges, rail, labels) through `mapCp`, `MX`, `MZ`, `MS`; `MAPBASE.ver++` forces a rebuild. Both the minimap and the big map blit that base layer, so one addition in `paintScene` covers both.

- A new pure module `airfieldmap.js` (no DOM, no three.js) returns the shapes in world metres: `airfieldShape(runway, stand, pad)` gives the strip rectangle (4 corners, from `a`, `b`, `width`) and the airfield outline (the strip grown by `pad` metres on every side, grown further to hold `STAND`), and `labelSpot(...)` gives where the label goes (beside the outline, not on the strip).
- `paintScene` draws, after the roads and bridges and before the text labels: the outline as a faint green fill with a thin light edge, then the strip as a light-grey (grass strip: pale green-white) polygon. The strip is never thinner than 3 map px at any zoom (`Math.max(3, width * MS * cv.z)`), so it stays visible on the 1x minimap.
- The label is drawn with the other names, in the same font; the text comes from `tr('airfieldName')` (de "Flugplatz Schupfart", en "Schupfart airfield"). The base layer is cached, so a language switch (`gg-langchange`) bumps `MAPBASE.ver`.
- Only when a world file is loaded (`L` set): in the hand layout the airfield does not exist and nothing is drawn.
- Not in scope: the 3D view (the runway mesh already exists in `planemesh.js`), a runway-heading label, a plane marker, any gameplay change.

## Assumptions

- **A1** [high] Drawn inside `paintScene`, so it lands in the cached base layer and costs nothing per frame. Rejected: drawing in `drawMap` each frame. `game.js:10233-10235` shows the base layer is blitted and only dynamic marks (route, pontoon, checkpoints) are drawn per frame; the airfield is static.
- **A2** [high] The 3D "plane view" part of the issue text needs no work: the strip is already modelled (`planemesh.js:11` imports `RUNWAY`, `STRIP`, `laneShades`). The map is what the feedback asked for.
- **A3** [med] Outline pad of 40 m around the strip, grown to include `STAND` (about 36 m from the strip axis, `plane.js:22`). Rejected: the real OSM aerodrome polygon, which is not in the repo data.
- **A4** [med] Colours: strip `#cfd8c0`, outline fill `rgba(120,170,100,.35)` with edge `rgba(220,235,200,.8)`: readable on the dark map ground `#1f2a22` and distinct from roads `#8d96a3`.
- **A5** [med] The label is a translated string `airfieldName`, not a baked name in `MAP_NAMES` (`game.js:10066`), because `MAP_NAMES` comes from the world file and the pipeline is out of scope.
- **A6** [low] The label is drawn on every zoom level (no zoom threshold), in the font of the village names.

## Consequences

- The Schupfart patch of the map now shows a light strip where only grass was shown; the label may touch a village name nearby on the 1x minimap.
- Each language switch rebuilds the map base layer once.
- `MAPBASE` rebuilds are unchanged otherwise (static content).

## Acceptance criteria

- The strip (from `RUNWAY.a` to `RUNWAY.b`, 30 m wide) and the airfield outline are painted on the minimap and the big map without flying.
- The strip stays at least 3 map px wide at every zoom.
- "Flugplatz Schupfart" / "Schupfart airfield" is shown in the active language and follows a language switch.
- No runway numbers.
- Nothing is drawn without a world file.
- Node tests for `airfieldmap.js` pass; existing map node tests stay green.
