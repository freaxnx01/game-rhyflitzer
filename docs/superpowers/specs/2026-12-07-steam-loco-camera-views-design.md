# More camera views for the steam loco — design (#501)

## Intent

Tester feedback on the steam loco (#462): in the car, C cycles six views; in the loco it only flips between
`chase` and `cab`. The tester wants the loco to feel as watchable as the car: a **drone**, a **chase** that
follows close, and a view **from high behind**. Holding B (#495, look back / show the loco from the front) must
work in every view.

## Today

- `game.js:6091` `trainCamera(dt, s, snap)`: `TRAIN.cam === 'cab'` puts the eye at `LOCO.cab` (`loco.js:13`,
  via `TRAIN.mesh.userData.cab`) looking 60 m ahead (`* s`); otherwise a fixed chase target 14 m behind, 5 m up,
  lerped at rate 4, looking 8 m ahead at +2 m. `s = -1` while B is held mirrors everything.
- `game.js:5245` `trainKey('camera')` toggles `TRAIN.cam` between `'chase'` and `'cab'` and toasts
  `camTrainChase` / `camTrainCab` (`strings.js:147-148`, `1111-1112`). `boardTrain` resets to `'chase'` (`game.js:5238`).
- `train.js:198` `TRAIN_KEYS.KeyC = 'camera'`; the keydown (`game.js:4486`) calls `trainKey(ta)` — no Shift.
- The car's drone (`game.js:6124-6126`) uses `droneSway(CAM.t)` and `DRONE` (`camera.js:4-10`) plus a lagging
  aim point `CAM.aim`; `nextView` (`camera.js:74`) wraps an index both ways; Shift+C steps backwards (#1182).
- `__mm.train().cam` exposes `TRAIN.cam` (`game.js:5685`); `tests/test_train.py:139` presses C once from chase and
  expects `'cab'`.

## Goals

- C in the loco cycles **chase → cab → near → high → drone → chase**; Shift+C goes backwards (like the car).
- Every view honours B (s = -1): the outside views swing in front of the loco looking back at it, the cab looks
  back over the tender (unchanged).
- The drone hovers and lags like the car's drone (same `droneSway`, `DRONE` rates).
- Toast names in en/de; help line for the train mentions Shift.

## Non-goals

- No side view, no bumper view for the loco (the issue lists drone, chase, high rear; side can be a follow-up).
- No obstacle pull-in (#777) for the loco cameras — the track runs in the open; ground clearance only.
- No change to the car's `CAM_VIEWS` or the car's `camView`.

## Anti-goals

- B breaking in a new view (the camera swinging through the loco or not mirroring).
- Changing `boardTrain`'s default (`'chase'`) or the meaning of `__mm.train().cam` (still a key string).

## Approaches

1. **Pure view table + target function in `camera.js` (chosen).** `TRAIN_VIEWS` (key, nameKey, offsets) and
   `trainViewTarget(pose, view, s, sway)` → `{ eye, at }`, unit-tested in `tests/camera.test.mjs`; `game.js`
   only lerps and aims. Matches how `sideTarget` (#1106) was done.
2. Extend the `if/else` in `trainCamera` with three more inline branches. Rejected: untestable without a browser,
   and `trainCamera` already mixes cab and chase in one function.
3. Reuse the car's `CAM_VIEWS`/`stepCamera` for the loco by feeding loco offsets as `VEH.camera`. Rejected:
   `stepCamera` is tied to `VEH`, OBB pull-in, ceilings and the car's eye views; the loco's 18.6 m length needs
   its own offsets.

## Design

`camera.js`:

```js
export const TRAIN_VIEWS = [
  { k: 'chase', nameKey: 'camTrainChase', back: 14, up: 5,  ahead: 8, aimUp: 2,   rate: 4 },
  { k: 'cab',   nameKey: 'camTrainCab',   eye: true },
  { k: 'near',  nameKey: 'camTrainNear',  back: 9,  up: 3,  ahead: 10, aimUp: 2.2, rate: 6 },
  { k: 'high',  nameKey: 'camTrainHigh',  back: 24, up: 16, ahead: 4, aimUp: 1,   rate: 3 },
  { k: 'drone', nameKey: 'camTrainDrone', back: 30, up: 20, ahead: 4, aimUp: 1,   rate: DRONE.rate, drone: true },
];
export function trainViewIndex(k)          // index of key k, 0 when unknown
export function trainViewTarget(pose, view, s, sway = { side: 0, up: 0 })
  // pose {x,y,z,th}; eye = pose - f*back*s + right*sway.side, y + up + sway.up; at = pose + f*ahead*s, y + aimUp
```

`back` is measured from the loco's origin (mid-length), so the chase eye stays where it is today (14 m back).

`game.js`:

- `cycleTrainCamera(dir)` steps `TRAIN.cam` through `TRAIN_VIEWS` with `nextView`, toasts the name.
- keydown: in the loco, `ta === 'camera'` calls `cycleTrainCamera(e.shiftKey ? -1 : 1)`; the `'camera'` branch
  leaves `trainKey`.
- `trainCamera(dt, s, snap)`: cab branch unchanged; otherwise take the view, add `droneSway(CAM.t)` for the
  drone (advancing `CAM.t`), clamp eye y to `groundH + 1.2`, snap on B change **and** on view change
  (`TRAIN.prevCam !== TRAIN.cam`), else lerp at `view.rate`; drone aims through the lagging `CAM.aim`
  (`DRONE.aimRate`), the rest look straight at `at`.

`strings.js`: `camTrainNear` 'chase near' / 'Verfolger nah', `camTrainHigh` 'high behind' / 'von hinten oben',
`camTrainDrone` 'drone' / 'Drohne'; `keyTrain` gets "C view (Shift: backwards)" / "C Ansicht (Shift: rückwärts)",
also the static fallback text at `index.html:624`.

## Testing

- Unit (`tests/camera.test.mjs`): table order/keys; `trainViewTarget` geometry for th = 0 and th = π/2; s = -1
  puts eye in front and at behind; sway shifts along the right vector, not along f (B does not flip it);
  `trainViewIndex` unknown → 0.
- Playwright (`tests/test_train.py`): C cycles the five keys and wraps; Shift+C goes back; in `high` the camera
  is > 10 m above the loco; with B held in `drone` the camera is in front of the loco (`ahead > 1`).

## Left to the builder

Exact offset numbers may be tuned in a visual check as long as the tests' inequalities hold.
