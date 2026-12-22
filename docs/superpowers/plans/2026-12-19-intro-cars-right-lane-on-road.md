# Intro: tour cars drive on the right and sit on the road (#2251) - Implementation Plan

**Goal:** the four car scenes of the Intro drive in the right-hand lane and sit on the road surface with its pitch.
**Spec:** `docs/superpowers/specs/2026-12-19-intro-cars-right-lane-on-road-design.md`
**Architecture:** lane offset baked into `data/attract-hochrhein.json` (verified by a node test against the world file); height and pitch snapped at runtime by a pure helper `snapToGround` in `attract.js`, applied in `game.js` to ground vehicles only.

## Global constraints

- Buildless game: no new files outside `tests/`, no package changes. Edit `game.js` surgically; match its style.
- TDD: the failing test first, never edit a test to make it pass. Run node tests with `node --test tests/<file>`.
- Run only the affected Playwright test (`tests/test_attract.py`, the car scene tests), on the GPU browser via `PW_CDP_ENDPOINT`, never the full suite.
- Never edit coordinates by hand beyond the values below; they come from the world file (offset = road width / 4 to the right of the heading).
- Yaw, speed, dt, camera follow rules and all other scenes stay as they are.

### Task 1: pure helper `snapToGround` (test first)

**Files:** `attract.js`, `tests/attract.test.mjs`

- [ ] Add tests to `tests/attract.test.mjs` (import `snapToGround`, `ATTRACT_ON_ROAD` from `../attract.js`):

```js
test('snapToGround_FlatGround_SnapsYAndLevelsPitch', () => {
  const p = snapToGround({ x: 5, y: 13, z: 7, yaw: 0, pitch: 0.3 }, () => 10.8);
  assert.equal(p.y, 10.8);
  assert.equal(p.pitch, 0);
});

test('snapToGround_RisingAlongHeading_NoseUpByTheBodyRule', () => {
  // 0.1 m rise per metre along +x, heading east (yaw 0)
  const p = snapToGround({ x: 0, y: 5, z: 0, yaw: 0, pitch: 0 }, (x) => 10 + 0.1 * x);
  assert.ok(Math.abs(p.y - 10) < 1e-9);
  assert.ok(Math.abs(p.pitch - Math.atan(0.1) * 0.8) < 1e-9);
});

test('snapToGround_KerbStepOverOneMetreAhead_IgnoredLikeThePlayerCar', () => {
  const p = snapToGround({ x: 0, y: 5, z: 0, yaw: 0, pitch: 0 }, (x) => (x > 1 ? 14 : 10));
  assert.equal(p.y, 10);
  assert.equal(p.pitch, 0);
});

test('snapToGround_PassesTheAuthoredYAsTheDeckHintAndTheSnappedYForTheNeighbours', () => {
  const hints = [];
  snapToGround({ x: 0, y: 11.8, z: 0, yaw: 0, pitch: 0 }, (x, z, y) => { hints.push(y); return 11; });
  assert.equal(hints[0], 11.8);
  assert.deepEqual(hints.slice(1), [11, 11]);
});

test('ATTRACT_ON_ROAD_ExactlyTheFourCarKinds', () => {
  assert.deepEqual([...ATTRACT_ON_ROAD].sort(), ['car', 'duck', 'postauto', 'sportscar']);
});
```

- [ ] Run `node --test tests/attract.test.mjs`: the five new tests fail (no export).
- [ ] In `attract.js` add `import { BODY_PITCH, bodySlope } from './bodypitch.js';` at the top and, after `ATTRACT_TIMING`:

```js
// #2251: the vehicle kinds that drive on the road: their pose is snapped to the ground, the authored y is only the hint that picks a bridge deck
export const ATTRACT_ON_ROAD = new Set(['car', 'sportscar', 'duck', 'postauto']);

// pose = { x, y, z, yaw, pitch } (radians) -> the same pose standing on groundAt, nose along the slope as the player car (game.js stepCar: 0.8 x atan(slope))
export function snapToGround(pose, groundAt) {
  const reach = BODY_PITCH.reach, fx = Math.cos(pose.yaw), fz = Math.sin(pose.yaw);
  const y = groundAt(pose.x, pose.z, pose.y);
  const slope = bodySlope(y, groundAt(pose.x + fx * reach, pose.z + fz * reach, y), groundAt(pose.x - fx * reach, pose.z - fz * reach, y), reach);
  return { ...pose, y, pitch: Math.atan(slope) * 0.8 };
}
```

- [ ] Run `node --test tests/attract.test.mjs`: all pass. Commit `feat(intro): snapToGround helper for the tour cars (#2251)`.

### Task 2: lane test, then the data

**Files:** `tests/attract-lane.test.mjs`, `data/attract-hochrhein.json`

