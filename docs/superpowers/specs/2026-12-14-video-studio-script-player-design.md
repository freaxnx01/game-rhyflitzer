# Video studio: script player ("Drehbuch") — design

Issue: #2074 · Date: 2026-12-14 · Follow-ups: #2080 (plane, Venom, heli, train steps), #2081 (automatic camera cuts)

## Intent

When the user films a scene for YouTube today, they play it by hand and have to remember every key while recording.
The video studio plays a written scene step by step on its own and records it with the game sound. The user only
chooses a scene and presses **Record**. Music is added later in YouTube, not in the game.

## User decisions (final)

- An in-game **script player** ("Drehbuch") plays a scene by itself and can record it (game sound only).
- Scripts are **JSON files** that Claude writes from the user's spoken description. There is no in-game script
  editor. They live in `scenes/`, listed in a small registry `scenes/index.json`. One example scene ships with this
  issue (Bahnhof Sisseln → Plattform Sisslerfeld, see below).
- Entry point: a **"Video studio"** button in the **pause menu**. It opens a small dialog with the list of scenes,
  **Record** (plays and records), **Preview** (plays, no recording) and a way to close it. A stop button shows while
  a scene plays.
- While a scene plays, **all camera keys stay live** (C cycles the view, B looks back) and do **not** abort it.
  **Esc** or the stop button aborts. The HUD is hidden during playback (`body.hud-off`, like the camera path).
- German and English strings, Swiss spelling ("ss").
- Scope: script format, player, and these steps: start, drive to (car autopilot), camera switch, wait, look
  around, exit vehicle, enter vehicle, walk to, hover up/down on foot, record on/off. Flying (plane, Venom, heli)
  and the train are #2080. Automatic camera cuts are #2081. This issue leaves hooks for both and builds neither.

## Goals

