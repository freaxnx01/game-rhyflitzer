# Altitude in metres above sea level — HUD and village signs (#539)

## Intent

The player wants to see how high they are: in the car, on foot, hovering, in the helicopter (F) and in the
steam loco. It is most fun when flying. They also want to know how high a village lies ("Sisseln, 302 m ü. M.").

Maintainer decisions (2026-10-29, in the issue):

- **Always visible** in the HUD (car, on foot, hovering, helicopter, steam loco).
- Shown is the height of the **vehicle / walker / helicopter**, not the ground under it.
- **Under the Hübel, shown honestly**, also when negative (hideout rooms at `BELOW_Y` −600 → about −316 m ü. M.).

## How it works today

- Game `y` is relative to a per-region zero. The pipeline subtracts `base` from every terrain sample and writes it into
  the `.mmh` header: `"base":284.0` in `data/terrain_hochrhein.mmh`, `"base":405.0` in `data/terrain_ehrendingen.mmh`
  (`pipeline/terrain.py:302`). The game already parses the header (`game.js:521`, `parseMMH`) and already reads
  `REAL.hdr.base` (`game.js:2724`, Swiss landmarks). **No pipeline or world-file change is needed.**
- `P.y` is the active body's height in every mode: the loco syncs it (`game.js:5256`, `syncTrainP`), the walker,
  hover and helicopter move `P` directly.
- The floating village names (`VILLAGE_SIGNS`, `game.js:2832`) already measure the terrain at each sign's anchor
  (`VILLAGE_SIGNS.ground`) to place the sprite. Their texture is `villageTex(t)` (`game.js:2833`).
- Number formatting follows the OS region via `numberLocale(lang, navLang)` (`loading.js:19`); `formatMetres` in
  `netrace.js:188` is the same pattern.
- Desktop HUD: the speedometer and the `#gear` plate stack (damage, gear, trip) in `#bl`. `#gear` hides at
  `max-width:900px` (`index.html:155`). Touch (`pointer:coarse`) shows `#speedplate` instead of the dial
  (`index.html:367-370`).

## Approaches

1. **Chosen: base from the `.mmh` header, pure `altitude.js` + HUD plate + a second line on the village signs.**
   Uses only data the game already has; works for every region with measured terrain, including generated worlds.
2. Base in the region config / world JSON — rejected: a second copy of a number the terrain file already carries,
   and it can drift from the terrain it belongs to.
3. Gemeinde altitude from OSM `ele` — rejected: not in the world file (pipeline change), many place nodes have no
   `ele`, and it would disagree with the in-game ground the player sees.

## Design

- `altitude.js` (pure): `altitudeAsl(y, base)` → whole metres (`Math.round(y + base)`), `null` when `base` is not a
  finite number. `formatAltitude(m, lang, navLang)` → the number grouped by the OS region (`1’234` in de-CH,
  `−316` with a real minus as Intl prints it).
- Strings: `altitude: (n) => \`${n} m a.s.l.\`` / `\`${n} m ü. M.\``, `altitudeLabel: 'Altitude'` / `'Höhe'`.
- HUD, desktop: a new `#altplate` plate in `#bl` **beside** `#gear` (not inside it, so a narrow window keeps it),
  `Altitude 302 m a.s.l.`; hidden under `pointer:coarse`.
- HUD, touch: a third line `#altline` in `#speedplate` under `km/h`.
- Both update in `hud()` from `P.y` and `REAL.hdr.base`, writing the DOM only when the text changes.
- No measured terrain (`REAL` null): both stay hidden — there is no honest absolute height to show.
- Village signs: `villageTex(t, alt)` draws the name and, under it, `302 m ü. M.` in a smaller font; the height is
  `altitudeAsl(VILLAGE_SIGNS.ground.get(t), REAL.hdr.base)`. A language switch rebuilds the sign textures
  (`relabelVillageSigns`, hooked into the existing `gg-langchange` listener at `game.js:8374`). Without measured
  terrain the sign stays one line.

## Non-goals

- No altitude in the J list, the minimap or the Navi.
- No pipeline change, no OSM `ele`.
- No altitude in the cable car cabin (`body.cableride` hides `#bl` and `#speedplate`, `index.html:358`).

## Left to the builder

- Exact plate styling (match `#tripplate`).
- Sign texture height: grow the canvas so the second line fits; keep the name's size unchanged.
