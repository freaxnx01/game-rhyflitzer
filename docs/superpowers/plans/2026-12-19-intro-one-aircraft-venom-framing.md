# Intro: one aircraft, bigger Venom, slower rocking (#2305) Implementation Plan

Spec: `docs/superpowers/specs/2026-12-19-intro-one-aircraft-venom-framing-design.md`. Data-only change in
`data/attract-hochrhein.json` plus tests. No change to `attract.js`, `game.js`, `campath.js`.

## Global Constraints

- Buildless; no packages. Foreground runs only, never `run_in_background`, never the full suite.
- Unit tests: `node --test tests/attract.test.mjs`. Page tests: only the two named in Task 4, on the GPU browser
  (`PW_CDP_ENDPOINT`). Commit and push the branch before them.
- Tests first: run each new test red, then change the data, then green.

### Task 1: one-aircraft guard (green from the start, a regression guard)

**Files:** `tests/attract.test.mjs`

Replace `attractTracks_PlanesRhine_FliesOnlyTheCub` (end of file) with:

```js
test('attractTracks_EveryScene_ShowsOneAircraftAtMost', () => {
  for (const scene of ATTRACT_SCENES) assert.equal(TRACKS.scenes[scene.id].vehicle2, undefined, `${scene.id} has a second vehicle`);
  assert.equal(ATTRACT_SCENES.find((s) => s.id === 'planes-rhine').vehicle, 'planes');
  assert.equal(TRACKS.scenes['planes-rhine'].roll, undefined, 'the Cub does not rock');
  assert.equal(ATTRACT_SCENES.filter((s) => ['planes', 'venom', 'heli'].includes(s.vehicle)).length, 3);
});
```

Verify: `node --test tests/attract.test.mjs` passes (state in the PR that item 1 of the issue already holds on main).

### Task 2: slower, smoother roll

**Files:** `tests/attract.test.mjs`, `data/attract-hochrhein.json` (line 180)

1. In `attractTracks_VenomAction_ManoeuvreIsOverBeforeTheFadeOut` change `>= 30` to `>= 15` and its message to
   "big enough to see from the side"; keep the other assertions.
2. Add after it:

```js
test('attractTracks_VenomAction_RollRocksSlowlyAndSmoothly', () => {
  const keys = VENOM().roll, deg = (t) => rollAt(keys, t) * 180 / Math.PI;
  let peak = 0, maxAngle = 0, signChanges = 0, last = 0;
  for (let t = 0; t < 8; t += 0.02) {
    peak = Math.max(peak, Math.abs(deg(t + 0.02) - deg(t)) / 0.02);
    maxAngle = Math.max(maxAngle, Math.abs(deg(t)));
    const s = Math.sign(Math.round(deg(t)));
    if (s && last && s !== last) signChanges++;
    if (s) last = s;
  }
  assert.ok(peak <= 60, `peak ${peak.toFixed(0)} deg/s is too hectic`);
  assert.ok(maxAngle >= 15 && maxAngle <= 25, `max ${maxAngle.toFixed(1)} deg`);
  assert.ok(signChanges >= 1, 'the wings swing to both sides');
  for (let i = 2; i < keys.length - 1; i++) assert.ok(keys[i][0] - keys[i - 1][0] >= 1.2, `swing ${i} is faster than 1.2 s`);
  assert.equal(deg(7.4), 0);
});
```

3. Run: it fails (peak about 200 deg/s). Then in the JSON set line 180 to
   `"roll": [[4.8, 0], [5.5, 20], [6.75, -20], [7.4, 0]],`. Run again: green, plus the fade-out test.

### Task 3: closer, tracking camera

**Files:** `tests/attract.test.mjs`, `data/attract-hochrhein.json` (`venom-action.camera.points`)

1. Add (imports `buildTrack`, `sampleTrack`, `parseCamPath` already exist in the file):

