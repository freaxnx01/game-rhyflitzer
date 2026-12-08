# Choosing the helicopter (#798): design

## Intent

The maintainer asked (2026-11-09): „Wann können wir bei Heli SuperPuma, Gazelle, Rega-Heli auswählen?“ Today F takes
off in one generic yellow helicopter (`game.js:3785-3791`, flight model `heli.js`). This adds a **helicopter choice**
with four machines, each with its own look, size and flight feel, all driven by the one existing flight model:

| id | in-game name (en / de) | look-alike of | feel |
|---|---|---|---|
| `classic` | Rhy Heli / Rhy-Heli | today's yellow heli, unchanged | today's values (`HELI`) |
| `puma` | Rhy Transporter / Rhy-Transporter | Super Puma (AS332 / H215), Swiss Air Force transport | big, heavy, slow to react, wide rotor |
| `gazelle` | Rhy Dragonfly / Rhy-Libelle | Gazelle (SA 341/342), fenestron tail | small, quick, twitchy |
| `h145` | Rhy Rescue / Rhy-Retter | Airbus H145 in red/white air-rescue colours | middle, fast, steady |

Goals: pick a heli on desktop and phone, the pick persists (`mm.heli`), each type has its own model, size and feel,
credits in About. Non-goals: per-type rotor sound, a heli in multiplayer (still blocked, #1115), new controls (touch
flight is #1091), analytics for the heli pick. Anti-goals: any maker logo, the Rega logo or lettering, a Swiss Air
Force roundel or registration; a second flight model.

## Approaches

1. **Chosen: a "Helicopter" row in the car-selection screen** (under the armchair row), four buttons, the pick stored
   in its own key `mm.heli`. Pressing one previews that heli on the turntable. F stays a one-key take-off with the
   chosen heli. Changing it mid-flight goes through the pause menu's *Change vehicle*, like a car.
2. Rejected: a type chip "Air" in the garage gallery (#626). The gallery, turntable, stat bars, paint, multiplayer
   class filter and analytics are all keyed on `CHOICE.id` and car-shaped defs (`statBars` needs `drive.top/accel/grip`
   and `mass`, `carselect.js:39-48`; `selectVehicle` calls `setVehicle`, `game.js:6834-6841`). A heli tile would need
   its own photo path and would have to never become `CHOICE.id`.
3. Rejected: a picker when F is pressed. F is a single-key action in the hints (`hints.js:30`), the key bar and the
   touch menu; a dialog on every take-off adds friction for the common case (same heli as last time).

## Design

### `helis.js` (pure, unit-tested)

```js
export const HELI_IDS = ['classic', 'puma', 'gazelle', 'h145'];
export const DEFAULT_HELI = 'classic';
export const HELIS = { classic: { flight: {} }, puma: { flight: {...} }, gazelle: { flight: {...} }, h145: { flight: {...} } };
export function heliCfg(id)                      // { ...HELI, ...HELIS[id].flight }; unknown id throws
export function parseHeli(raw)                   // stored string → valid id, else DEFAULT_HELI
export function initialHeli(stored, search)      // ?heli=<id> wins for this load (like ?vehicle=, carselect.js:90-98)
```

Flight overrides (everything else stays `HELI`; values are game-scale, not real performance figures):

| key | classic | puma | gazelle | h145 |
|---|---|---|---|---|
| top / topNitro | 40 / 60 | 38 / 55 | 42 / 62 | 44 / 64 |
| accel / accelNitro | 20 / 30 | 13 / 20 | 26 / 36 | 22 / 32 |
| drag | 1.8 | 1.3 | 2.2 | 1.9 |
| yawRate | 1.2 | 0.85 | 1.6 | 1.3 |
| climb / climbAccel / climbDrag | 16 / 22 / 3.5 | 12 / 15 / 2.8 | 18 / 28 / 4 | 17 / 24 / 3.6 |
| pitchMax / rollMax / tiltRate | 0.24 / 0.28 / 5 | 0.16 / 0.2 / 3 | 0.3 / 0.36 / 7 | 0.24 / 0.3 / 5.5 |
| bobAmp / bobRate | 0.18 / 2.6 | 0.1 / 2.0 | 0.22 / 3.2 | 0.18 / 2.6 |
| rotorMargin | 8 | 10.5 | 7 | 7.5 |
| camDist / camH / camAhead / camUp | 16 / 6 / 8 / 2 | 22 / 7.5 / 10 / 2.5 | 13 / 5 / 6.5 / 1.6 | 15 / 5.5 / 7.5 / 2 |

Invariants (tested): every cfg has exactly `HELI`'s keys, all finite and > 0 where `HELI`'s are; `classic` equals
`HELI`; `climb / climbDrag <= assistStop` (the take-off assist still ends below its goal, `heli.js:8`); `rotorMargin`
covers each model's blade radius and tail (from `HELI_MESH` below); puma has the lowest accel and yawRate and the
largest rotorMargin, gazelle the highest accel and yawRate.

`heli.js` does not change: every function already takes `cfg` (`heli.js:39-110`). This keeps it clear of #1091, which
edits `heliInput`.

### `helimesh.js` (three.js, not unit-tested, like `locomesh.js`)

`buildHeli(id, glass)` returns `{ group, rotor, tail }`: nose +x, right +z, skid/wheel bottoms at y = 0, `rotor` the
main-rotor group (spun about y), `tail` the tail rotor or fenestron fan (spun about z), or `null` for classic. All
primitives, own builds (no downloaded model), every mesh `castShadow`, the cabin glass mesh carries
`userData.glass = true` and uses the shared `carMats.glass` (passed in) so `__mm.glass()` keeps working.

`HELI_MESH` (exported numbers, read by the `rotorMargin` test): `{ classic: { blade: 5.5, tailX: -7.85 }, puma: { blade:
7.8, tailX: -9.6 }, gazelle: { blade: 5.25, tailX: -6.3 }, h145: { blade: 5.5, tailX: -7.0 } }`.

- **classic:** today's code from `game.js:3789-3791` moved verbatim (2 blades, disc r 5.6, yellow `0xffc61a`).
- **puma:** olive-grey `0x4b5340`, ~15.5 m long: box cabin 8 × 2.2 × 2.0 with rounded nose, engine hump on the roof,
  tapering tail boom to a swept fin, **open tail rotor** (5 thin blades + disc r 1.5) on the right of the fin,
  **three-wheel gear** (nose wheel, two main wheels on side sponsons) instead of skids, 4 main blades, disc r 7.8.
- **gazelle:** blue `0x2f6a96` with a white belly, ~9.5 m long: large glass bubble cabin, slim boom, **fenestron**
  (a torus ring r 0.4 in the fin with a small fan disc), skids, 3 blades, disc r 5.25.
- **h145:** red `0xd8232a` with a white band and white tail boom `0xf2f2f2`, ~11.5 m long: rounded cabin, high boom,
  **fenestron** ring r 0.5, horizontal stabiliser with end plates, skids, 4 blades, disc r 5.5. No cross, no lettering.

Rotor discs follow #731: translucent `MeshBasicMaterial` 0xc8d8e8, opacity 0.13, `depthWrite: false`.

### Game glue (`game.js`, `index.html`, `strings.js`)

- `let HELI_ID = initialHeli(localStorage 'mm.heli', location.search)`; `saveHeli()` writes `mm.heli`.
- The `heli` group stays the scene object; `setHeli(id)` empties it, adds `buildHeli(id, carMats.glass).group`'s
  children, keeps `HELI_PARTS = { rotor, tail }`, sets `FLY.cfg = heliCfg(id)`. Called once at start-up and on a pick.
- Every `HELI` use in the flight glue becomes `FLY.cfg`: `stepFly` (`game.js:5717-5721`: `heliFloor`, the grid query
  radius, `stepHeli`, the ceiling, `heliBob`, `heliLoad`), `takeOff` (`heliStart`), `flyCamera` (`heliChaseFrom`,
  `heliChaseStep`). `rotor.rotation.y += dt * 24` becomes `HELI_PARTS.rotor`; `HELI_PARTS.tail.rotation.z += dt * 60`
  when present. A pick mid-flight keeps the flight state (x, y, v, vy, pitch, roll); only the cfg and mesh change.
- `window.__mm.fly()` gains `type: HELI_ID` and `cfg: { top, accel, yawRate, rotorMargin }`; new
  `window.__mm.heliParts()` → `{ id, meshes, tail: Boolean(HELI_PARTS.tail) }`.
- **Car-selection row** (`index.html` after `#cschairrow`): label `heliLabel` („Helikopter (F)“ / "Helicopter (F)"),
  the current heli's class line in `#csheliname`, `#cshelis` with four `button[data-heli]` (`aria-pressed`, text =
  in-game name). Grid 4 columns, 2 × 2 under 700 px, buttons ≥ 44 px high on phone. Hidden when `CARSEL.mp`.
- Pressing a heli button: `HELI_ID = id; saveHeli(); setHeli(id); CARSEL.showHeli = true; renderCarSel()`.
  `stepTurntable` shows `heli` instead of `car` while `CARSEL.showHeli`, framed at `d = max(VEH chase dist × 1.5,
  cfg.camDist)`; any car pick, ‹ › or paint press clears it. Closing the screen clears it and `heli.visible = FLY.on`.
- **Swap / cancel:** `CARSEL.swap` also stores `heli`; Back restores it (`restoreVehicleSwap`).
- Strings (en + de): `heliLabel`, `heli_<id>_name`, `heli_<id>_class`, `creditHelis`. The toast `heliOn` stays.
- **About → Credits → Models:** one `<small data-i18n="creditHelis">`: "Helicopters: own low-poly look-alikes of the
  Super Puma, Gazelle and H145 (no maker or operator markings); flight feel after mrdoob/slop-newyork (MIT)".
- `docs/07-brands-and-permissions.md` tracker: one row "Airbus Helicopters (Super Puma, Gazelle, H145 shapes); Rega
  red/white" → "Not asked — look-alike, no logos, generic names, decided 2026-12-08 (#798)".
- `CHANGELOG.md` `[Unreleased]` → Added: one dated entry.

## Testing

- `tests/helis.test.mjs` (node): the invariants above, `parseHeli`, `initialHeli`.
- `tests/test_heli_choice.py` (Playwright, foreground): the row shows four buttons; picking Gazelle persists across a
  reload (`mm.heli`) and `?heli=puma` wins for a load; F flies with the picked type (`__mm.fly().type`, its `cfg`);
  each type builds a different mesh count and the puma/gazelle/h145 have a tail fan; the Gazelle out-turns the Puma
  in `flySim` (larger heading change for the same held D); a pick mid-flight via pause → Change vehicle switches type
  and keeps the height; Back restores it; phone viewport (390 × 844, `de`): all four buttons visible and tappable;
  About credits contain `creditHelis`; existing `tests/test_heli.py` and `tests/test_carselect.py` still pass.

## Left to the builder

Exact primitive sizes and placements within the stated lengths and colours; CSS details of the row.
