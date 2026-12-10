# No-car sign at the bus and bike crossing Stein–Bad Säckingen (#1740)

Follow-up to #1686 / PR#1735. Crossing B (`stein` in `rheinquerung.js`) is planned for bus, bike and
pedestrians only. Today only its info board (`crossingBoardB`, `strings.js:248` / `:1327`) says so.
The #1686 plan's Task 6 also asked for a decorative "Fahrverbot" road sign beside the crossing; it was
not built.

## Intent

A player driving up to crossing B in „Sisslerfeld morgen“ sees, at the kerb, the same kind of road sign
the game already uses on the Südspange: a red-ringed **Fahrverbot** disc with a white plate **„Bus, Velo
gestattet“** under it. One sign at each end of the crossing, facing the traffic that drives onto it.

## Goals

- One sign at the south end (where the south approach leaves the Stein road) and one at the north end
  (where the deck lands on the Bad Säckingen bank), each on the driver's right, facing oncoming traffic.
- Future mode only: built into `FUTURE.group`, so it appears and disappears with the future state.
- Placement is data (`signAt` on the `stein` entry of `CROSSINGS`) and pure maths (`crossingSigns(c)` in
  `rheinquerung.js`), unit-tested with `node --test`.

## Non-goals / anti-goals

- No enforcement: no collider, no penalty, cars still drive over it (like the Holzbrücke). A sign that
  stops the car would be a failure.
- No sign at crossing A (`sisseln`, `busOnly: false`).
- No new sign artwork set, no translated plate: in-world road signage is German (`game.js:1838-1839`).
- Today's world stays untouched: nothing goes into `signs`, `ERA.group` or `ROAD_SIGNS`.

## Approaches

1. **Reuse the Südspange sign pieces (chosen).** `signTextures()` (`game.js:1842`) already draws the red
   ring disc and white text plates; `roadSign()` (`game.js:1866`) builds pole + panels. Extract its group
   building into a small `signGroup()` helper and add a future-only builder that puts the group into
   `FUTURE.group`. One new plate texture (`busVelo`). Smallest change, matches the existing look.
2. **Call `fahrverbotSign()` as is.** Rejected: it adds to `signs`/`ERA.group`, registers in `ROAD_SIGNS`,
   and the `fahrverbot` kind is in `PRESENT_SIGN_KINDS` (`game.js:1865`) — it would be hidden exactly
   when the future is on. Its plate also says „Landwirtschaft, Notfall“.
3. **Paint the rule on a second info board.** Rejected: the issue asks for a road sign, and the board
   already carries the rule.

## Design

- `rheinquerung.js`: `stein` gains `signAt: [4, 1.5]` — metres in from each end along the line, metres
  out past the kerb (`hw`). New pure `crossingSigns(c)` returns `[]` unless `c.busOnly && c.signAt`,
  else two `{ x, z, rot }` (south, north). `rot` follows `roadSign`'s convention: the direction the face
  looks, `(cos rot, sin rot)`. Right of a heading `(vx, vz)` is `(-vz, vx)` (as in `crossingBoard`).
  - South: from `approaches[0][0]`, `u0` = unit along the south approach; position
    `start + u0*inset + (-u0z, u0x)*(hw+out)`, face looks `-u0`.
  - North: `u` = unit from `a` to `b`; southbound traffic heads `-u`, its right is `(uz, -ux)`; position
    `b + u*inset + (uz, -ux)*(hw+out)`, face looks `+u`.
- `game.js`: `signTextures()` gains `busVelo: plate(['Bus, Velo gestattet'], 512, 128)`. `roadSign()`'s
  pole/panel/position lines move into `signGroup(x, z, rot, build, panel)` returning the group;
  `roadSign()` uses it unchanged in behaviour. New `crossingNoCarSign({ x, z, rot })` builds the disc
  (0.9 m at y 2.1) and the plate (1.2 × 0.3 m at y 1.45) via `signGroup` and adds it to `FUTURE.group`.
  `futureCrossings()` calls it for every `crossingSigns(c)` result and records them in `CROSS.signs`.
  `__mm.futureCrossings()` reports `signs: CROSS.signs.length`.
- CHANGELOG entry under `[Unreleased]` / `Added`.

## Left to the builder

Exact plate font size and disc/plate heights may be tuned so the pole stays hidden (`poleTop`, #822) —
the disc is the main panel, as in `fahrverbotSign`.
