# Future mode, phase 2: the two planned Rhine crossings (#1686)

Phase 2 of „Sisslerfeld morgen" (#582, spec `2026-12-01-future-mode-design.md`). Two new Rhine crossings exist only
while `FUTURE.on`:

- **A — Rheinübergang Sisseln** (road bridge, cantonal Richtplan entry Nr. 66, Vororientierung). Drivable.
- **B — Rheinquerung Stein–Bad Säckingen** for bus, bike and foot (regional Sachplan Sisslerfeld 2024, Vororientierung).
  Signed "bus, bikes, pedestrians only", but cars can drive it (a "forbidden shortcut", like the Holzbrücke).

Normal mode stays unchanged: no road, tree, collider or terrain change outside the future switch.

## Sources and what they give

- Kanton Aargau / Metron, „Gesamtheitliche Betrachtung eines ÖV-Systems in Hochlage Sisslerfeld", 20.05.2026
  (the cable car's source, already credited). Section 2.2 lists both crossings; **Abbildung 4, „Zielbild Mobilität"
  (Regionaler Sachplan Sisslerfeld, 2024)** draws their positions: A as the Richtplan symbol running north from the
  Sisseln main road at the west edge of the village; B as a dashed "Kommunale Erschliessung ohne MIV" corridor from
  Stein-Nord north-northwest over the Rhine towards Bad Säckingen. Cost estimate for B: 11.2 Mio. CHF ± 40 %.
- GVK Raum Frick-Stein-Laufenburg: the concept report went into the authority consultation (Behördenvernehmlassung,
  press release 09.11.2026). **Its documents are not published**, so no alignment from it is available.
- Therefore both positions are **approximate**, read off a schematic map, and the game says so (board + About).

## Positions (game metres, x east, z south; probed against `data/world_hochrhein.json`)

| | south approach (on terrain) | deck a → b | north end |
|---|---|---|---|
| A | Hauptstrasse (1360, -152) → (1352, -300) | (1352, -300) → (1352, -700) | approach (1352, -700) → Schaffhauser Straße (1356, -873) |
| B | service road (-842, -312) → (-858, -480) | (-858, -480) → (-904, -808) | ends on the Rheinallee service road (≤ 3 m) |

LV95 of the deck centres: A ≈ E 2641133 / N 1267347, B ≈ E 2638901 / N 1267432 (`E = x + 2639781.35`, `N = 1266787.08 - z`).
Probe results: every polyline keeps ≥ 10 m from buildings; end points lie ≤ 4 m from an existing road;
A's Rhine water runs z -435..-647, B's z -511..-794. Terrain: A south 4.8 m (low meadow, water ≈ 5.5), north 11.1 m;
B south 15.4 m (terrace), north 4.3 m.

## Design

- **Pure module `rheinquerung.js`** (no DOM/three.js): `CROSSINGS` data (both crossings: id, approach polylines,
  deck end points, hw, clearance, `busOnly`), and `crossingDeck(c, env)` → a deck object with the **pontoon deck shape**
  (`a, b, len, ux, uz, hw, deckH, hNear, hFar, rampNear, rampFar, nBays, built: 1`). `hNear/hFar = env.ground(end)`,
  `deckH = max(hNear, hFar, water level at the deck middle + clear)`, `ramp = max(6, |deckH − h| / 0.06)`.
  So `pontoonHit` / `pontoonSurfaceAt` drive it unchanged — no new surface maths.
- **Surface hook:** `FUTURE.decks` (built at world build). `onBridge` checks them first **only while `FUTURE.on`**,
  returning `{ …pontoonHit, future: true }`. `surfaceGroundH` already maps `pontoon: true` to `pontoonSurfaceAt`.
- **Approaches** are ribbons draped on the terrain (`ribbon(…, onTerrain = true)`) in `FUTURE.group`; the car drives on the
  terrain itself. **No terrain cut, fill or embankment** — so none of the seam / buried-neighbour lessons of
  `bridge-crossing-learnings` can bite; the deck ends sit exactly on the ground they read.
- **Look:** modern concrete girder bridge modelled on `heroBridge`: deck strip (hFn = deck surface), grey girder,
  parapets, round piers every ~45 m down to the bed. All in `FUTURE.group` via `FUTURE_COLLECT`.
- **Colliders:** parapet OBBs per ~20 m, `bridge: true`, `y0` = lowest deck surface of that piece − 0.5, collected under
  `FUTURE_COLLECT` (off in today's world). A road under a ramp (Innermattstrasse under A) keeps its road: `bridgeAccepts`.
- **Trees:** both corridors pass bank woods. Trees (scatter and OSM woods) whose position lies within hw + 4 m of a
  crossing polyline go to a separate "present" list: their own small instanced mesh in `FUTURE.present` and their
  colliders tagged `present` (switched off while the future is on). Forest-edge walls are skipped inside the corridor
  while `FUTURE.on` (as `pontoonCorridor` does for pontoons). Today's woods look the same as before.
- **Signs:** one board at each south end, text keys `crossingBoardA` / `crossingBoardB` (EN/DE), naming the plan and
  "position approximate". B's board also carries the bus/bike/foot-only note. Built with `futureBoard`, generalised
  by a text-key parameter.
- **About:** `creditFutureMore` (EN + DE) gets one sentence on the crossings and their source.
- **Tour:** no new station. The tour's last station must stay the cable car (`endsOnArrival`), and both crossings are
  open for free driving during the tour anyway. Superseded by #1752 (spec
  `2026-12-10-future-tour-crossing-station-design.md`): crossing A is now a station before the cable car.
- **Debug:** `__mm.futureCrossings()` read-out (ids, deck ends, deckH, on); Ctrl+D "Crossings" list gets both decks.

## Phasing

One plan, two phases: **A** (module, hook, Sisseln bridge, trees, board, About) then **B** (data entry + board only,
reusing everything). B can ship as a second PR.

## Non-goals

The minimap does not draw the bridges. No bus line over B. No change to today's roads, `ROADS`, `OSM_BRIDGES`.
