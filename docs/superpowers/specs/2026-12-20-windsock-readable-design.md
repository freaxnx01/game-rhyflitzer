# Readable windsock and a wind board at Schupfart (#2330)

Follow-up to #2183 (`docs/superpowers/specs/2026-12-19-windsock-design.md`). The maintainer's four decisions are fixed (see the issue); this spec only pins the geometry, the curves and the texts.

## Facts from the code

- `RUNWAY` (plane.js:21): `a = [-1523.8, 4700.6]`, `b = [-1014.3, 4556.7]`, width 30. Roll direction `u = (b-a)/|b-a| = (0.9622, -0.2718)`, bearing about 074 deg (x east, z south).
- Take-off positions come from `endPose(RUNWAY, end, 25)` (wind.js:35): end `'07'` stands 25 m inside `a`, heading `u`; end `'25'` stands 25 m inside `b`, heading `-u`. `intoWindEnd` picks the end (wind.js:26); `planeStartPose` (game.js:9100) uses it for the Cub.
- Left of the cockpit, looking along `(dx, dz)` with z south, is `(dz, -dx)`. At `'07'` that is `(-0.2718, -0.9622)`, the north side. At `'25'` it is `(0.2718, 0.9622)`, the south side.
- Today's sock (`buildWindsock`, game.js:9053) stands at the runway centre, 22 m on the south side, 6 m mast, 2.2 m cone with vertex colours that blend (game.js:9042). `SOCK.droopMinV = 6` (wind.js:44).
- The plane's stand `STAND = (-1112, 4676)` (plane.js:22) is about 92 m south of the centre line. The player arrives there on foot or by car (`planeNear`, game.js:9083).
- The cable-car station board (`stationBoard`, game.js:2065) is the model for a free-standing board: a textured plane on two posts, in `signs` (or `ERA.group` when `ERA_COLLECT`).

## Design

### Pure rules (`wind.js`, node-tested)

- **Droop curve.** `SOCK.droopMinV = 4`. `sockLift(speed) = 1 - (1 - min(speed / 4, 1))^2` (ease-out), `droop = 1 - lift`. At 1 m/s lift is 0.44 (clearly up and downwind), at 2 m/s 0.75, at 4 m/s and above 1 (horizontal). Gust flutter keeps its own scale, new `SOCK.gustScale = 6`, so it does not change.
- **Sock bend.** `sockSpine(droop, flutter, segments, length)` returns the centre line as points `{ x, y }` in the sock's local frame (mouth at the origin, +x downwind). Each segment's pitch is `-(droop * pi/2) * k(i)` with `k` growing from 0.35 at the mouth to 1 at the tip, so a limp sock sags along its length, a stretched one is straight. `flutter` is added to the tip half.
- **Sock placement.** `sockPlacement(runway, end, { setback: 30, lateral: 20 })` returns `{ x, z }` on the left of that end's take-off position: `endPose(end)` shifted by `setback - 25` along the roll direction, then `lateral` m to the left `(dz, -dx)`. The sock stands 20 m left of the centre line (5 m outside the 30 m strip edge). One sock per end, so both are always built.
- **Board placement.** `boardPlacement(runway, stand)` returns `{ x, z, yaw }`: the point on the runway's stand side (the side `stand` is on), 28 m from the centre line, at the stand's along-track position, facing the stand. About 64 m north of the plane, on the way to the strip. Medium confidence on the free ground, the implementer verifies with `__mm.rayHits` and moves the lateral value if a hangar or fence is in the way.
- **Board text.** `windBoardLines(wind, lang, ageMs)` returns `{ title, wind, takeoff }`:
  - a reading younger than 30 min: `Wind 2 m/s aus OSO` / `Start auf Piste 25 (gegen den Wind)`; en `Wind 2 m/s from ESE` / `Take off on runway 25 (into the wind)`. Compass in 8 points (de N NO O SO S SW W NW, en N NE E SE S SW W NW), speed rounded.
  - speed under 0.5 m/s: `Windstill` / `Calm`, take-off line `Start auf beiden Pisten` / `Either runway`.
  - no reading (null, or older than 30 min): `Kein aktueller Windwert` / `No current wind reading`, no take-off line, never a number.

### Meshes (`game.js`)

- **Sock.** One mesh per sock, a tube of 26 rings (5 bands of 4 segments, each inner band edge a double ring so the colour edge is hard). Length 3.5 m, mouth radius 0.45 m, tip radius 0.29 m (64 percent), open at both ends, `DoubleSide`, colours orange-red `#e8541c` / white `#f2f2ee`. Vertex positions are rewritten from `sockSpine` each frame while the pose changes. The mouth sits on a thin steel ring (torus) at the top of a grey 6 m mast, the sock hangs off one side of the ring. Two socks: `WIND.socks = [{ end, group, yawPivot, mesh }]`.
- **Board.** Two posts and a 3.0 x 1.6 m face like `stationBoard`, a `CanvasTexture` redrawn only when `windBoardLines` text changes (checked on each `refreshWind` result and on `gg-langchange`; staleness check once per second in `stepWindsock`). Dark blue face, white text, 3 lines.
- Everything goes into `ERA.group` (absent in 1952). The old mid-runway sock is removed.
- Hooks: `__mm.windsocks()` returns `[{ end, x, z, yaw, droop }]`, `__mm.windBoard()` returns `{ x, z, yaw, lines }`.

### Gotcha (TDZ)

The world build runs above `const NET`. Building the socks and board is fine there (like `buildWindsock` today). Anything that reads `NET` (`refreshWind`, `NET.session`) must start after `endLoading()`, game.js:11135. The board redraw must not touch `NET`, it is driven by `WIND.cur` and `WIND.at`. `WIND.at = Date.now()` is set where `WIND.cur` is set, and the `setWind` hook sets it too.

## Out of scope

Real wind-driven sound, a second board, gusts on the board, multiplayer sync of wind (`NET.session` still skips the fetch).

## Tests

- Node: droop curve, spine, both placements (left side per end, 20 m offset, 30 m along), board text incl. calm, no reading and stale.
- Playwright (targeted, `tests/test_plane_wind.py`): after boarding at each end the sock for that end is left of the plane (cross product sign) and in front within 60 m; light wind 1.5 m/s gives a droop under 0.7; `__mm.windBoard().lines` has the no-reading text offline and `Wind` text after `setWind`.
- `tests/test_world_fingerprint.py` changes: meshes are added, so re-record in two passes (`RECORD_WORLD_FINGERPRINT=1`, then `=2`) and commit the baselines.
