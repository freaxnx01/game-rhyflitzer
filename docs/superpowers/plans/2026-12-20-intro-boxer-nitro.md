# Intro: the Rhy Boxer at top speed with nitro flames (#2319) Implementation Plan

**Goal:** a new Intro scene `boxer-nitro`: the Rhy Boxer at 95 m/s on a dead-straight A3 stretch, nitro cones lit the whole scene, a low chase camera. **Spec:** `docs/superpowers/specs/2026-12-20-intro-boxer-nitro-design.md`.

**Landing:** after #2305-#2308, sequentially with #2316-#2318 (all touch `attract.js`, `tests/attract.test.mjs`, the ATTRACT block of `game.js`). Rebase on `main`, append after the scenes already there. Buildless repo: no bundler, no new files except tests.

**Run tests:** node: `node --test tests/attract.test.mjs tests/attract-lane.test.mjs`. Browser (foreground, only this file, GPU browser via `PW_CDP_ENDPOINT`, never the full suite): `python3 -m pytest tests/test_attract.py -k "boxer or car_scenes" -x`.

### Task 1: scene, track and node tests

**Files:** `attract.js`, `data/attract-hochrhein.json`, `tests/attract.test.mjs`, `tests/attract-lane.test.mjs`

- [ ] In `tests/attract.test.mjs`: append `'boxer-nitro'` to `SCENE_IDS` (line 5). Add the imports `readFileSync` from `node:fs`, `parseCamPath, buildTrack` from `../campath.js`, `BOXER` from `../boxer.js` if missing. Add:
```js
test('ATTRACT_SCENES_BoxerNitro_ModernSevenSecondsOnTheRoad', () => {
  const scene = ATTRACT_SCENES.find((s) => s.id === 'boxer-nitro');
  assert.deepEqual({ vehicle: scene.vehicle, layer: scene.layer, seconds: scene.seconds }, { vehicle: 'boxer', layer: 'modern', seconds: 7 });
  assert.ok(ATTRACT_ON_ROAD.has('boxer'));
});
test('TrackSpeed_BoxerNitro_TopNitroAndLongEnoughForTheScene', () => {
  const tracks = JSON.parse(readFileSync(new URL('../data/attract-hochrhein.json', import.meta.url), 'utf8'));
  const track = buildTrack(parseCamPath(tracks.scenes['boxer-nitro'].vehicle).path);
  const length = track.segs.reduce((sum, s) => sum + s.len, 0);
  assert.ok(Math.abs(length / track.duration - BOXER.drive.topNitro) < 0.5, `${length / track.duration} m/s`);
  assert.ok(track.duration >= 7, `${track.duration} s ends before the scene does`);
});
```
- [ ] In `tests/attract-lane.test.mjs` line 14: add `'boxer-nitro'` to `CAR_SCENES` (this adds its right-lane and height-hint tests). Run the node tests: they fail (no scene yet).
- [ ] `attract.js`: add `{ id: 'boxer-nitro', vehicle: 'boxer', layer: 'modern', seconds: 7 },` after the last `modern` scene; add `'boxer'` to `ATTRACT_ON_ROAD`.
- [ ] `data/attract-hochrhein.json`: add the entry at the end of `scenes` (same layout as `sportscar-country`; the vehicle path is the A3 right lane, road 4310256, heading 55.1 deg):
```json
"boxer-nitro": {
  "vehicle": { "format": "rhyflitzer-campath", "version": 1, "region": "hochrhein", "speed": 95, "ease": 0.0,
    "points": [
      { "x": 2211.5, "y": 33.0, "z": 2147.2, "yaw": 55.1, "pitch": 0.0 },
      { "x": 2411.7, "y": 35.5, "z": 2434.3, "yaw": 55.1, "pitch": 0.0 },
      { "x": 2611.9, "y": 38.8, "z": 2721.4, "yaw": 55.1, "pitch": 0.0 } ] },
  "camera": { "follow": { "back": 6.5, "up": 1.0, "side": 0.8, "look": 0.7 } }
}
```
(Use the file's own indentation and a comma after the previous entry.) Run the node tests: green. If the lane test reports a share outside 0.18-0.35, the points are off the carriageway: re-measure against road 4310256 (right = (-sin yaw, cos yaw), +3.5 m), do not widen the test.
- [ ] Commit: `feat(intro): boxer-nitro scene entry and track (#2319)`.

### Task 2: the tour Boxer with its nitro flames

**Files:** `game.js`

- [ ] `addFlames` (line 3789): signature `function addFlames(spots, into = flames)`, and `into.add(f)` instead of `flames.add(f)`. Nothing else in that function changes; the player's call sites keep the default.
- [ ] `ATTRACT_CARS` (line 10463): add `boxer: 'boxer'`. Leave `ATTRACT_PAINTS` alone (fixed livery).
- [ ] Above `buildTourVehicles`, add:
```js
// #2319: the Rhy Boxer at top speed -- the nitro cones sit behind its tail like the player's (same exhaustSpots), lit for the
// whole scene. The tour car is a clone, so the cones are its own group, never the player's `flames`. scale is 1.0 (boxer.js),
// so the body box of the clone is already in the car's own metres.
function buildTourBoxer() {
  const g = buildTourCar(ATTRACT_CARS.boxer, ATTRACT_PAINTS.boxer);
  const nitro = new THREE.Group();
  addFlames(exhaustSpots(new THREE.Box3().setFromObject(g.children[0]), VEHICLES.boxer.exhaustPipes, VEHICLES.boxer.exhaustAt), nitro);
  g.add(nitro); g.userData.nitro = nitro;
  return g;
}
```
  and in `buildTourVehicles`, before the final `return`: `if (scene.vehicle === 'boxer') return [addTourVehicle(buildTourBoxer())];`
- [ ] `drawAttractScene` (line 10683): after the existing `flame` line add `for (const cone of v.node.userData.nitro?.children ?? []) cone.scale.y = 0.7 + 0.5 * Math.abs(Math.sin(simNow() * 0.04));   // #2319: each cone flickers as the player's do`.
- [ ] Debug hooks: in `__mm.attract()` add `nitro: !!ATTRACT.vehicles[0]?.node.userData.nitro?.visible`. In `__mm.attractDraw` return, add `flame` computed after `drawAttractScene(t)`:
```js
const cone = ATTRACT.vehicles[0]?.node.userData.nitro?.children[0];
let flame = null;
if (cone) { camera.updateMatrixWorld(); ATTRACT.vehicles[0].node.updateMatrixWorld(true); const v = cone.getWorldPosition(new THREE.Vector3()).project(camera); flame = [v.x, v.y, v.z]; }
```
- [ ] Commit: `feat(intro): the tour Boxer with nitro flames (#2319)`.

### Task 3: browser test

**Files:** `tests/test_attract.py`

- [ ] Add `"boxer-nitro"` to `CAR_SCENES` (line 107): `test_car_scenes_stand_on_the_road` then checks it stands on the ground (`ON_ROAD` samples 0..7 s).
- [ ] Add (full world, as the road exists only there; reuse `boot`, `loaded`, `go`):
```python
def test_boxer_scene_keeps_its_nitro_flames_in_the_middle(server):
    """#2319: the Boxer at top speed, nitro cones lit and near the middle of the picture the whole scene."""
    with sync_playwright() as p:
        b, page, errors, _ = boot(p, server, full_world=True)
        loaded(page)
        go(page, "boxer-nitro")
        lit = page.evaluate("() => window.__mm.attract().nitro")
        shots = [page.evaluate(f"() => window.__mm.attractDraw({t})") for t in (0, 1, 2, 3, 4, 5, 6, 7)]
        b.close()
    assert lit, "the nitro cones are lit while the scene plays"
    for t, s in enumerate(shots):
        x, y, z = s["flame"]
        assert abs(x) < 0.3 and abs(y) < 0.45 and z < 1, f"at {t} s the flame is at {s['flame']}, not in the middle of the picture"
    assert errors == []
```
- [ ] Run the browser tests (command above). If the flame check fails, tune only the four `follow` numbers in the JSON (spec A9), then rerun.
- [ ] Commit: `test(intro): the Boxer scene keeps its nitro flames in the middle (#2319)`.

### Task 4: changelog

**Files:** `CHANGELOG.md`

- [ ] Under `## [Unreleased]` / `### Added`, newest first, a German entry with an indented `- en:` line (stamp from `TZ=Europe/Zurich date '+%F %H:%M'`, bold 1-3 keywords):
```markdown
- `<stamp>` Das **Intro** hat eine neue Szene: Der **Rhy Boxer** rast mit **Höchsttempo** über eine lange gerade Strecke der A3, die **Nitro-Flammen** brennen die ganze Szene.
  - en: The **Intro** has a new scene: the **Rhy Boxer** races at **top speed** along a long straight stretch of the A3, its **nitro flames** lit the whole scene.
```
- [ ] Run the node tests once more. Commit: `docs(changelog): the Intro's Boxer scene (#2319)`.
