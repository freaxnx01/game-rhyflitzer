# Video studio: record a scene by playing it — design

Date: 2026-12-19 · Builds on: #2074 (`studio.js` script player, PR#2091) · Related: #2080 (flight/train steps, not built), #2081 (director cuts, not built), #2218 (9:16 recording), #2219 (load a scene file)

## Intent

The owner makes press videos and reels (heise, Reddit, Instagram). Filming by hand is hard: one take means driving, getting out, hovering, looking around and walking, with keys and mouse at once, and it takes several attempts. The studio today only plays scenes that Claude writes as JSON and ships with a deploy.

The owner wants to **play the route once, roughly and without hurry, and have the game turn it into a scene** that the autopilot then plays back smoothly and records. This is a tool for the owner, in the game, with no JSON and no deploy.

First example the owner gave: drive from Sisseln (or the Smiley roundabout) to the Plattform, get out, walk around, hover to see it from above, land, **walk up the tower's stair**, turn around at the top and enjoy the view. Further highlights: the Super Cub and the Venom, later the helicopter and the steam loco. It has to work with every vehicle and control scheme.

## Goals

- Record a scene by playing: one key sets a marker, everything else is detected.
- The scene plays back through the existing player (`parseScript`, `studioNext`), so the recorded result is validated like any scene.
- Works in the car, on foot, hovering, and — once #2080 exists — the planes, the helicopter and the train.
- Works on keyboard and touch (a visible marker button), since the game is played on phones too.
- Direct choice of a camera view while filming by hand and in scenes, without cycling through all views, and look-back as a scene step (see Camera and look-back).
- Own scenes persist in the browser and appear in the studio list beside the built-in ones.

## Non-goals and anti-goals

