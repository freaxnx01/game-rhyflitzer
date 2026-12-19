# Intro: the Venom in action (#2254) Implementation Plan

Spec: `docs/superpowers/specs/2026-12-19-intro-venom-action-design.md`. Goal: a new Intro scene `venom-action` where the
Venom flies a loop seen from a side camera and then rocks its wings as it flies off; `planes-rhine` keeps only the Cub.

## Global Constraints

- `attract.js` stays pure (no DOM, no three.js). `campath.js` is not changed.
- Buildless game: no package, no bundler. Hand-written `CHANGELOG.md` entry under `[Unreleased]`, timestamp from
  `TZ=Europe/Zurich date '+%F %H:%M'`.
- Tests: run `node --test tests/attract.test.mjs` in the foreground. Page tests: only the two named in Task 6, in the
  foreground, on the GPU browser (`PW_CDP_ENDPOINT`), never the full suite, never `run_in_background`.
- Commit and push the branch before the page tests.
- If #2249 has landed, `ATTRACT_TIMING.fadeOut` exists; the timing test below reads it with a fallback of 0.6.

### Task 1: `rollAt` and the new scene in attract.js (tests first)

**Files:** `attract.js`, `tests/attract.test.mjs`

1. In `tests/attract.test.mjs` change the `SCENE_IDS` list (line 6) to insert `'venom-action'` after `'planes-rhine'`, rename
   the test `ATTRACT_SCENES_EightScenesOfTheSpec_...` to `..._NineScenesOfTheSpec_...` and update any count it asserts
   (read the test body first; the scene lengths and layers asserted there get the new row `venom-action`, `venom`,
   `modern`, 8).
2. Add failing tests (import `rollAt` from `../attract.js`):

```js
test('rollAt_NoKeys_IsZero', () => {
  assert.equal(rollAt(null, 3), 0);
  assert.equal(rollAt([], 3), 0);
});

test('rollAt_BeforeFirstAndAfterLastKey_HoldsThatKey', () => {
  const keys = [[1, 0], [2, 40]];
  assert.equal(rollAt(keys, 0), 0);
  assert.ok(Math.abs(rollAt(keys, 9) - 40 * Math.PI / 180) < 1e-9);
});

test('rollAt_BetweenKeys_EasesAndHitsTheMiddle', () => {
  const keys = [[0, 0], [2, 40]];
  assert.ok(Math.abs(rollAt(keys, 1) - 20 * Math.PI / 180) < 1e-9);   // smoothstep is 0.5 in the middle
  assert.ok(rollAt(keys, 0.2) < 0.1 * 40 * Math.PI / 180 + 1e-9);     // eased: slow start
});

test('rollAt_SignChange_PassesThroughZero', () => {
  const keys = [[0, 40], [1, -40]];
  assert.ok(Math.abs(rollAt(keys, 0.5)) < 1e-9);
});
```

3. Run `node --test tests/attract.test.mjs`: they fail (no export, no scene).
4. Implement in `attract.js`: add the scene row after `planes-rhine`:

```js
  { id: 'venom-action', vehicle: 'venom', layer: 'modern', seconds: 8 },
```

   and, below `attractOrder`, the pure helper (keys are `[seconds, degrees]`, sorted by seconds):

```js
// #2254: the roll of a scripted manoeuvre at second t, in radians. keys = [[seconds, degrees], ...] sorted by seconds;
// held at the first and last key, smoothstep in between. No keys, no roll.
export function rollAt(keys, t) {
  if (!keys?.length) return 0;
  const rad = (deg) => deg * Math.PI / 180;
  if (t <= keys[0][0]) return rad(keys[0][1]);
  for (let i = 1; i < keys.length; i++) {
    const [t0, a0] = keys[i - 1], [t1, a1] = keys[i];
    if (t > t1) continue;
    const u = Math.min(1, Math.max(0, (t - t0) / (t1 - t0))), s = u * u * (3 - 2 * u);
    return rad(a0 + (a1 - a0) * s);
  }
  return rad(keys[keys.length - 1][1]);
}
```

5. Run `node --test tests/attract.test.mjs`: the new `rollAt` tests and the scene-list tests pass. The tracks-file tests
   still fail until Task 3 (no `venom-action` entry); that is expected here.
6. Commit: `feat(intro): venom-action scene and rollAt in attract.js (#2254)`.

### Task 2: tracks-file tests for the new scene (tests first)

**Files:** `tests/attract.test.mjs`

1. In `attractTracks_GroundVehicles_KeepAPlausibleSpeed` add `venom: 120` to `topSpeed` (line 187).
2. Add after the existing tracks tests:

