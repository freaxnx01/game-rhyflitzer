# Venom follow-ups: a jet dial, a visible afterburner, a closer chase cam (#2015)

## Goal

Three things found in GPU-browser screenshots after #1946 (PR#1986) at 1920×1080, full throttle, <kbd>N</kbd> held:

1. The HUD speedometer only reads to 240 km/h; the jet runs 630 km/h dry and 945 km/h with the afterburner.
2. With <kbd>N</kbd> held, only a small orange dot shows at the tail instead of an afterburner flame.
3. In the chase and near views the jet is a small silhouette: at 182 m/s the chase camera sits 35.5 m behind it.

The landing gear (#1994) is out of scope and untouched.

## Findings (measured 2026-12-13 on the GPU browser, this worktree, 1920×1080)

### Point 2, the afterburner: it is drawn, at the right place, and seen end-on or behind a tail boom

`__mm.planeNitro()` reports `flame: true` with N held, and the zoomed chase screenshot shows an orange disc of about
17 px at the jet pipe. So the flame is built, shown and positioned where the spec said. Three things make it a dot:

- **End-on from the chase, near and drone views.** `jetFlame` (venommesh.js:280-293) is a 2.6 m cone along the
  pod's axis, pointing aft. The chase camera sits `camH` 4.2 m over the wheels and, at 182 m/s, 35.5 m behind them
  (heli.js:97 `chaseGoal`: `14 × 1.25 + 182 × 0.1`), so it looks down the flame's axis at 4–7°. A 2.6 m cone at that
  angle projects to its base disc, r 0.32 m: about 17 px tall at 35 m with the 62° camera (game.js:3055).
- **Hidden by the tail boom from the side.** The flame's axis is `belly + pod.h / 2` = 2.7 m (venommesh.js:283); the
  tail booms (venom.js:15) run at y 2.65 with r 0.3 → 0.16 from x 1.9 to −4.5, i.e. the same height band
  (2.35–2.95 vs the flame's 2.38–3.02) and the full length of the flame (x −0.6 to −3.2). In the side view the near
  boom covers it; the zoomed side screenshot shows two orange slivers above and below the boom, nothing more.
- **The core never shows.** Both cones are transparent with `depthWrite: false`; three.js sorts them by distance, so
  from astern the outer cone (centre nearer the camera) draws last at opacity 0.8 over the blue core.

The Cub's `nitroflame` (cubshape.js:29, 1.1 m) has the same end-on geometry but nobody looked for it; this spec leaves
it alone.

### Point 3, the cameras: the speed term, not the ×1.4

`chaseGoal` is `camDist × (1 + min(0.25, v × 0.01)) + v × 0.1` (heli.js:97). The first factor saturates at 25 m/s; the
`v × 0.1` term is what grows with speed, and it is the same 0.1 for the heli, the Cub and the jet. Measured frame
widths (span 12.7 m): chase at 182 m/s, 35.5 m back, 330 px of 1920 = 17 %; near at 198 m/s, 390 px = 20 %; drone
at 228 m/s, 190 px = 10 %. The Cub at its 50 m/s top speed sits 17.5 m back and spans 29 % of the frame.

### Point 1, the dial: pinned, not wrapping

`hud()` (game.js:10053) sets the needle to `-135 + clamp(kmh / 240, 0, 1) × 270`, so above 240 km/h the needle is
pinned at the 240 mark while the number in the dial reads 660; the dial's face, bands and labels are static SVG in
index.html:726-744.

## Design

### 1. A jet dial: 0–1200 km/h, labels every 200, same face

The speedometer keeps its face, bands and needle. When the boarded flyer is the jet, the seven labels and the needle's
full scale change; everything else (the car, the Cub, the heli) keeps 0–240.

| | road / Cub dial | jet dial |
|---|---|---|
| full scale | 240 km/h | 1200 km/h |
| label step | 40 | 200 |
| labels | 0 40 80 120 160 200 240 | 0 200 400 600 800 1000 1200 |
| yellow band (to 0°) | < 120 | < 600 |
| orange band (0°–45°) | 120–160 | 600–800 |
| red band (> 45°) | > 160 | > 800 |

Why 1200: the seven label positions are 45° apart, so the full scale must be 6 × a round step. 1000 would need
166.7 steps; 900 (steps of 150) pins the afterburner's 945 km/h past the end again, which is this issue's complaint;
1200 puts the dry top speed (630) at 7° past 12 o'clock and the afterburner top (945) at 78 % of the sweep, with the
real Venom's 1030 km/h inside the dial too. The bands fall into place by themselves: on the jet dial orange starts at
600, just under the dry top speed, and red (> 800) is afterburner-only speed.

A new pure module `speedo.js` owns the numbers:

```js
export const DIALS = { road: { max: 240, step: 40 }, jet: { max: 1200, step: 200 } };
export const dialLabels = (dial) => Array.from({ length: 7 }, (_, i) => String(i * dial.step));
export const needleAngle = (kmh, dial) => -135 + clamp(kmh / dial.max, 0, 1) * 270;
```

`hud()` picks `DIALS.jet` when `PLANE.on && PLANE.kind === 'venom'`, else `DIALS.road`, uses `needleAngle` for the
needle and rewrites the label texts whenever the dial changes (`HUD.dial` caches the last one). The label `<g>` in
index.html gets `id="speedolabels"`; the label positions and anchors stay, so the car's dial is pixel-identical. The
4-digit "1000" at the 200 position (x 228, start-anchored, 18 px Barlow Condensed) ends at about x 262, inside the
band ring's inner edge at 263 — tight but clear. `#speedplate` (phones) shows the number only and is unchanged.

### 2. An afterburner that reads from every view

Still a `jetflame` group at the pipe, still hidden at rest and in the cockpit view, still flickered by
`showPlaneFlame`'s `scale.y`. Three changes in `jetFlame` (venommesh.js):

- **A glow billboard** `jetflame-glow`: a `THREE.Sprite` of 2.2 m with a radial-gradient `CanvasTexture` (64 px:
  `#fff1c8` at the centre, `#ff8a2a` at 45 %, transparent at the edge), `AdditiveBlending`, `depthWrite: false`,
  placed 0.4 m aft of the pipe inside the group. From astern this is what an afterburner looks like: a bright disc with
  a soft halo, about 86 px tall from the new chase distance (23 m), 58 px from the old. Inside the group its height
  breathes with the flicker (a sprite takes its parent's scale but not its rotation), which is wanted.
- **A longer, wider plume** that clears the booms and the tailplane: outer cone r 0.40, 5.0 m (x −0.6 to −5.6, half
  the jet's length, past the booms' end at −4.5 and the tailplane at −4.3), core r 0.22, 2.8 m. From the side the
  last metre of the plume shows past the tail, and from the drone the plume is a streak, not a disc. The base radius
  0.40 is a visible ring round the pipe's 0.29/0.315.
- **The core on top:** `core.renderOrder = 1`, so the blue-white core draws after the orange shell from every angle
  and the two-colour flame of #1946 A7 is finally seen.

Nothing moves: the plume's axis stays the pod's axis (that is where the Venom's jet pipe is, between the booms).
`__mm.planeNitro()` reports the plume (`plume: { glow, len }`) so the browser test can pin it.

### 3. A per-flyer speed term for the chase cameras

`chaseGoal` (heli.js) reads the speed term from the config: `cfg.camSpeedDist ?? 0.1`. The heli, the Cub and every
other caller pass no such key, so nothing else changes. `JET_CAMS` gets `camSpeedDist: 0.03` on all three views:
0.1 × 50 / 175, the Cub's term scaled by the top-speed ratio, so the jet at its own top speed pulls the camera back
exactly as far (in metres) as the Cub does at its own.

| view (jet) | distance at 0 m/s | at 175 m/s (dry top) | at 262 m/s (afterburner) | span in frame at 175 (was) |
|---|---|---|---|---|
| chase, camDist 14 | 14.0 m | 22.75 m | 25.4 m | 26 % (17 %) |
| near, camDist 9.1 | 9.1 m | 16.6 m | 19.2 m | 36 % (20 %) |
| drone, camDist 30.8 | 30.8 m | 43.75 m | 46.4 m | 14 % (10 %) |

Target: in the chase view at the dry top speed the jet's span covers a quarter of the frame width, as the Cub's does
at its top (29 %); near about a third; the drone stays a wide shot. With the afterburner the camera eases back by
another 2–3 m, so the extra speed is still felt. The ×1.4 static distances (#1946 A10) stay: at the stand the jet
spans 42 % of the chase frame against the Cub's 50 %, which reads right for an aircraft that is 1.4× longer. The side
view has no speed term and stays as it is (25 % of the frame width, same as the Cub's).

## Acceptance criteria

- [ ] In the jet, the speedometer's labels read 0, 200, 400, 600, 800, 1000, 1200 and the needle at 630 km/h points
      about 7° past 12 o'clock (`rotate(6.75 150 150)` ±1°); at 945 km/h it is at 77.6°, not pinned.
- [ ] Out of the jet (E on the stand, or in the Cub), the labels read 0 … 240 again and the needle uses the 240 scale;
      the car's dial is unchanged (positions, bands, font).
- [ ] With N held at full throttle, the flame group shows a glow sprite `jetflame-glow`, an outer cone 5.0 m long
      and a core 2.8 m long with `renderOrder` 1; `__mm.planeNitro().plume` reports `{ glow: true, len: 5 }`.
      Hidden again when N is released and in the cockpit view.
- [ ] In the chase view at 175 m/s the camera settles 22.75 m (±0.5) from the jet; `__mm.cam().d` has that length.
      The Cub's and the heli's chase distances are unchanged (`heliChaseStep` with no `camSpeedDist` is the old
      formula).
- [ ] `node --test tests/*.test.mjs` passes; `tests/test_venom_flight.py`, `tests/test_plane.py` and
      `tests/test_venom.py` pass on the GPU browser; the world fingerprint baselines are unchanged (the twin is still
      built lazily).
- [ ] CHANGELOG entry under `[Unreleased]`, German with an `- en:` line.

## Assumptions

- **A1** [med] The jet dial is 0–1200 km/h with labels every 200. Rejected: 0–1000 (166.7 km/h steps on the seven
  45° label positions, index.html:735); 0–900 (the afterburner's 945 km/h, jet.js:11 × planenitro.js:6, pins past the
  end again). Rejected: a continuously re-scaled dial per vehicle (the car's 240 and its bands are hand-placed SVG).
- **A2** [high] The dial's face, bands and label positions are shared; only the label texts and the needle scale swap.
  Rejected: a second SVG dial for the jet (two dials to keep in step, the 1952/HUD CSS hooks on `#speedo` would need
  doubling, index.html:21,374-377,412).
- **A3** [med] The band arcs are not moved for the jet: on the 1200 scale they mean < 600 yellow, 600–800 orange,
  > 800 red, and that is a fair reading (dry top 630, afterburner beyond). Rejected: per-dial arcs.
- **A4** [high] The 4-digit labels keep the 3-digit labels' x positions and anchors (index.html:735); "1000" ends at
  about x 262, inside the band ring (inner edge 263). Rejected: re-anchoring all labels to `middle`, which moves the
  car's labels by a few px.
- **A5** [high] The afterburner is drawn, placed and shown correctly; it is end-on from the chase views and behind a
  tail boom from the side (venommesh.js:283, venom.js:15, heli.js:97). Measured, see Findings. Rejected: a scaling or
  visibility bug — `planeNitro().flame` is true and the chase zoom shows the orange disc at the pipe.
- **A6** [med] The fix is a glow sprite plus a longer, wider plume with the core drawn on top: outer r 0.40 × 5.0 m,
  core r 0.22 × 2.8 m, glow 2.2 m. This revises #1946 A7's r 0.32 × 2.6 / r 0.18 × 1.4. Rejected: moving the flame
  off the pod's axis (the pipe is between the booms on the real Venom); moving the camera to see the cone sideways
  (the camera is the camera); a particle plume (a new system for one effect).
- **A7** [med] The glow sprite lives inside the flickered group, so its height breathes 0.7–1.2× with the flame.
  Rejected: a sibling outside the group with its own visibility wiring in `showPlaneFlame` (game.js:8991).
- **A8** [high] The camera fix is a per-config speed term `camSpeedDist` in `chaseGoal` (heli.js:97) with the default
  0.1, set to 0.03 for the jet's three views only. Rejected: lowering `CAM_SCALE` 1.4 (jet.js:36), which would also
  shrink the stand and side framing that look right; a cap on the speed term (changes the Cub and the heli too).
- **A9** [med] 0.03 = 0.1 × 50 / 175, the Cub's term scaled by the top-speed ratio, giving 26 % / 36 % / 14 % of the
  frame width in chase / near / drone at 175 m/s against the Cub's 29 % / 38 % / 15 % at 50 m/s.
- **A10** [high] `DIALS`, `dialLabels` and `needleAngle` go into a new pure `speedo.js` with a node test, not into
  jet.js (a HUD concern, not a flyer one) and not inline in `hud()` (untestable without a browser).
- **A11** [med] The Cub's dial and its nitro flame stay as they are (the issue says the Cub keeps its dial; its
  pinned-at-240 nitro and its end-on flame are not reported).
- **A12** [high] The landing gear (#1994) is untouched. The plan names the merge points with #1994's plan.

## Consequences

- At jet speed the chase camera is 13 m closer than today, so the ground rushes past faster in the picture and the
  jet's wobble on touchdown is more visible.
- `camSpeedDist` is a new optional key on every chase config; configs without it behave exactly as before.
- With the afterburner on, the jet draws three more meshes (outer, core, glow) in the outside views; the browser
  tests that count `drawCalls` do so without N held, so they are unchanged.
- An additive glow over a bright sunset sky washes out slightly; over the ground it is strongest. Accepted.
- The speedometer's label texts are now written by JS once per dial change; a HUD-less or cable-car ride never
  reaches that code, as `hud()` is where the needle is set already.
- `speedo.js` is a new module and a new import in game.js; an import whose name collides with a top-level `const`
  kills the module (memory: `DIALS`, `dialLabels`, `needleAngle` must be checked against game.js before the import).
