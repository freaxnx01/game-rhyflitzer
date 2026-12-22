# Readable windsock and wind board (#2330) Implementation Plan

Spec: `docs/superpowers/specs/2026-12-20-windsock-readable-design.md`. Buildless vanilla JS, TDD with node for the pure parts.

**Process rules for the implementer**
- Commit and push the branch and open the draft PR BEFORE any Playwright run. A previous run lost its work when the token expired.
- Run the Playwright check in the foreground, targeted: only `tests/test_plane_wind.py`. Not the full suite.
- TDZ gotcha: the world build runs above `const NET`. Building meshes there is fine. Anything reading `NET` starts after `endLoading()` (that is why `refreshWind` starts at game.js:11135). The board redraw must not read `NET`.

### Task 1: Pure rules in wind.js (TDD)

**Files:** `wind.js`, `tests/wind.test.mjs`

- [ ] Write failing tests first: `sockLift` (0 at 0 m/s, about 0.44 at 1, 0.75 at 2, 1 at 4 and 8); replace the old `droopMinV` 6 tests (`SOCK.droopMinV` becomes 4, add `SOCK.gustScale = 6` for the gust term); `sockSpine` (limp sags more near the tip, droop 0 is straight, point count); `sockPlacement` for `'07'` (north side, 20 m from the centre line, 30 m in from `a`) and `'25'` (south side, near `b`); `boardPlacement(RUNWAY, STAND)` (stand side, 28 m from the centre line, yaw faces the stand); `windBoardLines` de and en with a reading, calm (under 0.5), `null`, and a reading older than 30 min.
- [ ] Implement in `wind.js` (left = `(dz, -dx)` of the roll direction; compass 8 points; STALE 30 min). Export `STALE_MS`.
- [ ] Run `node --test tests/wind.test.mjs`, all green.
- [ ] Commit `feat(wind): readable sock curve, placements and board text (#2330)`.

### Task 2: Strings

**Files:** `strings.js`

- [ ] Add de and en keys for the board title (`Wetter Flugplatz` / `Airfield weather`), the take-off and calm lines if `windBoardLines` takes them from `strings.js` (keep `windBoardLines` pure: pass the strings in, or keep the texts in `wind.js` like `windText`; follow `windText`). Add only what is used.
- [ ] Run the existing strings test (`node --test tests/` file that checks de/en key parity), green.
- [ ] Commit.

### Task 3: Sock mesh and two socks

**Files:** `game.js`

- [ ] Replace `sockConeMesh` and `buildWindsock` (game.js:9042-9063) with a banded open tube: 5 bands x 4 segments, double ring at each inner band edge, 3.5 m long, mouth r 0.45, tip r 0.29, colours orange-red / white / orange-red / white / orange-red, vertex colours, `DoubleSide`. Positions from `sockSpine`. Grey 6 m mast, steel ring at the top, sock hanging off one side of the ring.
- [ ] Build one sock per end at `sockPlacement(RUNWAY, end)`, ground from `WV.heightAt`, into `ERA.group`. `WIND.socks = [{ end, yawPivot, mesh, group }]`; drop `WIND.group/yawPivot/droopPivot` and fix their other users (grep `WIND.`).
- [ ] `stepWindsock`: pose from `sockPose`, apply yaw to both pivots, rewrite vertices from `sockSpine` only when `droop` or `flutter` changed.
- [ ] Hook `__mm.windsocks()`. Commit and push now, open the draft PR (title `feat(plane): readable windsock at the runway start and a wind board at Schupfart`, `Closes #2330`).

### Task 4: Wind board

**Files:** `game.js`

- [ ] `buildWindBoard()` called next to the socks in `buildPlane`: two posts and a 3.0 x 1.6 m face at `boardPlacement(RUNWAY, PLANE_STAND)`, modelled on `stationBoard` (game.js:2065), `CanvasTexture` with 3 text lines, into `ERA.group`.
- [ ] `WIND.at = Date.now()` wherever `WIND.cur` is set (`refreshWind`, `__mm.setWind`). Redraw when the text of `windBoardLines(WIND.cur, GG_LANG, Date.now() - WIND.at)` changes: after each refresh, on `gg-langchange`, and on a 1 s check in `stepWindsock`. No `NET` access.
- [ ] Check with `__mm.rayHits` that the spot is free ground; move `lateral` in `boardPlacement` (and its test) if a hangar, fence or the apron road is in the way. Hook `__mm.windBoard()`. Commit, push.

### Task 5: Playwright (targeted) and fingerprints

**Files:** `tests/test_plane_wind.py`, `tests/world_fingerprint/`

- [ ] In `test_plane_wind.py` replace any assertion tied to the old mid-runway sock. Add: boarding with `setWind` from 250 and from 70, the sock for that end is left of the plane (cross product of heading and offset) and within 60 m ahead; at 1.5 m/s `windsocks()[0].droop < 0.7`; `windBoard().lines` offline has the no-reading text, after `setWind` it contains `Wind`.
- [ ] Meshes were added, so the world fingerprint changes: re-record with `RECORD_WORLD_FINGERPRINT=1 python -m pytest tests/test_world_fingerprint.py -q`, then pass `=2` (marks unstable keys), and commit the baselines. This is expected, not a regression.
- [ ] Run only `tests/test_plane_wind.py` in the foreground (GPU browser via `PW_CDP_ENDPOINT`, SwiftShader as fallback only).

### Task 6: CHANGELOG

**Files:** `CHANGELOG.md`

- [ ] Under `[Unreleased]` / `### Added`, newest first, with `TZ=Europe/Zurich date '+%F %H:%M'`, German with an indented `- en:` line, bold keywords, e.g. `- \`<time>\` Der **Windsack** sieht jetzt aus wie ein echter, mit fünf **Streifen**, und steht an jedem Pistenende links vom Start; eine **Windtafel** am Flugplatz zeigt Stärke, Richtung und die Startpiste.` and `  - en: The **windsock** now looks like a real one with five **bands**, and one stands left of each runway end; a **wind board** at the airfield shows strength, direction and the take-off runway.`
- [ ] Mark the PR ready after CI is green. Commit, push.