```js
import { sampleTrack } from '../campath.js';
import { rollAt } from '../attract.js';

const VENOM = () => TRACKS.scenes['venom-action'];

test('attractTracks_VenomAction_SideCameraThatAimsAtTheVehicle', () => {
  const entry = VENOM();
  assert.ok(!entry.camera.follow, 'a follow camera keeps the jet at one height in the picture');
  assert.equal(entry.camera.aim, 'vehicle');
  assert.ok(parseCamPath(entry.camera).path, 'the camera is a campath');
});

test('attractTracks_VenomAction_PitchRunsThroughAFullLoopWithoutAJump', () => {
  const track = buildTrack(parseCamPath(VENOM().vehicle).path);
  let previous = sampleTrack(track, 0).pitch, top = previous, lowest = Infinity;
  for (let t = 0.05; t <= track.duration + 1e-9; t += 0.05) {
    const at = sampleTrack(track, Math.min(t, track.duration));
    assert.ok(Math.abs(at.pitch - previous) < 20 * Math.PI / 180, `pitch jumps at ${t.toFixed(2)} s`);   // no wrap-around
    previous = at.pitch; top = Math.max(top, at.pitch);
    if (t > 1.8 && t < 4.8) lowest = Math.min(lowest, at.y);
  }
  assert.ok(top >= 2 * Math.PI - 0.1, `the loop turns the nose through ${(top * 180 / Math.PI).toFixed(0)} degrees only`);
  assert.ok(lowest >= 60, `the loop dips to y ${lowest.toFixed(1)}`);
});

test('attractTracks_VenomAction_LoopPeaksWellAboveTheApproach', () => {
  const track = buildTrack(parseCamPath(VENOM().vehicle).path);
  const ys = Array.from({ length: 161 }, (_, i) => sampleTrack(track, i * 0.05).y);
  assert.ok(Math.max(...ys) - ys[0] >= 80);
});

test('attractTracks_VenomAction_ManoeuvreIsOverBeforeTheFadeOut', () => {
  const keys = VENOM().roll, scene = ATTRACT_SCENES.find((s) => s.id === 'venom-action');
  const fade = ATTRACT_TIMING.fadeOut ?? 0.6;   // #2249 adds fadeOut; 0.6 s is its value
  assert.ok(keys.length >= 4, 'the wings rock more than once');
  assert.ok(keys[keys.length - 1][0] <= scene.seconds - fade, 'the last roll key is inside the fade-out');
  assert.equal(rollAt(keys, scene.seconds - fade), 0, 'the wings are level again when the fade starts');
  assert.ok(Math.max(...keys.map((k) => Math.abs(k[1]))) >= 30, 'the rocking is big enough to see from the side');
  assert.ok(keys[0][0] >= 4.7, 'rocking starts after the loop (4.8 s)');
});

test('attractTracks_PlanesRhine_FliesOnlyTheCub', () => {
  assert.equal(TRACKS.scenes['planes-rhine'].vehicle2, undefined);
});
```

   Merge the two new imports into the existing import lines at the top of the tracks section instead of a second
   `import` of the same module.
3. Run `node --test tests/attract.test.mjs`: the new tests fail (no `venom-action` entry yet). Do not change them to pass.
4. Commit together with Task 3.

### Task 3: the Venom track and the Cub-only scene in the data file

**Files:** `data/attract-hochrhein.json`