- A scene plays the same way every time from one JSON file. It records with the existing recorder (`record.js` and
  `startRecord`/`stopRecord`, #749).
- A broken script fails **before** it starts, with a clear message (unknown step type, unknown field, value out of
  range, step not possible in that context, unknown place name).
- A stuck step cannot block a recording forever. Every step has a timeout. When a step fails, the scene ends and
  any recording the studio started is stopped and saved.
- The script logic is pure and unit-tested (`studio.js`). `game.js` only wires it in.
- It also runs under `__mm.stepped` / `__mm.tick`, and a test hook `__mm.studio` drives it.

## Non-goals

- Script editor, timeline UI, music, voice-over, titles.
- Flying, the train, Postauto follow (#2080). Camera cuts, cranes, dolly moves (#2081).
- Time of day: the game has no day/night clock. The sun is fixed (`sunlight.js` `SUN_OFFSET`), so a time setting
  is **not cheap** and is left out. An unknown `time` field is rejected like any other unknown field.
- Multiplayer: the button is hidden in a shared drive (`NET.session`).

## Script format

A script is one JSON object. Every field not listed here is an error, so a typo cannot pass silently.

```json
{
  "id": "sisseln-plattform",
  "title": { "de": "Vom Bahnhof Sisseln zur Plattform", "en": "From Bahnhof Sisseln to the Plattform" },
  "steps": [
    { "type": "start", "at": "Bahnhof Sisseln", "camera": "chase" },
    { "type": "wait", "secs": 2 },
    { "type": "record", "on": true },
    { "type": "driveTo", "to": "Plattform Sisslerfeld" },
    { "type": "camera", "view": "drone" },
    { "type": "wait", "secs": 2 },
    { "type": "exit" },
    { "type": "hover", "agl": 2 },
    { "type": "walkTo", "x": 314.3, "z": 423.9 },
    { "type": "hover", "agl": 6 },
    { "type": "lookAround", "deg": 360, "secs": 14 },
    { "type": "hover", "agl": 0 },
    { "type": "wait", "secs": 1.5 },
    { "type": "record", "on": false }
  ]
}
```

`id` matches `^[a-z0-9-]{1,40}$`. `title.de` and `title.en` are required (1–80 characters). There are 1–200
`steps`. Every step may set `timeout` (seconds, 1–600). It replaces the default timeout of that step type.

### Step types

The parser tracks the **context** (in the car, on foot, hovering) through the steps. A step that does not fit the
context it reaches is rejected at load time. Example: `exit` while already on foot, or `walkTo` in the car.

| type | fields | context | done when | default timeout |
|---|---|---|---|---|
| `start` | `at` (jump-list name) **or** `x`,`z` (±20000); optional `th` (rad), `vehicle` (id from `VEHICLES`), `camera` (view key) | step 0 only; leaves you in the car | one frame after placing | 5 s |
| `driveTo` | `to` (name) **or** `x`,`z` | car | the autopilot ends with `arrived` (any other end = error) | 300 s |
| `camera` | `view`: `chase` `near` `cockpit` `bumper` `drone` `side` | car | at once | – |
| `wait` | `secs` 0–120 | any | `secs` passed; in the car the brake is held | – (secs) |
| `lookAround` | `deg` −720…720, not 0 (positive = right); `secs` 1–120; \|deg\|/secs ≤ 80 | on foot or hovering | `secs` passed | secs + 5 s |
| `exit` | – | car → on foot | the brake is held until the speed is < 0.5 m/s, then `getOut()`; done once on foot | 10 s |
| `enter` | – | on foot, not hovering → car | the walker walks to the parked car; `getIn()` once within reach; done once in the car | 30 s |
| `walkTo` | `x`,`z`; optional `r` arrive radius 0.5–10 (default 1.5) | on foot or hovering | horizontal distance ≤ `r` | 60 s |
| `hover` | `agl` 0–100 (metres above the ground) | on foot or hovering | `agl` > 0: hover on, rise or sink to within 0.1 m. `agl` 0: sink to the ground, then hover off | 30 s |
| `record` | `on` true/false | any | at once (does nothing in Preview) | – |

Names (`at`, `to`) are looked up **exactly** against the jump list (`eraJumpEntries(JUMP_ENTRIES)`; for `driveTo`
against `destEntries()`) before playback starts. A name that is missing, for example a modern landmark in 1952,
is an error that names the step.

### Example scene coordinates (from the game's data)

| place | source | value |
|---|---|---|
| Bahnhof Sisseln (anchor) | `data/world_hochrhein.json` `anchors.landmarks.stationSisseln` | x 1940.5, z 539.0 |
| Bahnhof Sisseln (course point) | `courses.js:9` | x 1938.5, z 530.4 |
| Plattform Sisslerfeld, tower centre | `data/world_hochrhein.json` `anchors.landmarks.plattform`; `landmarks.js:35` `look` | x 304.8, z 427.1 |
| Plattform Sisslerfeld, J / drive spot | `landmarks.js:35` `jump`; `courses.js:11` | x 330.0, z 418.6 |
| hover point (this design) | 10 m from the tower centre toward the drive spot, outside the roof (roof circumradius ≈ 7 m, `plattform.js:21`) | x 314.3, z 423.9 |
| deck height | `plattform.js:20` `deck.y` = 5.735 m above the base | `agl` 6 (eye ≈ 7.7 m) |

The scene uses names for start and drive, so it follows the data if an anchor moves. Only the hover point is in
coordinates.

## Player behaviour

- **Pure core** (`studio.js`): `studioNext(run, world, dt)` gets a snapshot of the world for this frame (in car /
  on foot / hovering, position, heading, speed, height above ground, autopilot `on`/`last`, parked car, reach). It
  returns the new run state, a list of **actions** for game.js to carry out (`place`, `camera`, `auto`, `exit`,
  `enter`, `hover`, `record`), and the **inputs** for this frame: car inputs `{gas, brake, steer, blinker}` or null,
  and foot inputs `{fwd, side, turn, lift, nitro}` (same shape as `footInput`) or null. Step time comes from `dt`,
  never from the wall clock, so stepped mode works.
- **Input seams** (game.js): car: `autoInputs(dt)` returns the studio's car inputs when the autopilot is off and a
  scene runs. While the autopilot drives, the autopilot keeps the wheel. Foot: `stepOnFoot` uses
  `studioFootInput() || footInput(keys, touch)`.
- **Smoothness**: the only teleport is the `start` step, before recording starts. `walkTo` eases speed near the
  target. `hover` eases the climb rate near the target height (minimum 0.15 so it always arrives). `lookAround`
  follows a sine-eased yaw profile: it starts slowly and stops slowly. `wait` in the car holds the brake, so the car
  does not creep.
- **Frame hook**: in `frame(dt)`, `studioFrame(dt)` runs before the player step. That step is skipped while
  `CAMPATH.play` runs, so a scene does not start while a camera path flies. The studio pauses with the game, because
  the loop freezes in the pause menu and on a hidden tab, and the recorder pauses with the game too.
- **End**: after the last step, or on abort or error, the studio does all of this. It stops the autopilot
  (`stopAuto('reset')`), stops a recording **it** started (one the player started with § is left alone, like the
  camera path), puts the HUD back as it was, and hides the stop button. Playback ends with `last` set to `'done'`,
  `'aborted'` or `'error: <message>'`.
- **Refused to start** (toast, no state change): in a shared drive, in the plane, the heli or the train, during a
  delivery (`placeOnRoad` refuses there), while a camera path plays, or with a script that fails to parse or
  resolve.

## UI

- Pause menu: a new button `#pausestudio` "Video studio" / "Videostudio" after Settings (`pause.js`
  `PAUSE_BUTTONS`). It is hidden in a shared drive.
- Dialog `#studio`, `hidden role="dialog" aria-modal="true" aria-labelledby="studiotitle"`, built like `#abandon`.
  It opens over the pause and hides the pause panel. It has a title, a list of scenes (`#studiolist`, one radio
  button per scene, the title in the current language), the buttons `#studiorecord` (primary) and `#studiopreview`,
  and `#studioback` (back to the pause menu). Record or Preview closes the dialog and the pause, then starts the
  scene. The scenes are loaded with `fetch('scenes/index.json')` when the dialog opens. If that fails, the list says
  "No scenes found" / "Keine Szenen gefunden".
- `#studiostop`: a small fixed button, shown only while a scene plays. It is not hidden by `hud-off`. It is DOM, so
  it never shows in the video (the recorder captures only the canvas).
- HUD: during playback the body has the classes `hud-off` and `campath-play`, so the toast is hidden too, as in the
  camera path. This applies in Preview as well, so the preview looks like the video. Afterwards the HUD comes back
  as it was before.

## Key handling

- Dialog open: `studioDialogKey(e)` is placed in the keydown chain next to the other dialogs, **before**
  `pauseKey`. Esc goes back to the pause menu. Arrow keys move through the list and the buttons. Enter and Space keep
  the browser default.
- Scene playing: `studioKeyAction(code)` in `studio.js` decides for each key:
  - `Escape` → `'abort'`.
  - `KeyC`, `KeyB` → `'pass'`: the normal chain runs. Neither key is in `TAKE_OVER_KEYS` (`route.js:31`, checked:
    it holds W A S D, the arrow keys, Space, Ctrl, N and O), so the autopilot keeps driving.
  - Every other key → `'swallow'`, so no key can take over the wheel, open J or end the scene by accident.
  - keyup is not filtered, so a held B is released normally.

## Failure handling

| failure | effect |
|---|---|
| parse or validation error | refused before start. Toast with the first error. `__mm.studio.load` returns all errors |
| unknown place name | refused before start, the message names the step |
| autopilot ends `stuck` / `no-route` / `off-route` and cannot replan | scene ends `error: driveTo stuck` (etc.); the recording is stopped and saved |
| any step over its timeout | scene ends `error: <type> timeout` |
| `exit` finds no room (`getOut` toasts `footNoRoom`) | the step keeps trying until its timeout, then ends with an error |
| `enter` out of reach | `walkTo` to the parked car is part of the step, then the step's timeout applies |
| Esc / stop button | `aborted`; a recording the studio started is stopped and saved (the part so far is kept) |

## Hooks for #2080 / #2081 (not built)

- `studio.js` keeps the step types in one table `STEPS[type] = { fields, from, to, timeout }`. New step types (for
  example `fly`, `train`) add a row and a new context such as `plane` or `heli`. The parser and the step machine do
  not change shape.
- All camera actions go through one game.js function, `studioCamera(view)`. #2081 extends it for cuts and moves
  (for example a `cut` field on `camera`). This issue rejects that field.

## Testing

- **Unit** (`node --test tests/studio.test.mjs`): parse/validate (every error class), context tracking,
  `resolvePlaces`, `studioKeyAction`, and the step machine per type with a fake world (done conditions, inputs,
  easing bounds, timeouts, `record` ignored in Preview). The shipped example scene must parse with the real view list.
- **Playwright** (one file, `tests/test_studio.py`, GPU browser via `PW_CDP_ENDPOINT` as usual): the example
  scene in Preview under `__mm.stepped`. It checks that ticks advance the studio, then `__mm.studio.sim` runs the
  rest. Steps advance in order, the car arrives, and the walker ends on foot on the ground near the hover point. Also:
  C does not abort and the autopilot stays on. Esc aborts. Record mode starts and stops a recording
  (`__mm.recordState`). The pause button opens the dialog.

## Settled with the user (2026-12-14)

- **Hover "up to the deck"** means *beside* the tower at deck height. The walker does not fly onto the deck under
  the roof (walkway ceilings and `headBump`). Landing on the deck would be a follow-up.
- **lookAround** is foot-only in this issue. A pan in the car is a follow-up if wanted.
- **Time of day** is not a step: the game has no day/night clock.
