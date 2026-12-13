# Venom follow-ups: jet dial, visible afterburner, closer chase cam (#2015)

**Goal:** in the Venom, the HUD speedometer reads to 1200 km/h, the afterburner is a flame you can see from every
outside view, and the chase and near cameras keep the jet a quarter to a third of the frame wide at speed. The landing
gear (#1994) is untouched. Spec: `docs/superpowers/specs/2026-12-13-venom-followups-design.md`.

**Merge note:** #1994 (`docs/superpowers/plans/2026-12-13-venom-leaves-its-mount.md`) edits `jet.js` (adds `GEAR`,
`gearDown`), `venommesh.js` (splits the gear out of `airframe`, adds `venomjet-gearbay` to `buildVenomJet`),
`game.js` and `tests/test_venom_flight.py` (a second test). This plan's edits are in other places of those files
(`JET_CAMS` in jet.js, `jetFlame` in venommesh.js, `hud()` / `planeNitro` in game.js, a third test in the browser
file). Whichever lands second rebases; expect textual conflicts only in `buildVenomJet`'s `userData` block and the
test file's helpers.

**Global constraints:**

- node tests for every pure change; one Playwright file, `tests/test_venom_flight.py`, on the GPU browser
  (`PW_CDP_ENDPOINT`), run in the foreground, after commit and push.
- The world fingerprint baselines stay unchanged (the twin is built lazily, nothing here touches `buildVenom`).
- No change to the car's dial, the Cub's or the heli's cameras, or the Cub's flame.
- Name every new three.js object.
- Before adding the `speedo.js` import to game.js, grep game.js for `DIALS`, `dialLabels`, `needleAngle`: a
  top-level name collision kills the module and every browser test times out (memory note).

### Task 1: `speedo.js`, the dial numbers (pure)

**Files:** `speedo.js`, `tests/speedo.test.mjs`

1. RED, `tests/speedo.test.mjs` (`node --test tests/speedo.test.mjs`):
   - `dialLabels(DIALS.road)` is `['0','40','80','120','160','200','240']`; `dialLabels(DIALS.jet)` is
     `['0','200','400','600','800','1000','1200']`.
   - `needleAngle(0, DIALS.road)` is −135; `needleAngle(240, DIALS.road)` is 135; `needleAngle(660, DIALS.road)` is
     135 (pinned); `needleAngle(630, DIALS.jet)` is 6.75 (±1e-9); `needleAngle(945, DIALS.jet)` is 77.625;
     `needleAngle(-5, DIALS.road)` is −135.
   - `DIALS.jet.max` is at least `JET.accel / JET.drag * PLANE_NITRO.thrustMul * 3.6` (945): the afterburner top
     fits the dial (import `JET` from jet.js, `PLANE_NITRO` from planenitro.js).
   - `DIALS.jet.max === 6 * DIALS.jet.step` and the same for `road`: the seven labels land on the dial's 45° marks.
2. GREEN, new `speedo.js`:

```js
// #2015: the HUD speedometer's scales -- the road dial every car and the Cub read, and the jet's. The face, bands and
// label positions are static SVG (index.html #speedo); only the label texts and the needle's full scale swap.
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const DIALS = { road: { max: 240, step: 40 }, jet: { max: 1200, step: 200 } };
export const dialLabels = (dial) => Array.from({ length: 7 }, (_, i) => String(i * dial.step));
export const needleAngle = (kmh, dial) => -135 + clamp(kmh / dial.max, 0, 1) * 270;   // degrees, as the SVG rotate()
```

3. Run `node --test tests/speedo.test.mjs`.

### Task 2: a per-config speed term for the chase cameras (pure)

**Files:** `heli.js`, `jet.js`, `tests/heli.test.mjs`, `tests/jet.test.mjs`

1. RED, `tests/heli.test.mjs`:
   - `heliChaseSnap(P0, 0, 175, { ...HELI, camDist: 14, camSpeedDist: 0.03 })` sits `14 * 1.25 + 175 * 0.03` =
     22.75 m behind (`-pos.x`, ±1e-9).
   - `heliChaseSnap(P0, 0, 175, { ...HELI, camDist: 14 })` (no key) sits `14 * 1.25 + 17.5` = 35 m behind: the old
     formula for every config without the key.
