# Hide the car gauges while a plane is flown (#2278)

Issue: #2278, split from #2133. **Landing note: #2133 (Venom flight HUD) lands after this issue.**
#2133 adds the new flight values for the Venom; this issue adds none.

## Goal

While the Super Cub or the Venom is boarded (`PLANE.on`), the HUD stops showing car-only readouts. On the ground in a
car they show again.

## Findings in the code

- The flag: `PLANE.on` (`game.js:914`), true for both kinds (`PLANE.kind` is `'cub'` or `'venom'`). `FLY.on` is the
  helicopter, `FOOT.on` is on foot; neither is touched here.
- The car-only readouts are in `#gear` (`index.html:790-795`):
  - `#gearplate` ("Gang x", `<b id="gearn">`), written in `hud()` from `gearAt(kmh, VEH.sound.gears)` (`game.js:10143`).
  - `#tripplate` (trip km and the total line `#odo`). `P.trip` only grows from the car's own velocity
    (`game.js:6570`) and the car stands parked while a plane is flown, so the plate would sit frozen.
- Stay visible (they already show plane values): `#speedo` and `#kmhplate` (the jet dial, `hudDial()` `game.js:10136`),
  `#dmgplate` (reads `PLANE.dmg` while flying, `showDamage()` `game.js:10101`), `#altplate`, `#planeplate`.
  The nitro row is already hidden in a plane (`showNitroRow()`, `game.js:1946`).
- Precedent: `body.cableride` toggled in `stepCable()` and hidden by one CSS rule (`index.html:450`, `game.js:1671`).
- `#gear` is already `display:none` at 900 px and below (`index.html:188`), so phones need nothing.
- `hudfade.js` fades `gearplate` / `tripplate` by opacity class; `display:none` wins over it, no change needed.

## Design

- `stepPlanePlate()` (`game.js:9071`, called every frame from `hud()`) also sets
  `document.body.classList.toggle('planeflight', PLANE.on)`.
- `index.html` gets one rule next to the cableride one:
  `body.planeflight :is(#gearplate,#tripplate){display:none}`.
- `#gear` keeps flex layout, so `#dmgplate` simply stays on its own.

## Assumptions

- **A1** [confirmed] Scope: "Split: hide first": this issue only hides the car-only HUD gauges (gear "Gang x" and any
  other car-only readouts) while a plane is flown, and shows them again in a car. No new flight values here (those are
  #2133).
- **A2** [confirmed] Which planes: both the Super Cub and the Venom hide the car gauges.
- **A3** [high] The flag is `PLANE.on`, toggled as a body class in the per-frame plane HUD step.
  Rejected: setting it in the board / leave functions. `game.js:9071` already runs every frame while flying and
  `stepCable()` (`game.js:1671`) does the same, so no exit path can leave it stuck.
- **A4** [confirmed] (2026-12-19: "Hide it too") Hidden car-only readouts: the gear plate and the trip plate (with its total line). Rejected: keeping the
  trip plate. `P.trip` only accumulates from the parked car's velocity (`game.js:6570`), so it would show a stale value.
- **A5** [med] The damage plate stays: it shows the plane's own damage (`game.js:10101`, `PLANE.on ? PLANE.dmg : P.dmg`).
- **A6** [med] The helicopter (`FLY.on`) and the train are not changed; the issue says planes only. The train
  reuses `#gearn` for "Dampf" (`game.js:10147`), which stays.

## Consequences

- On desktop the `#gear` stack shrinks to the damage plate while flying; the altitude plate next to it keeps its place.
- #2133 can put its Venom flight values into the space; it must not re-show `#gearplate` / `#tripplate`.
