# Time travel: one way into 1952 and the future, and 1952 shows only Sisseln (#1969)

## Goal

Both time trips start the same way: from a single **Time travel / Zeitreise** item in the main menu. In 1952 every
building and hand-built landmark outside the Sisseln municipal boundary disappears. Terrain, the Rhine, the forest
and the old roads stay.

## Decisions

Confirmed by the user on 2026-12-12 (the last issue comment):

- [confirmed] "Ein Menüpunkt „Zeitreise“ im Hauptmenü, darin zwei Knöpfe: 1952 und Zukunft. 1952 startet direkt in Sisseln."
- [confirmed] "Ctrl+Y bleibt als Abkürzung, um mitten in der Fahrt zu wechseln."
- [confirmed] "1952 bleibt freies Fahren. Zurück in die Gegenwart geht es übers Pausenmenü (Esc → Menü) oder mit Ctrl+Y."
- [confirmed] (issue body, section 2) "Im 1952-Modus verschwinden ausserhalb der Gemeindegrenze von Sisseln alle Gebäude
  und alle von Hand gebauten Wahrzeichen. Gelände, Rhein, Wald und die alten Strassen bleiben."

## Today

- 1952 (#530): `toggleEra()` (`game.js:9772`) on <kbd>Ctrl</kbd>+<kbd>Y</kbd>. A building with `modern` (GWR, set by
  `pipeline/era_1952.py`) is built into `ERA.group` / `ERA.solids` under `ERA_COLLECT` (`game.js:2921`). These are
  hidden and switched off in 1952. The traced 1952 houses (`world.era.houses`, 28) are built into `ERA.past`.