1. In `scenes['planes-rhine']` delete the `vehicle2` object (the Venom's path). Keep `vehicle` and `camera`.
2. Add `scenes['venom-action']` (after `planes-rhine`). All paths `format: "rhyflitzer-campath"`, `version: 1`,
   `region: "hochrhein"`, `speed: 8`, `ease: 0.0`. Vehicle points (the first has no `dt`; the `dt` values add up to 8.0):

```json
"venom-action": {
  "vehicle": { "format": "rhyflitzer-campath", "version": 1, "region": "hochrhein", "speed": 8, "ease": 0.0, "points": [
    { "x": 1170,   "y": 62,    "z": -490, "yaw": 180, "pitch": 0 },
    { "x": 1000,   "y": 62,    "z": -490, "yaw": 180, "pitch": 0,   "dt": 1.8 },
    { "x": 965.1,  "y": 75.2,  "z": -490, "yaw": 180, "pitch": 45,  "dt": 0.375 },
    { "x": 948.8,  "y": 107.0, "z": -490, "yaw": 180, "pitch": 90,  "dt": 0.375 },
    { "x": 958.8,  "y": 138.8, "z": -490, "yaw": 180, "pitch": 135, "dt": 0.375 },
    { "x": 987.5,  "y": 152.0, "z": -490, "yaw": 180, "pitch": 180, "dt": 0.375 },
    { "x": 1016.2, "y": 138.8, "z": -490, "yaw": 180, "pitch": 225, "dt": 0.375 },
    { "x": 1026.2, "y": 107.0, "z": -490, "yaw": 180, "pitch": 270, "dt": 0.375 },
    { "x": 1009.9, "y": 75.2,  "z": -490, "yaw": 180, "pitch": 315, "dt": 0.375 },
    { "x": 975.0,  "y": 62.0,  "z": -490, "yaw": 180, "pitch": 360, "dt": 0.375 },
    { "x": 862,    "y": 66,    "z": -490, "yaw": 180, "pitch": 364, "dt": 1.2 },
    { "x": 749,    "y": 71,    "z": -490, "yaw": 180, "pitch": 365, "dt": 1.2 },
    { "x": 674,    "y": 76,    "z": -490, "yaw": 180, "pitch": 366, "dt": 0.8 }
  ] },
  "roll": [[0, 0], [4.7, 0], [5.15, 40], [5.75, -40], [6.35, 30], [6.8, -20], [7.2, 0]],
  "camera": { "aim": "vehicle", "format": "rhyflitzer-campath", "version": 1, "region": "hochrhein", "speed": 8, "ease": 0.0, "points": [
    { "x": 960, "y": 107, "z": -380, "yaw": -90, "pitch": 0 },
    { "x": 800, "y": 107, "z": -380, "yaw": -90, "pitch": 0, "dt": 8.0 }
  ] }
}
```

   The pitches above 180 are on purpose (see spec, "Loop"): `buildTrack` does not wrap pitch. The camera's yaw and pitch
   are placeholders; with `aim: "vehicle"` the camera looks at the jet. Also update the file's `note` string: append
   "A scene may carry `roll` keyframes ([seconds, degrees], for the lead vehicle) and a camera path with `aim: \"vehicle\"`
   (the camera looks at the lead vehicle instead of along its own path)."
3. Run `node --test tests/attract.test.mjs`: everything green, including the new tests of Task 2 and the existing
   `EveryTrack_LastsTheScenesOwnSeconds` (vehicle and camera both 8 s) and the speed test.
4. Commit: `feat(intro): venom-action track, Cub-only planes-rhine (#2254)`.

### Task 4: game.js, the Venom, roll and the aiming camera

**Files:** `game.js`

1. Import: add `rollAt` to the existing `attract.js` import line.
2. `ATTRACT` object (line 10275): add `roll: null, aim: false` next to `follow: null`.
3. `buildTourVehicles` (line 10391): replace the planes line and add the Venom:

```js
  if (scene.vehicle === 'planes') return [addTourVehicle(buildCub())];
  if (scene.vehicle === 'venom') return [addTourVehicle(buildTourVenom())];
```

   and above it:

```js
// #2254: the Venom as it looks in the air -- gear in, afterburner lit (the flame is flickered in drawAttractScene)
function buildTourVenom() {
  const jet = buildVenomJet();
  jet.userData.gear.visible = false;
  jet.userData.flame.visible = true;
  return jet;
}
```

4. `hideAttractVehicles`: add `ATTRACT.roll = null; ATTRACT.aim = false;` to the reset line.
5. `placeAttractScene`: after `ATTRACT.follow = ...` add
   `ATTRACT.roll = entry.roll ?? null; ATTRACT.aim = entry.camera.aim === 'vehicle';`.
6. `drawAttractScene` (line 10459): in the vehicle loop, replace `v.node.rotation.set(0, -pose.yaw, pose.pitch);` by

```js
    const roll = i === 0 ? rollAt(ATTRACT.roll, t) : 0;   // #2254: only the lead vehicle rocks; no keys, no roll
    v.node.rotation.set(roll, -pose.yaw, pose.pitch);
    const flame = v.node.userData.flame;
    if (flame?.visible) flame.scale.y = 0.7 + 0.5 * Math.abs(Math.sin(simNow() * 0.04));   // as showPlaneFlame flickers it
```

7. `aimAttractCamera` (line 10481): replace the first `camTrack` line by

```js
  if (ATTRACT.camTrack) {
    const c = sampleTrack(ATTRACT.camTrack, Math.min(at, ATTRACT.camTrack.duration));
    const target = ATTRACT.aim && lead ? (reducedMotion() ? poseAlong(ATTRACT.track, 0) : lead) : null;   // #2254: look at the jet, not along the camera's own path
    placeAttractCamera(c, target ? { x: target.x, y: target.y + 1, z: target.z } : c.look);
    return;
  }
```

8. Test hooks: in `window.__mm.attract` add `rot: ATTRACT.vehicles[0]?.node.rotation.toArray().slice(0, 3) ?? null,
   flame: !!ATTRACT.vehicles[0]?.node.userData.flame?.visible, gear: ATTRACT.vehicles[0]?.node.userData.gear?.visible ?? null`.
   Add below it:

```js
// poses the running scene at second t and reports where the jet and the camera are (tests: no dependency on frame timing)
window.__mm.attractDraw = (t) => {
  if (!ATTRACT.on || !ATTRACT.scene) return null;
  drawAttractScene(t);
  return { rot: ATTRACT.vehicles[0]?.node.rotation.toArray().slice(0, 3) ?? null, pos: ATTRACT.vehicles[0]?.node.position.toArray() ?? null, cam: camera.position.toArray() };
};
```

9. Run `node --test tests/attract.test.mjs` (still green). No browser run here.
10. Commit: `feat(intro): fly the Venom scene -- roll, afterburner, aiming camera (#2254)`.

### Task 5: page tests (tests first for the browser side, in the same file)

**Files:** `tests/test_attract.py`

1. Change `test_both_planes_fly_the_rhine_scene` to `test_cub_flies_the_rhine_scene_alone`: `state["vehicles"] == 1`,
   message "the Super Cub flies alone".
2. Add:

```python
def test_venom_scene_loops_rocks_and_clears_the_ground(server):
    with sync_playwright() as p:
        b, page, errors, _ = boot(p, server, full_world=True)
        loaded(page)
        go(page, "venom-action")
        state = page.evaluate("() => window.__mm.attract()")
        samples = [page.evaluate(f"() => window.__mm.attractDraw({t})") for t in (0.5, 3.3, 5.75, 7.2)]
        clearance = page.evaluate("""() => {
            let worst = Infinity;
            for (let t = 0; t <= 8; t += 0.5) {
                const s = window.__mm.attractDraw(t);
                worst = Math.min(worst, s.cam[1] - window.__mm.terrainAt(s.cam[0], s.cam[2]), s.pos[1] - window.__mm.terrainAt(s.pos[0], s.pos[2]));
            }
            return worst;
        }""")
        b.close()
    assert state["vehicles"] == 1 and state["flame"] is True and state["gear"] is False, state
    assert abs(samples[1]["rot"][2]) > 2.5, f"upside down at the top of the loop: {samples[1]}"      # pitch past 143 degrees at 3.3 s
    assert abs(samples[2]["rot"][0]) > 0.5, f"banked while rocking: {samples[2]}"                      # roll over 29 degrees at 5.75 s
    assert abs(samples[3]["rot"][0]) < 0.05, f"level again at 7.2 s: {samples[3]}"
    assert abs(samples[0]["rot"][0]) < 0.05
    assert clearance >= 10, f"the camera or the jet is {clearance:.1f} m above the ground at its lowest"
    assert errors == []
```

   Note `rot[2]` is the pitch (Euler z) in radians; at t = 3.3 s the loop is near its top (pitch about 180 degrees, 3.14).
3. Run only these two tests in the foreground on the GPU browser:
   `pytest tests/test_attract.py -k "cub_flies_the_rhine_scene_alone or venom_scene_loops" -x`. If the clearance
   assertion fails, move the camera line in the data file (for example to the other side of the flight line,
   z -600 instead of -380) and re-run; do not touch the manoeuvre numbers.
4. Commit: `test(intro): page tests for the Cub-only and Venom scenes (#2254)`.

### Task 6: changelog and a last full node run

**Files:** `CHANGELOG.md`

1. Under `[Unreleased]`, newest first, one hand-written entry with the timestamp from
   `TZ=Europe/Zurich date '+%F %H:%M'`:
   `` - `<timestamp>` The **Intro** has a new scene: the **Venom** flies a **loop** past a side camera and then rocks its wings as it flies off. The Cub flies the Rhine alone. ``
2. Run `node --test tests/attract.test.mjs tests/campath.test.mjs tests/attractstills.test.mjs` in the foreground.
3. Commit: `docs(changelog): the Venom scene in the Intro (#2254)`.

### Task 7: hand-off

**Files:** none (verification only)

1. Push the branch, open the PR with `Closes #2254`, and list in the description: the numbers in the JSON (loop radius 45 m,
   rocking plus or minus 40 degrees, camera 110 m away) were set on paper (spec A8), so the first look at
   `__mm.attractGo('venom-action')` on the GPU browser may ask for a tweak.