- [ ] Create `tests/attract-lane.test.mjs` (node:test, reads `data/world_hochrhein.json` and `data/attract-hochrhein.json`, imports `parseCamPath, buildTrack, sampleTrack` from `../campath.js`). For each of `sisseln-car`, `postauto-thanks`, `duck-1952`, `sportscar-country`: build the vehicle track, sample every 0.25 s up to `duration`; for each sample find the nearest road segment within 12 m whose direction is within 25 degrees of the sample heading (`yaw` is radians in a sample); compute `lat = (x - px) * -sin(yaw) + (z - pz) * cos(yaw)` (positive = right of the heading) and assert `0.18 <= lat / road.w <= 0.35`, and at least 20 samples found. A second test per scene: every authored point has `|y - roadProfileY| <= 1.5` where the nearest same-heading road has `zp` (interpolate `zp[i]` to `zp[i+1]` along the segment); points on a road without `zp` (the Sisseln bridge deck `52453787`) are skipped. Test names `LaneTest_<scene>_RightLaneOfTheRoad` and `HeightHint_<scene>_NearTheRoadProfile`.
- [ ] Run `node --test tests/attract-lane.test.mjs`: the lane tests fail (today 0.0-0.08), the height tests fail (13 vs 10.8).
- [ ] Edit `data/attract-hochrhein.json`, the `vehicle.points` of the four scenes, x / z / y only (keep yaw, pitch, dt, speed, ease):

| scene | point 1 | point 2 | point 3 | point 4 |
|---|---|---|---|---|
| `sisseln-car` | 1277.5, 12.8, -145.7 | 1300.1, 11.8, -146.9 | 1330.1, 10.8, -148.7 | 1360.1, 10.8, -150.1 |
| `postauto-thanks` | 1501.3, 8.0, -194.5 | 1525.6, 8.0, -221.0 | 1545.7, 8.0, -244.4 | 1558.6, 8.0, -260.9 |
| `duck-1952` | 1369.9, 10.8, -154.5 | 1339.9, 10.8, -153.0 | 1309.9, 11.8, -151.3 | 1287.3, 12.1, -150.2 |
| `sportscar-country` | 905.2, 22.4, 496.8 | 875.9, 20.5, 499.1 | 808.4, 20.5, 501.5 | 736.1, 20.4, 500.3 |

  (each cell is x, y, z.)
- [ ] Run `node --test tests/attract-lane.test.mjs tests/attract.test.mjs tests/campath.test.mjs`: all pass. If a lane sample falls outside 0.18-0.35, adjust that scene's point (re-derive from the road width / 4), never the test band. Commit `fix(intro): tour cars drive in the right-hand lane (#2251)`.

### Task 3: wire the snap into the game, expose it for the browser test

**Files:** `game.js`, `tests/test_attract.py`

- [ ] In `game.js` extend the import from `./attract.js` with `ATTRACT_ON_ROAD, snapToGround`.
- [ ] In `drawAttractScene`, after `poses` is built, snap the on-road scenes: `const road = ATTRACT_ON_ROAD.has(ATTRACT.scene?.vehicle); const snap = (p) => (road && p ? snapToGround(p, WV.groundAt) : p);` and use `snap(lead)` / `snap(poses[i])` for the node pose, and pass the snapped lead to `aimAttractCamera`. Use `WV.groundAt` (the same query the player car uses, `game.js:6515`).
- [ ] In `aimAttractCamera`, the reduced-motion branch `poseAlong(ATTRACT.track, 0)` goes through the same snap (a small shared `attractPose(track, t)` helper next to `poseAlong` is fine; do not change `poseAlong` itself).
- [ ] In `window.__mm.attract` add `vehicles: ATTRACT.vehicles.map((v) => ({ x: v.node.position.x, y: v.node.position.y, z: v.node.position.z, pitch: v.node.rotation.z }))`. This replaces the `vehicles` count: check `grep -n "attract().vehicles" tests/*.py` and keep the existing assertions working (rename the new field `poses` if the count is read anywhere).
- [ ] Add to `tests/test_attract.py` (use `go()`): for `sisseln-car`, `postauto-thanks`, `sportscar-country` (modern layer) at phase `play`, read `__mm.attract().poses[0]` and `__mm.ground(x, z, y)`; assert `abs(y - ground) < 0.05`. `duck-1952` needs the 1952 layer and the Ente model: add it to the same test only if the existing 1952 test already waits for it (`go` is generous, 40 s on the GPU browser).
- [ ] Run only `tests/test_attract.py -k "ground or lane"` (or the new test names) on the GPU browser. Do not run the full suite.
- [ ] Commit `fix(intro): tour cars sit on the road surface with its pitch (#2251)`.

### Task 4: changelog and visual check

**Files:** `CHANGELOG.md`

- [ ] Under `## [Unreleased]` / `### Fixed`, newest first, a German entry with an indented `- en:` line, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`: the **Autos** der Rundfahrt im Startmenü fahren auf der **rechten Spur** und stehen auf der **Strasse** statt zu schweben.
- [ ] Look at one frame per car scene on the GPU browser (`__mm.attractGo(id)`, screenshot at 1920x1080): the car is right of the centre line, wheels on the surface, on the Sisseln bridge the body follows the deck. Fix data only if a car clips a kerb or a lane marking; report anything else instead of fixing it.
- [ ] Commit `docs(changelog): tour cars on the right and on the road (#2251)`; open the PR with `Closes #2251`.
