# Helicopter: fly sideways (Q / E) and look back (B) — design (#762)

Enriched headless (`/enrich --quick --headless --accept-low`), no human review before dispatch.

## Intent

The helicopter should slide sideways left and right **without turning its nose** (strafe), like a real
helicopter. Holding **B** should look back in the helicopter like it already does in the car, on foot and in
the train (#65, #408, #495).

## Today

- `heli.js:21` `heliInput`: W/S and ↑/↓ = `fwd`, A/D and ←/→ = `yaw`, Space/Shift = `lift`, N = nitro.
  `touch.l` / `touch.r` are read but no longer exist on the `touch` object (`game.js:4578` has `x, y, g, b, h`).
- `heli.js:70` `stepHeli` moves only along the nose: `x += cos(th) * v * dt`, `z += sin(th) * v * dt`.
  The right-hand vector for heading `th` is `(-sin th, cos th)` (same as `game.js:6194` `rx = -fz, rz = fx`).
- `game.js:6186` `stepCamera` computes `back` / `snap` / `s` from `keys.KeyB`, passes them to `trainCamera`,
  but calls `flyCamera(dt)` without them (`game.js:6194`); `flyCamera` (`game.js:6174`) always chases from behind.
- `controls.js:59` heli context has no `lookBack` entry and nothing on Q or E.
- Key map in flight: **Q** is used only in the train context (`controls.js:60`). **E** in flight still reaches
  `game.js:4571` `if (e.code === 'KeyE' && !FOOT.on && !TRAIN.on && contextAction())` — `contextAction`
  (`game.js:5190`) returns `board` / `timetable` / `advent` from `depotNear()` / `stopNear()` /
  `adventNear()` regardless of `FLY.on`, so E over a stop or depot vehicle would open a timetable or board.
  `pause.js` does not touch Q or E (only Escape/P/X/§ and menu navigation).
- Touch: in the heli, `#tStick` and `#tG` are hidden (`index.html:389`, "dedicated controls are a
  follow-up"); the stick never reaches `heliInput`. The phone has no flight controls today besides the menu.

## Goals

- Q held = strafe left, E held = strafe right, nose stays; works together with W/S, A/D, Space/Shift.
- Strafing has its own speed state with the same feel as forward flight: accelerate to a top speed, brake
  exponentially when released, snap to 0 below `rest`. The machine rolls into the slide.
- In flight, E never triggers the context action (board / timetable / advent).
- B held in flight: the chase camera swings to the front and looks back at/behind the helicopter; releasing B
  snaps back (snap on change, like the car and the train).
- Key bar / help: Q·E and B are listed for the heli context; help (F1) lists the strafe.

## Non-goals

- Touch flight controls (see Assumptions A4).
- Changing the forward flight model, yaw rate, climb or the existing chase camera feel.
- Any change to the car, foot or train controls.

## Approaches

1. **Q / E strafe (chosen).** Free in the heli context, next to WASD, the common game convention for
   sideways movement. Needs one guard so E does not trigger context actions in flight.
2. **A/D strafe, arrows yaw.** Splits WASD from the arrows. Rejected: changes muscle memory of every
   existing player, breaks the "same keys as the car" rule and `heliInput`'s tested contract.
3. **Modifier (hold Shift/Ctrl + A/D = strafe).** Rejected: Shift is already sink, Ctrl is the car's handbrake;
   a chord is clumsy for a held flight input.

Look-back: pass `s` / `snap` into `flyCamera` and turn the chase heading by π while B is held (pure
`heli.js` helper, unit-tested), rather than adding a second camera rig.

## Design

### `heli.js`

- New constants in `HELI`: `side: 15` (strafe top speed, m/s), `sideAccel: 20` (m/s²). Strafe brakes with the
  existing `drag` and `rest`.
- `heliInput` gets `side: axis(held(keys, ['KeyE']), held(keys, ['KeyQ']))` (right positive). The touch argument
  stays as is.
- State gains `u` (lateral speed, right positive). `heliStart` returns `u: 0`. `stepHeli` reads `s.u ?? 0`, so
  callers and tests that build a state without `u` keep working.
- New `stepSide(u, input, dt, cfg)`: no input → `u * max(0, 1 - drag*dt)`, snapped to 0 below `rest`; input →
  approach `input.side * cfg.side` at `cfg.sideAccel * dt`.
- Position: `x += (cos th * v - sin th * u) * dt`, `z += (sin th * v + cos th * u) * dt`.
- Roll target: `clamp(input.yaw + u / cfg.side, -1, 1) * cfg.rollMax` (leans into the slide, capped).
- `heliLoad` adds `0.1 * Math.abs(input.side ?? 0)` next to the `fwd` term (engine works harder when sliding).
- `heliChaseStep` is unchanged. New `chaseHeading(th, back)` returns `back ? th + Math.PI : th` (camera in
  front, looking back past the nose). New `heliChaseSnap(p, th, v, cfg)` returns a chase state whose offsets
  sit exactly on the goal for heading `th` and speed `|v|` (no easing), with `pos` / `look` filled like
  `heliChaseStep` — used on the frame B changes.

### `game.js`

- `stepFly`: pass `u: FLY.u`, store `FLY.u = s.u`; `P.vx`, `P.vz` include the lateral part
  (`P.vx = cos th * v - sin th * u`, `P.vz = sin th * v + cos th * u`).
- `FLY` gets `u: 0`; take-off (`game.js:5139`) sets `FLY.u = s.u`.
- `contextAction` returns `null` while `FLY.on` (covers the E key, the `#tE` button and the hints).
- `stepCamera` calls `flyCamera(dt, s, snap)`; `flyCamera` uses `th = chaseHeading(P.th, s < 0)` and, when
  `snap` and `FLY.cam` already exists, `FLY.cam = heliChaseSnap(P, th, FLY.v)` instead of easing.

### `controls.js`, `strings.js`, `index.html`

- Heli entries: `entry('strafe', ['KeyQ', 'KeyE'], { hold: true, label: 'keyHeliStrafe' })` and
  `entry('lookBack', ['KeyB'], { hold: true, label: 'keyLookBack' })`. Neither is `core` (the key bar stays
  WASD · Space · Shift · F · F1) and neither is a touch entry.
- `strings.js`: `keyHeliStrafe` en "helicopter: fly sideways, the nose stays (hold)", de "Helikopter: seitwärts
  fliegen, die Nase bleibt (halten)".
- Help (`index.html`, after the `keyHeli` row): `<kbd data-cmd="KeyQ">Q · E</kbd>` with `data-i18n="keyHeliStrafe"`.
- `CHANGELOG.md` `[Unreleased]` entry.

## Left to the builder

Exact wording placement in help, the test names, and whether the Playwright check sits in `tests/test_heli.py`.

## Assumptions

Accept-low policy: on — the [low] items below were not reviewed by a human before dispatch.

- **A1** [med] Strafe keys are Q (left) and E (right). Rejected: A/D strafe with arrows yaw, and a Shift/Ctrl
  modifier. `controls.js:59` has neither Q nor E in the heli context; Shift is sink, Ctrl the car handbrake.
- **A2** [high] E in flight must not run the context action: `contextAction` returns `null` while `FLY.on`.
  `game.js:4571` and `game.js:5190-5192` show E would otherwise board a depot vehicle or open a timetable while
  hovering over it.
- **A3** [med] Strafe top speed 15 m/s, accel 20 m/s², braking with the forward `drag`. Rejected: the full
  forward top speed of 40 m/s (`heli.js:6`) — a real helicopter slides much slower sideways than forward.
- **A4** [low] Touch strafing is **not** built here. `index.html:389` hides the stick and gas button in the
  heli; the phone has no yaw, forward or climb either, so a strafe button alone would be unusable. Proper heli
  touch controls belong to that "follow-up" as their own issue. Proposed mapping for it: stick y = forward/back,
  stick x = yaw, holding the H button turns stick x into strafe; ▲/▼ = climb/sink.
- **A5** [high] Look-back reuses the `s` / `snap` already computed in `stepCamera` (`game.js:6186`) and
  mirrors the chase heading by π, like `trainCamera` mirrors its offset with `s` (`game.js:6178-6181`).
- **A6** [med] Q·E and B in the heli are not `core`, so the desktop key bar is unchanged
  (`tests/controls.test.mjs:96-100` pins it); they appear in the help and in `entriesFor('heli')`.
- **A7** [high] The `HELI` constants test (`tests/heli.test.mjs:12`) and the `heliStart` test (line 43) are
  updated for the new `side` / `sideAccel` constants and the `u: 0` field — a deliberate contract change, not
  a test bent to pass.

## Consequences

- `P.vx` / `P.vz` now include sideways speed, so anything reading the player's velocity in flight (net pose,
  speed display, mirror) sees the slide too.
- The rotor sound gets slightly louder while strafing.
- E in flight now does nothing at all (previously it could board / open a timetable from the air).
- Discovery, not acted on: `heliInput` reads `touch.l` / `touch.r`, which no longer exist (`game.js:4578`); dead
  since the stick replaced the arrow buttons (#535).