- **No input capture and no exact replay.** Recording keys and mouse and replaying them reproduces every wobble and drifts with the physics. It is exactly what makes a take not smooth.
- **No free-form stunts from raw input.** The base flight is the gentle autopilot (#2080). Stunts exist only as named, repeatable **manoeuvre steps** (see Manoeuvres). Slalom flying between buildings is out of scope.
- **No free-mouse look recording.** Looking around is a marker that produces a fixed, eased sweep.
- A scene editor with reordering, drag and drop or a timeline. Only the minimum in "Finishing".
- Loading a scene from a file (#2219), portrait output (#2218), director cuts (#2081): separate issues.
- Anti-goal: a recorder that needs the owner to remember a set of keys while playing. If recording is as hard as filming, the feature failed.

## Constraints

- Buildless vanilla JS, ES modules, no new dependencies. Pure rules in a module with no DOM, no three.js, unit-tested with `node --test` (the `studio.js` pattern).
- German and English strings (`strings.js`), `tr()`. Entries in `CHANGELOG.md`, German with an `en:` line.
- Hidden in multiplayer, like the studio (`pausestudio`).
- A recorded scene must pass `parseScript` with its limits (`STUDIO_LIMITS`: at most 200 steps, ids `a-z0-9-` up to 40 chars, a `de` and an `en` title of 1–80 chars, look speed at most 80°/s).
- Free keys: check **all** `*.js` files before choosing (a key counted free once collided in `pause.js`). Touch needs its own visible buttons.
- Recording a scene is a different thing from recording the video; the HUD is not hidden while recording a scene.

## Approaches

1. **Markers while playing (chosen).** The owner plays; a marker key stores place and state; context changes (get out, get in, hover on/off, boarding) are detected and stored on their own; a path toggle samples the position for stretches that need a real route, such as a stair. The recorder turns the event list into script steps. Light on the owner, reuses every existing step.
2. **Capture all inputs and replay them.** Rejected: not smooth, not reproducible, impossible to correct afterwards.
3. **Compose steps in a menu.** Rejected for now: most UI work, and it does not help where the owner struggled (key juggling while playing). Its list view returns in minimal form under "Finishing".

The owner chose approach 1. For planes the owner first chose a gentle autopilot, then asked for wing wiggles and loops during a flight; the resolution is **manoeuvre steps** on top of the gentle flight, not input capture.

## Design

### Recording

`Videostudio → New scene` closes the menus and starts a recording session. A small indicator shows that recording is on and how many steps there are so far. The owner plays normally.

Events and what each becomes:

| What happens | Becomes |
|---|---|
| Recording starts | `start` with the current place, heading, vehicle and camera view |
| Marker key, in the car | `driveTo` with x, z of the marker (the autopilot picks the road route) |
| Marker key, on foot or hovering | `walkTo` with x, z |
| Get out / get in (detected) | `exit` / `enter`; a `wait` of about 1 s is added after a get-out |
| Hover switched on, off, or height changed at a marker | `hover` with `agl` (rounded to metres) |
| Look marker | `lookAround` of 360° over a default of 12 s, edited under "Finishing" |
| Camera view changed (C, or the view wheel) | `camera` with the view, in the contexts where it is allowed |
| B held (look back) | `lookBack` with the held duration |
| Manoeuvre marker in a plane (wiggle, loop, roll) | `maneuver` with its kind (see Manoeuvres) |
| Path toggle on, on foot or hovering | `walkTo` steps sampled about every 3 m, thinned to stay within the step limit |
| Boarding / landing / leaving a plane, helicopter, train (once #2080 exists) | `board`, `land`, `exit`; markers while flying become `flyTo` / `heliTo` / `rideTo` with `agl` |
| Finishing | the recorder always adds `wait 2` after `start`, then `record on`, and `wait 1.5` then `record off` at the end, like the built-in example scene |

The mapping lives in one table keyed by context, so a new vehicle is a new row, not new logic.

### Rules for the recording session (the builder's open questions, decided)

- **Where it may start:** only in the car. `start` always leads into the car context (`STEPS.start.to`), so a recording begun on foot or hovering cannot be played back. Elsewhere the recorder toasts that the owner should get in a car first. With #2080 the start may also be at an airfield, followed by `board`.
- **Reachability is checked while recording.** A driving marker uses the same route planning as `driveTo` (`planRoute`); if there is no route, the marker is refused with a toast, so failures show up while recording and not in playback.
- **Hovering and walking:** `walkTo` is allowed in the hover context and keeps the hover height; `hover` and `walkTo` are already combined in the built-in scene (hover 2, walk, hover 6). Heights are changed with `hover` steps.
- **Interruptions:** opening the pause menu does not stop the recording. Each marker saves the draft to `localStorage`; after a reload or a closed tab the studio offers to continue or discard it. Joining multiplayer, or the studio's own refusal rules (`playStudio` already refuses with a net session), end the recording and keep the draft.
- **Deleting a step** in the finish dialog is checked with `parseScript` after the deletion; a deletion that leaves an invalid scene (for example deleting `exit` while `walkTo` remains) is refused with the parser's message.
- **List labels** are one short German/English line per step type from a table in `strings.js`, for example "Drive to Plattform Sisslerfeld", "Hover at 6 m".

### Finishing

On Finish, a dialog shows the recorded steps as a list with a name field and the look duration. The owner can delete a step and edit durations of `wait` and `lookAround`. The name becomes both the German and the English title and an id `my-<slug>` (so it can never collide with a built-in id). The scene is checked with `parseScript`; an invalid scene is reported with the first error and not saved.

### Storing and playing

- Saved scenes live in `localStorage` as a list of scene objects. The studio list shows built-in scenes first, then the owner's, with a delete action for the owner's.
- A scene played from the list goes through `studioPlay` with the script object, which already accepts a script object and validates it.
- Export: a button copies or downloads the scene's JSON so it can be committed later. Importing a file is #2219 and out of scope.

### What the replay can and cannot do

- Driving follows roads (autopilot); the marker is snapped like any `driveTo` target. The owner chooses stations, not the exact line.
- On foot, `walkTo` goes straight to the point. Anything that needs a route, such as the Plattform's helical stair, needs the path toggle.
- Flying is gentle and follows the markers' heights.

## Camera and look-back

- **Direct view choice, by hand and in scenes.** A short press of C still cycles. **Holding C opens a small view wheel** (a list of the current vehicle's views: six for the car, `PLANE_VIEWS`, `TRAIN_VIEWS`); releasing on an entry jumps straight to it. On touch it is a long press on the camera button. Digits are not used: `1`, `2`, `3` are taken in the plane, `5` to `0` by the radio, `1` by the hazard lights. The wheel is only shown while held, so it is not in the video when used briefly.
- **Look back** stays the held key `B`. A new step `lookBack { secs }` makes it work in scenes; the recorder writes it when B is held while recording. The action already exists in the director design (#2081); both must share it.

## Manoeuvres (needs #2080)

The flight model already has them as input rules: a pull past `pitchMax` from `vLoop` makes a loop (#1939), a bank key held `rollHoldS` makes a roll (#2224). A step `maneuver { kind }` with `wiggle`, `loop` or `roll` lets the flight controller inject exactly those inputs into the real flight model, so the result is repeatable and the controller can be tested closed-loop in node like the other #2080 controllers. It needs the plane to be fast and high enough; a scene with too little speed or height at that point ends with a clear error. A marker key in a plane picks the kind.

## Delivery order

Three independent parts, in this order:

1. **Camera and look-back:** the view wheel and the `lookBack` step. Useful at once for filming by hand, depends on nothing.
2. **Recorder and "my scenes"** for car, on foot and hover. Needs no new step types, except that the Plattform stair may need one (see Open for the builder).
3. **#2080** (flight and train steps) together with the manoeuvre steps; the recorder gains the rows for the new contexts. **#2081** (director cuts) stays independent.

## Open for the builder

- The marker, path and finish keys and the touch button layout, after checking every file.
- The exact path sampling and thinning, so the stair plays smoothly and stays within 200 steps.
- Whether the Plattform stair needs a dedicated step or the sampled path is enough. `walkTo` takes x and z only. **First task of the recorder: a spike** that walks the real stair with sampled `walkTo` points (`plattform.js`: `plattformWalk`, `stairTreads`) and shows whether the walker follows the height. If not, the recorder gains a step type and the second delivery part grows.
- The indicator's look and place; it must not appear in the recorded video.

## Testing

- Unit (`node --test`): the event-to-steps rules, one test per row of the table; the output of every example passes `parseScript`; the step limit and thinning; ids never collide with built-in ids.
- Closed loop: record a synthetic event list for the Sisseln → Plattform example and play it through `studioNext` with a fake world; it ends `done`.
- Browser (GPU browser, targeted file only): record a short scene by driving the game through its test hook, save, reload, find it in the list, play it in Preview.

## Assumptions (my calls, not the owner's)

- Own scenes are stored in the browser, not the repo.
- One name serves as German and English title.
- A 12 s default sweep for "look around".
- The view wheel on a held C (the owner chose it among three options); the manoeuvre kinds are wiggle, loop and roll.
- Recording starts in the car only; markers are refused when the autopilot has no route.
- The recorder ships before #2080 and gains the aircraft rows when #2080 lands.