- The future (#582): `#futurebtn` in the bar (`index.html:816`) calls `startRace('future')`, and `setFuture()`
  (`game.js:9790`) switches the layer.
- Back to the menu: `resetMode()` (`game.js:9202`) ends the future but leaves 1952 on.
- Hand-built landmarks outside the GWR flag: `siloTower` (LANDI-Turm, Eiken), `foodTruck`, `church` (Münster),
  `stationAt` (Stein, Sisseln), `plattformTower` (`game.js:2928-2940`), plus the swissBUILDINGS3D models
  (`CH_LM`, `game.js:2987`). The models are exempt from the GWR flag on purpose (`clearExempt`, `game.js:2916`).
- `world.boundaries` holds the Gemeinde lines (#48). Measured on `data/world_hochrhein.json`: five lines name
  Sisseln, they chain end to end into one ring of 131 points (2.52 km²), and `anchors.start` (1882.9, -292.2) lies
  inside it. Of 7439 buildings, 602 lie inside (552 of them `modern`) and 6837 lie outside (1570 `modern`).
  27 of the 28 traced houses lie inside. One building straddles the line.

## Design

### Sisseln area (pure)

- `world.js`: `villageRing(boundaries, name, tol = 1)` chains every line whose `names` include `name` into a closed
  ring. It uses the same `joinPiece` as `nationalBorder`. It returns `null` when the lines are missing or do not close.
  `outsideRing(ring, x, z)` is `!!ring && !inRing(ring, x, z)`.
- `timelayer.js`: `ERA_VILLAGE = 'Sisseln'`. `hideOutsideVillage(buildings, outside)` sets `modern = true` on each
  building whose rect centre is outside and returns the count. It mutates in memory the way `clearExempt` does, so
  the plates, the J list, the minimap and the colliders all follow the existing `modern` path.

### Building the world (`game.js`)

- `ERA_AREA = L && eraAvailable(WORLD) ? villageRing(L.boundaries, ERA_VILLAGE) : null`. `eraOut(x, z)` wraps
  `outsideRing`.
- Right after `clearExempt`: `counts.eraOutside = hideOutsideVillage(L.buildings, eraOut)`. A swissBUILDINGS3D
  building outside Sisseln becomes `modern` again, so the Stein churches go and the Fridolinskapelle stays.
- `CH_LM`: the rect collider (`game.js:2920`) is built under `ERA_COLLECT = eraOut(x, z)`. The glTF model is added
  to `ERA.group` instead of `scene` when its building or rect centre lies outside.
- Anchor landmarks: one helper, `eraBuild(x, z, build)`, sets `ERA_COLLECT = eraOut(x, z)` around the LANDI-Turm,
  the food truck, the Münster, both stations and the Plattform. Bridges stay (see A4). The landmarks that are
  already `modern` keep their path.
- While the outside flag drives a build, `push()` records the role in `ERA_OUT_ROLES`, so the fingerprint check
  knows which meshes may change.

### Time travel menu

- In the bar, `#futurebtn` becomes a group: `<div id="timegroup" role="group">` holds a label (`timeTravel`) and
  two buttons, `#erabtn` (`era1952`) and `#futurebtn` (`futureShort`). On a phone the group spans the full grid row.
- `MODE_BTN` gains `erabtn: 'era'`. `modeTextKey('era')` → `'eraIntro'`, so hover and focus explain the trip.
  `era` is not a start mode (`MODES` stays unchanged).
- `timeTravelShown(eraOk, futureOk)` (startscreen.js) decides what is visible: the group needs one of the two, and
  each button needs its own. Ehrendingen and the hand-traced world have neither.
- `#erabtn` → `startEra1952()`: `startRace('cruise')`, then `toggleEra()` if 1952 is off. The car starts at
  `START`, which lies in Sisseln.
- `resetMode()` first turns 1952 off (`if (ERA.on) toggleEra()`), so the main menu always returns to today.

### Fingerprint

The geometry digest ignores visibility. Moving buildings into `ERA.group` therefore changes the building-role keys
in all three Hochrhein variants. `point/` and `row/` may change only in `hochrhein-era`, where the colliders are off.
The re-record follows the #1943 pattern (old baselines kept, two passes, allowed key set from `roleDigestKeys` of
`ERA_OUT_ROLES`, plus the landmark model paths). `hand` and `ehrendingen` stay byte-identical.

## Acceptance criteria

- The main menu has one Time travel item with the buttons 1952 and Future (Zeitreise: 1952 / Zukunft). The future
  tour starts as before.
- 1952 starts free driving (cruise) in Sisseln with 1952 on. <kbd>Ctrl</kbd>+<kbd>Y</kbd> still switches both ways.
- Esc → Main menu from 1952 returns to today.
- In 1952 (from the menu or <kbd>Ctrl</kbd>+<kbd>Y</kbd>), every OSM building, swissBUILDINGS3D model and anchor
  landmark outside Sisseln is hidden and its collider is off. Buildings inside follow the GWR flag as before.
  Terrain, water, forest, roads and bridges are unchanged.
- Worlds without an era show no 1952 button. With neither layer, the group is hidden.
- The fingerprint is re-recorded, and only building-role and landmark keys changed (`point/`/`row/` only in era).

## Phases

1. **This issue's plan:** everything above.
2. **Later (no issue yet):**
   - The remaining hand-built structures outside Sisseln: the hideout tower in the Hübel (players inside), the
     Super Cub airfield, the rally hall, the ferris wheel, the crash yard and others. Audit each with `eraBuild`.
   - The J list and the viewpoints show in 1952 only what stands there.
   - The 2CV (#1968, open) as the 1952 car, once that issue lands.
   - The comment "Zukunftsteile auch ausserhalb der Tour" (the future in free driving and other modes). Its four
     open questions need the user's decision first.

## Assumptions

- **A1** [med] The menu item is a button group (label plus two buttons in the bar), not a Time travel button that
  opens a sub-row or dialog. Rejected: a second click and hidden buttons. `#futurebtn` keeps its id, so
  `tests/test_future_mode.py:88` still clicks it directly.
- **A2** [med] The future button reads "Future / Zukunft" inside the group. The tour's mode line (`modeFuture`,
  `strings.js:241`) keeps "Sisslerfeld tomorrow".
- **A3** [med] The boundary is strict: Bahnhof Sisseln (anchor `stationSisseln`, in Eiken per `landmarks.js`) lies
  outside and is hidden. So is the Plattform (Münchwilen).
- **A4** [med] Bridges (Holzbrücke, the old road bridges) count as roads, not landmarks, and stay. Hiding them
  would cut the old road network the issue keeps.
- **A5** [high] All 28 traced 1952 houses stay, including the one whose centre lies just outside the OSM line.
  They are Sisseln's houses by definition (`world.era.houses`).
- **A6** [high] The German bank (Bad Säckingen, Murg) is outside Sisseln and goes too: "alle Gebäude" ausserhalb.
- **A7** [high] Props, parking lots, rail and the Rhine-bed wrecks stay. The issue names only buildings and
  landmarks.
- **A8** [high] The village is a constant (`ERA_VILLAGE`) and the ring is built at runtime from
  `world.boundaries`. The world file stays unchanged. Rejected: writing a ring into the world file through the
  pipeline (9 MB data diff, and `era_1952.py` needs the GWR cache).
- **A9** [high] The main menu turns 1952 off from any mode, including a cruise where Ctrl+Y was pressed by hand.
- **A10** [high] #1968 is open, so the plan does not depend on it.
- **A11** [med] The comment on future parts outside the tour is out of scope for phase 1. It is listed in phase 2
  with its open questions.

## Consequences

- In 1952 the map is almost empty outside Sisseln. Roads, forest and fields remain.
- Leaving 1952 through the menu shows the "Today" toast briefly behind the menu.
- Building-role mesh keys change in all three Hochrhein fingerprint baselines, not only in `hochrhein-era`.
- More solids sit in `ERA.solids`, so the toggle switches about 5300 more colliders (a one-off loop).