2. RED, `tests/jet.test.mjs`, in the existing `JET_CAMS and JET_SIDE` test or a sibling:
   - every `JET_CAMS[k].camSpeedDist` is 0.03 (±1e-9), and `PLANE_CAMS[k].camSpeedDist` is `undefined`.
   - the existing ×1.4 checks on `camDist`, `camH`, `camAhead`, `camUp` and the equal `camRate` stay as they are.
3. GREEN:
   - `heli.js:97` `chaseGoal`: `const dist = cfg.camDist * (1 + Math.min(0.25, speed * 0.01)) + speed * (cfg.camSpeedDist ?? 0.1)`,
     with a one-line comment: `#2015: camSpeedDist -- metres of pull-back per m/s; the jet's 0.03 keeps it in frame at 175 m/s`.
   - `jet.js`: `const CAM_SPEED_DIST = 0.03;   // 0.1 x 50 / 175: the Cub's pull-back per m/s scaled by the top-speed ratio`
     and `scaled` adds `camSpeedDist: CAM_SPEED_DIST`. Update the comment above `CAM_SCALE` to say the static
     distances are ×1.4 and the speed term is the Cub's scaled by 50/175.
4. Run `node --test tests/heli.test.mjs tests/jet.test.mjs tests/camera.test.mjs`.

### Task 3: the afterburner plume and glow

**Files:** `venommesh.js`

No node test (venommesh.js is three.js); Task 5 pins it in the browser.

1. In `jetFlame(cfg)` (venommesh.js:280-293):
   - `FLAME` becomes `{ outer: { r: 0.40, len: 5.0, colour: 0xff8a2a, opacity: 0.8 }, core: { r: 0.22, len: 2.8, colour: 0x6ab8ff, opacity: 0.95 } }`.
     Update the comment: the plume runs past the booms' end (x −4.5) and the tailplane (x −4.3) so it shows from the
     side and the drone; from astern it is end-on, which is what the glow is for.
   - After the loop, `group.getObjectByName('jetflame-core').renderOrder = 1;` (the blue core draws after the orange
     shell from every angle; both are `depthWrite: false`).
   - Add the glow: a `THREE.Sprite` named `jetflame-glow` with
     `new THREE.SpriteMaterial({ map: glowTexture(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })`,
     `scale.set(GLOW.size, GLOW.size, 1)` with `GLOW = { size: 2.2, aft: 0.4 }`, `position.y = GLOW.aft` (the group's
     +y is aft). `glowTexture()` draws a 64×64 canvas radial gradient (`#fff1c8` at 0, `#ff8a2a` at 0.45,
     `rgba(255,138,42,0)` at 1) into a `THREE.CanvasTexture`, built once (module-level cache) since the twin is built
     once per page.
2. `buildVenomJet` is unchanged (it already adds the flame group and sets `userData.flame`).
3. Sanity: `node --check venommesh.js`.

### Task 4: wire the dial and the plume hook in game.js and index.html

**Files:** `game.js`, `index.html`

1. `index.html:735`: the label group `<g fill="#f5efe0" font-family=...>` gets `id="speedolabels"`. Nothing else in the
   SVG changes.
2. `game.js`:
   - Import: `import { DIALS, dialLabels, needleAngle } from './speedo.js';   // #2015: the HUD dial's scales`.
   - `HUD` (game.js:4742) gets `dial: null`.
   - Add next to `hud()`:

```js
// #2015: the dial the boarded vehicle reads -- the jet's 0-1200, everything else 0-240; the seven label texts are
// rewritten once per change, the face and bands are shared
function hudDial() { return PLANE.on && PLANE.kind === 'venom' ? DIALS.jet : DIALS.road; }
function applyDial(dial) {
  if (HUD.dial === dial) return;
  HUD.dial = dial;
  const texts = $('speedolabels').children;
  dialLabels(dial).forEach((t, i) => { texts[i].textContent = t; });
}
```

   - In `hud()` (game.js:10053), replace
     `$('needle').setAttribute('transform', \`rotate(${-135 + clamp(kmh / 240, 0, 1) * 270} 150 150)\`)` with
     `const dial = hudDial(); applyDial(dial); $('needle').setAttribute('transform', \`rotate(${needleAngle(kmh, dial)} 150 150)\`)`.
   - `__mm.planeNitro` (game.js:9035) adds
     `plume: (f => f ? { glow: !!f.getObjectByName('jetflame-glow')?.visible, len: f.getObjectByName('jetflame-outer')?.geometry.parameters.height ?? null } : null)(PLANE.group?.userData.flame)`
     (the Cub's flame is a bare mesh with no children, so it reports `{ glow: false, len: null }`).
   - `__mm.hud()` (game.js:6154) adds `dial: HUD.dial?.max ?? null, labels: [...$('speedolabels').children].map(t => t.textContent), needle: $('needle').getAttribute('transform')`.
3. `node --check game.js`, then `node --test tests/*.test.mjs` (strings/source tests grep both files).

### Task 5: browser test and changelog

**Files:** `tests/test_venom_flight.py`, `CHANGELOG.md`

1. Commit and push the branch first (slow verification follows).
2. Add `test_jet_dial_plume_and_chase_distance(server)` to `tests/test_venom_flight.py`, reusing `open_page`,
   `board_at`, `plane`, `plane_pose`, `plane_sim`, `CAM_STEP` and `wait_frames`. One page:
   - Before boarding: `hud = page.evaluate("() => window.__mm.hud()")`; `road_labels = hud["labels"]`.
   - `board_at(page, VENOM_AT[0], VENOM_AT[1] + 12)`; `plane_pose(x=-1300, z=4200, th=-math.pi/2, agl=300, v=175, throttle=1)`;
     `wait_frames(page, 2)`; `jet_hud = __mm.hud()`.
   - Chase distance: `page.evaluate(CAM_STEP, 600)` (10 s of camera easing at v 175, `PLANE.cam` was cleared by
     `planePose`), then `cam = __mm.cam()`; `chase_d = math.hypot(*cam["d"])`.
   - Plume: `lit = sim_with_nitro(page, 1)`; `plume = lit["nitro"]["plume"]`. Then `plane_sim(page, 1, ["KeyW"])`
     (N released) and `off = __mm.planeNitro()`.
   - Out: `plane_pose` to `boarded["stand"]` with `agl=0, v=0`, press E, `wait_frames(page, 2)`, `out_hud = __mm.hud()`.
   - Asserts: `road_labels == ["0","40","80","120","160","200","240"]`;
     `jet_hud["labels"] == ["0","200","400","600","800","1000","1200"]` and `jet_hud["dial"] == 1200`;
     the needle angle parsed from `jet_hud["needle"]` (`rotate(<a> 150 150)`) is within 1.5° of
     `-135 + 630/1200*270` (the frame's kmh is `v*3.6` = 630 at v 175; allow drift from the two sim frames);
     `abs(chase_d - 22.75) < 0.6`; `plume == {"glow": True, "len": 5}`; `off["flame"] is False and off["plume"]["glow"] is False`;
     `out_hud["labels"] == road_labels` and `out_hud["dial"] == 240`; `not errors`.
3. Run only this file: `pytest tests/test_venom_flight.py -x` (PW_CDP_ENDPOINT from direnv). Then `tests/test_plane.py`
   and `tests/test_venom.py` once (shared plane code, shared venommesh.js). No new Playwright file, so
   `tests/shard_durations.json` is untouched.
4. CHANGELOG under `[Unreleased]` → `### Fixed`, newest first. Timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `<ts>` In der **Venom** reicht der **Tacho** jetzt bis 1200 km/h, der **Nachbrenner** auf <kbd>N</kbd> ist eine richtige Flamme mit Glut am Düsenrohr, und die Verfolgerkamera bleibt bei Tempo näher am Jet.
  - en: In the **Venom** the **speedometer** now reads to 1200 km/h, the **afterburner** on <kbd>N</kbd> is a real flame with a glow at the jet pipe, and the chase camera stays closer to the jet at speed.
```

### Task 6: verify

**Files:** none (verification only)

- `node --test tests/*.test.mjs` passes.
- `tests/test_venom_flight.py`, `tests/test_plane.py`, `tests/test_venom.py` pass on the GPU browser.
- `pytest tests/test_world_fingerprint.py` passes with no re-recording.
- One screenshot each of the chase, side and drone view at 175 m/s with N held (GPU browser, 1920×1080, as in the
  spec's Findings): the jet spans about a quarter of the chase frame, the glow is a bright disc at the pipe, the plume
  shows past the tail in the side and drone views. Attach to the PR.
- `git diff --stat` touches only Tasks 1–5's files.