```js
test('attractTracks_VenomAction_CameraStaysCloseToTheJet', () => {
  const jet = buildTrack(parseCamPath(VENOM().vehicle).path), eye = buildTrack(parseCamPath(VENOM().camera).path);
  for (let t = 0; t <= 8; t += 0.05) {
    const a = sampleTrack(jet, t), b = sampleTrack(eye, t);
    const d = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
    assert.ok(d >= 25 && d <= 62, `${t.toFixed(2)} s: ${d.toFixed(0)} m from the jet`);
  }
});
```

2. Run: fails (110 to 243 m today). Replace the two camera points (960,107,-380 and 800,107,-380) with nine, keeping `format`, `version`, `region`, `speed 8`,
   `ease 0.0`, `aim: "vehicle"`, and every point `yaw -90`, `pitch 0` (placeholders; `aim` ignores them). New
   `x, y, z, dt`:

| # | x | y | z | dt |
|---|---|---|---|---|
| 1 | 1140 | 70 | -450 | none |
| 2 | 1005 | 70 | -450 | 1.8 |
| 3 | 968 | 104 | -450 | 0.75 |
| 4 | 987 | 138 | -450 | 0.75 |
| 5 | 1006 | 104 | -450 | 0.75 |
| 6 | 980 | 70 | -450 | 0.75 |
| 7 | 877 | 73 | -450 | 1.2 |
| 8 | 756 | 77 | -450 | 1.2 |
| 9 | 681 | 81 | -450 | 0.8 |

   The dt add up to 8.0, so `attractTracks_EveryTrack_LastsTheScenesOwnSeconds` still holds. If the new test still
   reports a value over 62 m, move only that point's x by at most 15 m toward the jet; keep z -450.

### Task 4: page test and screenshot

**Files:** `tests/test_attract.py` (`test_venom_scene_loops_rocks_and_clears_the_ground`)

1. Change the sample times `(0.5, 3.3, 5.75, 7.2)` to `(0.5, 3.3, 5.5, 7.4)`. Roll 20 degrees is 0.35 rad: assert
   `abs(samples[2]["rot"][0]) > 0.3` ("banked while rocking: 20 degrees at 5.5 s") and `abs(samples[3]["rot"][0]) < 0.05`
   ("level again at 7.4 s"). Keep the loop (`> 2.5` at 3.3 s) and clearance (`>= 10`) assertions.
2. Run in the foreground on the GPU browser, after commit and push:
   `PW_CDP_ENDPOINT=$PW_CDP_ENDPOINT python3 -m pytest tests/test_attract.py -k "venom_scene or cub_flies" -q`.
   If the clearance assertion fails, raise the camera `y` of the lowest point by the shortfall.
3. Screenshot (own `mktemp -d` dir, GPU browser only, never SwiftShader): a short script in that dir using the helpers
   `boot`, `loaded`, `go` from `tests/test_attract.py` with `go(page, "venom-action")`, then
   `page.evaluate("() => window.__mm.attractDraw(3.3)")`, `page.screenshot(path=<dir>/venom-top.png)`; also t = 2.2 and
   t = 6.0. Look at the PNGs: the jet is whole in frame and clearly larger than in a screenshot of main at the same t.
   Attach `venom-top.png` to the PR. Remove only that `mktemp` dir afterwards.

### Task 5: changelog and wrap-up

**Files:** `CHANGELOG.md`

1. `TZ=Europe/Zurich date '+%F %H:%M'` at merge time. Add under `[Unreleased]` (section `### Changed`, newest first):

```
- `<stamp>` Im **Intro** fliegt der **Venom** näher an der Kamera und füllt viel mehr vom Bild, und er wackelt langsamer und ruhiger mit den **Flügeln**. Der Looping bleibt.
  - en: In the **Intro** the **Venom** flies closer to the camera and fills much more of the frame, and it rocks its **wings** slower and smoother. The loop stays.
```

2. `node --test tests/attract.test.mjs` all green. PR title: `fix(intro): Venom larger on screen, slower wing rocking (#2305)`;
   body notes that "one aircraft per scene" already held on main (guard test added) and that `entry.vehicle2` handling in
   `game.js:10646` is dead code, left for a separate cleanup.
