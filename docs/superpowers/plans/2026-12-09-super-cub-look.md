# A readable Super Cub at Schupfart (#1629): implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development or superpowers:executing-plans.

**Goal:** The Cub at Schupfart becomes a yellow Cub with a black lightning stripe and real proportions, gets a close plane chase camera, <kbd>J</kbd> parks the car behind its left wingtip, and the hangar row next to it gets a hall facade. No flight, physics or `CUB` change.

**Architecture:** New pure `cubshape.js` (section/stripe/fin tables + the fuselage loft as plain arrays, node-tested); `planemesh.js` builds the five meshes from it. `PLANE_CAM` in `plane.js` is passed as `cfg` to the existing `heliChaseFrom/heliChaseStep`. The hangar rule is `flatWallRole/flatWallTile` in the pure `facadetiles.js`. `landmarks.js` gets the new `jump`/`look`.

**Tech Stack:** Vanilla JS ES modules, three.js (browser only), `node --test`, Playwright (pytest).

**Spec:** `docs/superpowers/specs/2026-12-09-super-cub-look-design.md` (every coordinate, colour and value; this plan repeats only what a task needs).

## Global Constraints

- Use Test-Driven Development for every task: write a failing test first, watch it fail, implement minimally to pass, verify green.
- `grep -n "<name>" game.js` before every new top-level name or import (`PLANE_CAM`, `flatWallRole`, `flatWallTile`, `HALL_IDS`): a colliding import name kills the module and every browser test times out at 240 s.
- `CUB`, `PLANE`, `STAND`, `RUNWAY`, the flight model and `tests/plane.test.mjs:159` (`groundPitch` from `CUB`) do not change. `drawCalls <= 5` stays (five meshes, one material each; yellow and black are vertex colours of the airframe).
- No `rr()`/`rnd()` in new code; `game.js:1569` (the flat branch's one `rr()` draw) is not touched. No logo, name or registration on the model. `data/world_hochrhein.json` and the pipeline are not edited.
- Node tests like CI: `bash -c 'node --test tests/*.test.mjs'`. Browser tests only targeted, in the foreground, after commit + push: `tests/test_plane.py` and `tests/test_jump.py -k flugplatz`. Never the full suite. No screenshot step (the user looks live).
- CHANGELOG by hand, German, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'` at implementation time; never `git cliff -o`.
- Branch `feat/1629-cub-look` from `main`; conventional commits with `(#1629)`.

## Review Focus

- The fuselage loft: a row at every section x *and* every stripe knot x, stripe quads black, everything else yellow, stripe inside the section everywhere, flat caps closed, `computeVertexNormals` after merging.
- `planeCamera` passes `PLANE_CAM` to **both** calls; the `groundH + 3` clamp stays.
- The J point is inside 12 m of the stand (else `jumpTo` snaps to a road), `look` is not the stand.
- `flatWallRole` reproduces today's role and tile for every building except `HALL_IDS`; the `rr()` line is unchanged.

---

### Task 1: plane chase camera config

**Files:** `plane.js`, `tests/plane.test.mjs`, `game.js` (`planeCamera`, `game.js:6257`).
```js
// plane.js
export const PLANE_CAM = { camDist: 10, camH: 3, camAhead: 4, camUp: 2.2, camRate: 8.5, camSpeedRate: 3 };   // #1629: own chase cam, passed as cfg to heliChaseFrom/heliChaseStep
```
- [ ] Tests in `tests/plane.test.mjs` (import `PLANE_CAM`; import `HELI, heliChaseFrom, heliChaseStep` from `../heli.js`): `PLANE_CAM` deep-equals the object above and `PLANE_CAM.camDist < HELI.camDist`, `PLANE_CAM.camH < HELI.camH`; from `heliChaseFrom({ x: 20, y: 10, z: 20 }, p, th, PLANE_CAM)` with `p = { x: 0, y: 0, z: 0 }`, `th = 0.7`, 600 steps of `heliChaseStep(c, p, th, 0, 1/60, PLANE_CAM)` end with `pos` within 0.05 of `(-10·cos th, 3, -10·sin th)` and `look` within 0.05 of `(4·cos th, 2.2, 4·sin th)`; the same with `v = 50` ends with `hypot(pos.x, pos.z)` within 0.1 of 17.5 (`10 · 1.25 + 5`).
- [ ] Run `node --test tests/plane.test.mjs`: fails (`PLANE_CAM` undefined). Add `PLANE_CAM` to `plane.js` (after `CUB`). Green.
- [ ] `game.js`: add `PLANE_CAM` to the `./plane.js` import (`game.js:17`); `planeCamera`: `heliChaseFrom(camPos, P, P.th, PLANE_CAM)` and `heliChaseStep(PLANE.cam, P, P.th, PLANE.st.v, dt, PLANE_CAM)`; keep `Math.max(c.pos.y, groundH(...) + 3)`; update the comment (`#1629: own close chase cam`).
- [ ] Node tests green. Commit `feat(plane): close plane chase camera via PLANE_CAM (#1629)`.

### Task 2: J lands behind the left wingtip

**Files:** `landmarks.js:37`, `tests/landmarks.test.mjs:100,317`, `tests/test_plane.py` (test 1), `tests/test_jump.py:552` (unchanged, check only).
- [ ] `tests/landmarks.test.mjs:317`: expect `j: [-1117.3, 4684.8], look: [-1117.4, 4656.8], draw: [-1014.6, 4716.9]` (comment: `#1629: J parks 7 m behind and 7.5 m left of the stand, looking 20 m ahead of the plane`). Line 100 (`draw`) stays. Run: fails.
- [ ] `landmarks.js:37`: `jump: [-1117.3, 4684.8], look: [-1117.4, 4656.8]`, `draw` unchanged; replace the `#1430: J lands 10 m east…` comment with the #1629 one. Green.
- [ ] `tests/test_plane.py::test_j_lands_beside_the_plane_and_e_boards_it`: keep `< 12`; add `assert math.hypot(c["x"] + 1117.3, c["z"] - 4684.8) < 1.0, "the car lands on the apron point itself, no road snap"` and `assert math.hypot(c["x"] - STAND[0], c["z"] - STAND[1]) > 8`. `tests/test_jump.py:552` (`< 12`) holds at 10.26 m: leave it, note `#1629: 10.3 m` in its comment on `stand`. The browser run comes in Task 5.
- [ ] Node tests green. Commit `feat(plane): J parks the car behind the Cub's left wingtip (#1629)`.

### Task 3: hangar facade

**Files:** `facadetiles.js`, `tests/facadetiles.test.mjs`, `game.js:24` (import), `game.js:1574`.
```js
export const HALL_IDS = new Set([57688327]);   // #1629: the Schupfart hangar row (OSM w57688327), a hall under 8 m
export function flatWallRole(b): 'hallBand' | 'hall' | 'wall';   // industrial → hallBand; Math.max(b.h, 3) > 8 or HALL_IDS → hall; else wall
export function flatWallTile(role, wallH): [number, number];      // hall → [8, wallH], else [4, 3]
```
- [ ] Tests in `tests/facadetiles.test.mjs` (`B` helper exists): `flatWallRole(B({ palette: 'industrial', roof: 'flat', h: 5 }))` → `'hallBand'`; `B({ roof: 'flat', h: 9 })` → `'hall'`; `B({ roof: 'flat', h: 5.1 })` → `'wall'`; `B({ id: 57688327, roof: 'flat', h: 5.1 })` → `'hall'`; `B({ roof: 'flat', h: 2 })` → `'wall'` (the 3 m floor keeps today's `h` logic); `flatWallTile('hall', 6.2)` → `[8, 6.2]`, `flatWallTile('wall', 6.2)` and `('hallBand', 6.2)` → `[4, 3]`; `HALL_IDS.has(57688327)`. Run: fails.
- [ ] Implement in `facadetiles.js` (ids are numbers in the world file, like `bodenacker6.js:17`). Green.
- [ ] `game.js:24`: add `flatWallRole, flatWallTile` to the `./facadetiles.js` import. `game.js:1574` (the last `else extrudeFootprint(...)` of the flat branch): `const role = flatWallRole(b); extrudeFootprint(b.ring, base, wallH, b.fc ? col(b.fc) : wc, role, b.rc ? col(b.rc) : col(ind ? INDUSTRIAL.roof : '#8f8a84'), flatWallTile(role, wallH));` — roof colour and the `rr()` draw above stay as they are. Comment: `#1629: HALL_IDS draw as a hall`.
- [ ] Node tests green. Commit `feat(world): the Schupfart hangar row draws as a hall (#1629)`.

### Task 4: the model — pure shape tables and loft, then the meshes

**Files:** create `cubshape.js`, `tests/cubshape.test.mjs`; rewrite `planemesh.js` (keep `buildRunwayMarks` byte-identical).
```js
// cubshape.js (pure, no three.js) -- numbers from the spec §2
export const PAINT = { yellow: 0xf5c518, black: 0x15161a, glass: 0x334452, metal: 0x9aa0a6, tyre: 0x141414, prop: 0x2a2a2a };
export const SECTIONS = [[2, 0.98, 1.58, 0.30], [1.3, 0.90, 1.68, 0.36], [0.9, 0.88, 1.40, 0.38], [-0.3, 0.86, 1.40, 0.38], [-1, 0.86, 1.78, 0.38], [-2.5, 1.00, 1.66, 0.27], [-3.8, 1.18, 1.56, 0.16], [-4.8, 1.30, 1.50, 0.06]];   // [x, y0, y1, hw], nose first
export const STRIPE = [[2, 1.18, 1.34], [0.6, 1.18, 1.34], [0, 0.98, 1.14], [-4.8, 1.38, 1.46]];   // [x, lo, hi]
export const FIN = [[-3.75, 1.56], [-4.3, 2.3], [-4.6, 2.68], [-4.85, 2.74], [-5.05, 2.6], [-5.12, 2.15], [-5.08, 1.62], [-4.85, 1.5]];   // side view, thickness 0.07
export const WING = { x0: -1.1, x1: 0.5, t: 0.18, tip: 0.8, tipChord: 1.0 };
export const TAILPLANE = { root: [-5.05, -3.95], tip: [-4.9, -4.1], halfSpan: 1.6, y0: 1.46, y1: 1.52 };
export function sectionAt(x): { y0, y1, hw };   // linear between SECTIONS
export function stripeAt(x): { lo, hi };        // linear between STRIPE knots
export function loftFuselage(): { position: number[], color: number[] };   // flat triangle soup: rows at every section and knot x; 4 sides (side quads split at lo/hi, black between), nose and tail caps; colours as r,g,b in 0..1
```
- [ ] Tests in `tests/cubshape.test.mjs`: `sectionAt(-4.8).hw < sectionAt(-1).hw / 4` and `sectionAt(2).hw < sectionAt(-1).hw` (taper both ways); for x in 2..-4.8 step 0.1 `stripeAt(x).lo > sectionAt(x).y0 + 0.02` and `stripeAt(x).hi < sectionAt(x).y1 - 0.02`; `Math.max(...FIN.map(p => p[1])) === 2.74` and `≥ sectionAt(-3.75).y1 + 1.1`; fin top at rest `-4.85·sin(PLANE.groundPitch) + 2.74·cos(PLANE.groundPitch)` within 0.05 of 1.77 and below `CUB.wingY`; `loftFuselage()`: `position.length % 9 === 0`, `color.length === position.length`, the set of distinct colour triples (rounded to 3 decimals) has exactly 2 members equal to `PAINT.yellow` and `PAINT.black` converted as `(hex >> 16 & 255) / 255` etc., at least one black triangle and more yellow than black triangles; every position x within `[-4.8, 2]`, y within `[0.86, 1.78]`, `|z| ≤ 0.38`; `PAINT` has no `cream`/`red` key. Run: fails (no module).
- [ ] Implement `cubshape.js`. Green. Commit `feat(plane): pure Cub shape tables and fuselage loft (#1629)`.
- [ ] `planemesh.js`: import `PAINT, SECTIONS, STRIPE, FIN, WING, TAILPLANE, loftFuselage` from `./cubshape.js`; remove `CREAM`, `RED`, `taper()`; `airframe()` merges: the loft (`BufferGeometry` from `loftFuselage()` with `position` + `color` attributes, `computeVertexNormals()`), the wing (`box(WING.x0, WING.x1, wingY − t/2, wingY + t/2, span)` with the outer `tip` metres per side pulled to `tipChord` by moving trailing-edge vertices with `|z| > half − tip` to `x = WING.x1 − tipChord`), the tailplane (`box` over `root` × `2·halfSpan` with `|z| > halfSpan − 0.05` vertices clamped into `tip`), the fin (`THREE.ExtrudeGeometry(new THREE.Shape(FIN points as (x, y)), { depth: 0.07, bevelEnabled: false })` translated to z −0.035) — all `painted(..., PAINT.yellow)`; `bare()` removes `uv` as today so `mergeGeometries` sees `position/normal/color` on every part. `glass()`: windshield `box(0.6, 1.3, 1.6, 1.92, 0.72)` sheared (`p.x −= (p.y − 1.6) / 0.32 · 0.7`), cabin `box(-1, 0.9, 1.4, 1.88, 0.8)`. `metal()` unchanged. `tyres()`: main width 0.34. Materials from `PAINT` (`tyre` 0x141414). `buildCub()` keeps five meshes, `userData.prop`, `rotation.order = 'YZX'`.
- [ ] Browser sanity without Playwright: `python3 -m http.server 8000` + a quick `node -e` is not possible (three.js); instead `node --check planemesh.js` and rely on Task 5's `test_plane.py` (`drawCalls <= 5`, `shown`, `errors == []` cover a failed merge). Commit `feat(plane): yellow Cub with a black lightning stripe, lofted fuselage, tall fin (#1629)`.

### Task 5: CHANGELOG, push, targeted browser run

**Files:** `CHANGELOG.md`.
- [ ] `CHANGELOG.md` `[Unreleased]` → `### Changed` (create the section if missing, newest first), timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`:
  ``- `<ts>` Das **Flugzeug** in Schupfart ist jetzt gelb mit schwarzem Blitz und hat Rumpf, Leitwerk und Räder, die man erkennt; die **Kamera** sitzt näher dran, <kbd>J</kbd> stellt das Auto schräg hinter die linke Flügelspitze, und die Halle daneben sieht aus wie ein **Hangar**.``
- [ ] `bash -c 'node --test tests/*.test.mjs'` green. Commit `docs(changelog): readable Super Cub (#1629)`, push.
- [ ] Foreground, generous timeout (≥ 20 min): `python -m pytest tests/test_plane.py "tests/test_jump.py::test_flugplatz_schupfart_is_listed_and_jumpable" -x`. Expected: all pass (`drawCalls <= 5`, car within 1 m of the J point, no page errors). A failure in `test_j_lands…` on the 1 m check means the J point snapped to a road: re-check the point is inside 12 m of `STAND`.
- [ ] Open the PR against `main` (title `feat(plane): readable Super Cub, close chase cam, hangar facade (#1629)`), body per the repo template, `Closes #1629`.
