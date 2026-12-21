# Video studio: automatic camera cuts ("Regie") — design

Issue: #2081 · Date: 2026-12-14 · Depends on: #2074 (`studio.js`, script player; spec `2026-12-14-video-studio-script-player-design.md`). Independent of #2080 (it only reads the car context).

## Intent

A scene that drives for minutes with one camera is dull. With the director on, the game cuts between the existing
camera views by simple rules while the autopilot drives. The user switches it on per scene in the JSON. The user
can still take over with the camera keys.

## Decisions (made unattended, see the Assumptions in the issue)

- **Per scene, one top-level field**: `"director": true` (default `false`). It is a new top-level field of the
  #2074 script format. There is no `director` step and no per-step toggle.
- **Car only.** The director acts while the script context is `car` (the `camera` step is car-only in #2074). On
  foot, in the plane, the heli and the train it does nothing.
- **Cuts use the existing six car views** (`chase near cockpit bumper drone side`), through `studioCamera(view)`,
  the single camera entry point that #2074 built for this. A true free roadside camera (a static rig beside the
  road) is **not** built. The `side` view is the roadside shot.
- **Look back** reuses the `B` mechanism (`CAM.back`), not a new camera.

## Rules (priority order, first match wins)

Evaluated each frame in `directorNext`. All distances are metres.

| # | rule | result | default numbers |
|---|---|---|---|
| 0 | manual hold is running | no change at all | hold 6 s |
| 1 | the car just overtook a traffic car | **look back** for 2.5 s (view unchanged) | – |
| 2 | a landmark is within `landmarkR` and the car is moving closer to it | view `side` | 45 m |
| 3 | the route ahead is straight for `straightAhead` and speed ≥ `fastMps` | view `drone` | 250 m, 15 m/s |
| 4 | the car is inside a village | view `cockpit` | 120 m from a village centre |
| 5 | none of the above | view `chase` | – |

- **Anti-flicker.** After a cut, the next view cut waits at least `minHold` (4 s). Look back (rule 1) is not a view
  cut and ignores `minHold`. When the wanted view equals the current one, nothing happens.
- **Manual override.** `C` or `B` pressed by the user, or a scripted `camera` step, starts the manual hold (6 s).
  During it the director changes nothing, then it resumes from the user's current view with a fresh `minHold`.
  `Shift+C` counts as `C`.
- **Time** comes from `dt` (works under `__mm.stepped`). No wall clock.

## Inputs the rules need (world snapshot, built by game.js)

`world.director = { speed, x, z, landmarks: [{x,z}], villages: [{x,z}], straightAhead, overtook }`

- `landmarks`: `JUMP_ENTRIES` filtered to ones with `x`,`z` (the jump list, `game.js:5111`). Same list `start`/`driveTo`
  resolve names against.
- `villages`: `REGION.villages` (`{t,x,z}`, used at `game.js:5223`).
- `straightAhead`: how far the autopilot route ahead stays within a small total turn, measured from
  `AUTOP.st.route` and `AUTOP.st.s` (`game.js:5407`) with `turnAt` from `route.js:209`. `0` when the autopilot is off.
- `overtook`: true for one frame when a traffic car that was ahead of the player is now behind it. If the traffic
  list cannot be read cheaply, the field is always `false` and rule 1 never fires (see Assumptions A4).

## Pure module `director.js`

No DOM, no three.js, no import from `game.js`.

```js
export const DIRECTOR = { minHold: 4, manualHold: 6, backSecs: 2.5, landmarkR: 45, straightM: 250, maxTurnDeg: 12, fastMps: 15, villageR: 120 };
export const newDirector = () => ({ view: null, sinceCut: 99, hold: 0, back: 0, lastLmDist: Infinity });
export function holdDirector(d)                     // -> d with hold = manualHold, sinceCut = 0 (a manual camera happened)
export function straightAhead(route, s, opts)       // -> metres of route ahead that stays straight (pure, uses route.js turnAt)
export function directorNext(d, snap, dt)           // -> { d, view: string|null, back: boolean }
```

`view` is the view key to cut to this frame, or `null` for no cut. `back` says whether look-back is on this frame.

## Wiring in `studio.js` / `game.js`

- **Parser**: `parseScript` accepts top-level `director` (boolean). Anything else non-boolean is
  `script: director must be true or false`.
- **Step machine**: `studioNext` keeps `run.director`. When `script.director` and the context is `car`, it calls
  `directorNext(run.director, world.director, dt)` and turns a non-null `view` into the existing `camera` action
  and `back` into a new action `{ type: 'lookBack', on }`. A scripted `camera` step also calls `holdDirector`.
  The result of `directorNext` is ignored while a `camera` step is the current step.
- **Manual hold**: `studio.js` exports `studioManualCamera(run)` (returns the run with the hold started). game.js
  calls it from the keydown chain when `studioKeyAction(code)` returns `'pass'` for `KeyC` or `KeyB`.
- **Look back**: game.js sets `STUDIO.back` from the `lookBack` action. `stepCamera` reads
  `keys.KeyB || STUDIO.back` (`game.js:6885`).
- **End of scene**: the existing end path clears `STUDIO.back`, so no look-back is left on.

## Example scene

`scenes/sisseln-regie.json`: the #2074 example route (Bahnhof Sisseln to Plattform Sisslerfeld) with
`"director": true`, only the car part: `start`, `wait`, `record on`, `driveTo`, `wait`, `record off`. It is added to
`scenes/index.json` as "Sisseln → Plattform (Regie)" / "Sisseln → Plattform (director)".

## Non-goals

- Free camera rigs, cranes, dolly moves, a static roadside camera. Cuts between the six views only.
- Director on foot, in aircraft or the train.
- A director step in the script (turn it on and off mid-scene). A scene is either directed or not.
- A settings UI. Numbers are the `DIRECTOR` constants.

## Testing

- **Unit** (`node --test tests/director.test.mjs`): each rule alone, the priority order, `minHold` (no cut inside 4 s,
  a cut after), manual hold (nothing for 6 s, resume after), look back (2.5 s, not stacked by a second overtake),
  `straightAhead` on a straight and on a bent route, determinism for equal inputs.
- **Studio unit** (`tests/studio.test.mjs`): `director` parses; non-boolean is an error; with a fake world the
  `camera` action appears only when `director` is on and only in the `car` context; a `camera` step starts the hold.
- **Playwright** (`tests/test_studio.py`, GPU browser, foreground): the director example under `__mm.stepped` in
  Preview. At least one cut happens (`__mm.camView` changes); pressing `C` stops cuts for the hold; the scene still ends `done`.

## Assumptions

See the issue body. Short version: side view = roadside; thresholds are tuning numbers; overtake detection needs the
traffic car list and is the least certain rule.
