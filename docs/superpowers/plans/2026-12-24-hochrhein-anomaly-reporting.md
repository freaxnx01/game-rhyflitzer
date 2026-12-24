# Hochrhein anomaly reporting (#2633) Implementation Plan

> **For agentic workers:** implement task by task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** key X and the Hochrhein patrol report to the anomaly service, with a new `roadGap` check for floating carriageways.

**Architecture:** the pure check lives in `patrolchecks.js` over `groundgap.js`. A new pure `anomalypose.js` holds the service
URL allowlist, the `?at=` link and the ids, shared with the Zürich PoC. `game.js` queues findings and posts them through Part
A's `anomalyreporter.js` in the task that rendered the frame. Part A's runner script gets a per-game table.

**Tech Stack:** buildless ES modules, `node --test`, pytest + Playwright on the GPU browser, Python stdlib.

**Spec:** `docs/superpowers/specs/2026-12-24-hochrhein-anomaly-reporting-design.md`

## Global Constraints

- **Stop first if** `git cat-file -e origin/main:anomalyreporter.js` fails: Part A (PR#2634) is not merged. Do not copy its files.
- Part A's names below were read from its unmerged branch. Anchor on function names; if one was renamed, follow `main`.
- `game.js` has very long single lines: comments on them are `/* */`, never `//`. Grep a new top-level name before adding it.
- World queries go through `WV` / `GGRID_H` (`tests/worldaccess.test.mjs`).
- No package, no bundler, no new check besides `roadGap`, no change under `tools/anomaly-receiver/`.
- Thresholds are `GAP_OK` 0.1 m and `GAP_WARN` 0.3 m, imported from `groundgap.js`, never repeated.
- Pipeline agents write the browser tests but do not run them (`SoftwareGlBlocked`); the PR's `Tests` run is their evidence.
- The token never goes into a URL, a log line or the console.

## Review Focus

- A visitor with no service configured: no request leaves the page, X only saves the photo (Task 4).
- `?reportservice=https://evil.example`: ignored, no request (Task 3).
- The service is down or answers 401: the patrol drives on and the finding stays in the list (Task 4).
- A finding restored from localStorage is measured again: it is reported, not swallowed (Task 4).
- `?at=` with garbage or two numbers: the normal start, no NaN position (Task 3).

---

### Task 1: `roadGap` as a pure check

**Files:** `patrolchecks.js`, `tests/patrolchecks.test.mjs`

**Interfaces:**
- Produces: `gapCells({ cx, cz }, reach) -> [{ x, z, id }]` (centres of the `PATROL_CELL` squares whose centre is within reach),
  `checkRoadGap(cell, heights) -> finding | null`, `gapSeverity(value) -> 'error' | 'warning'`, `isReportable(finding) -> boolean`.
- `heights` is `groundgap.js`'s `{ surf, top, ground, beside? }`.

If #2504 has landed and `edgeFindings` / kind `edge` is on `main`, **replace** it with this (kind, label, limit, tests); never keep both.

- [ ] **Step 1: Write the failing tests.** `patrolLimits_coverEveryKindInPanelOrder` pins the kind list; extending it is the
  intended RED for the new kind, not a test bent to pass:

```js
test('patrolLimits_coverEveryKindInPanelOrder', () => {
  assert.deepEqual(PATROL_KINDS, ['house', 'water', 'deck', 'road', 'roadGap', 'fall', 'sunk', 'stuck']);
  assert.equal(PATROL_LIMITS.road, SCAN.tol);
  assert.equal(PATROL_LIMITS.roadGap, GAP_OK);
  assert.ok(PATROL_KINDS.filter((k) => k !== 'stuck').every((k) => Number.isFinite(PATROL_LIMITS[k])));
});

// a road along x, |z| <= 2, inside the cell 0..24 x -24..0 shifted to its middle
const strip = (top, ground) => ({ surf: (x, z) => (Math.abs(z + 12) <= 2 ? top : NaN), top: () => top, ground });
const CELL = { x: 12, z: -12, id: cellId(12, -12) };

test('checkRoadGap_schulhausstrasseBefore2628_error', () => {   // #2620: ribbon 19.59 m, drawn ground 15.71 m
  const f = checkRoadGap(CELL, strip(19.59, () => 15.71));
  assert.equal(f.kind, 'roadGap');
  assert.equal(f.id, CELL.id);
  assert.ok(Math.abs(f.value - 3.88) < 1e-9);
  assert.equal(gapSeverity(f.value), 'error');
});

test('checkRoadGap_largestGapOfTheCell_atItsSpot', () => {
  const f = checkRoadGap(CELL, strip(2, (x) => (Math.abs(x - 20) < 0.1 ? 1 : 1.8)));
  assert.ok(Math.abs(f.value - 1) < 1e-9);
  assert.equal(f.x, 20);
});

test('checkRoadGap_step_warning_flush_null_groundOverRoad_null', () => {
  assert.equal(gapSeverity(checkRoadGap(CELL, strip(2, () => 1.8)).value), 'warning');
  assert.equal(checkRoadGap(CELL, strip(2, () => 1.95)), null);
  assert.equal(checkRoadGap(CELL, strip(2, () => 3)), null);
  assert.equal(checkRoadGap(CELL, { surf: () => NaN, top: () => NaN, ground: () => 0 }), null);
});

test('checkRoadGap_edgeInTheNextCell_isNotThisCells', () => {
  const h = { surf: (x) => (x >= 24 ? 2 : NaN), top: () => 2, ground: () => 0 };
  assert.equal(checkRoadGap(CELL, h), null);
});

test('gapCells_coverTheCircleOnce', () => {
  const cells = gapCells({ cx: 0, cz: 0 }, 60);
  assert.equal(new Set(cells.map((c) => c.id)).size, cells.length);
  assert.ok(cells.every((c) => c.id === cellId(c.x, c.z) && Math.hypot(c.x, c.z) <= 60));
  assert.ok(cells.some((c) => c.id === cellId(1, 1)));
});

test('isReportable_onlyRoadGapWarningsStayLocal', () => {
  assert.equal(isReportable({ kind: 'roadGap', value: 0.2 }), false);
  assert.equal(isReportable({ kind: 'roadGap', value: 0.31 }), true);
  assert.equal(isReportable({ kind: 'stuck', value: 0 }), true);
});
```

- [ ] **Step 2:** `node --test tests/patrolchecks.test.mjs`: FAIL, missing exports.
- [ ] **Step 3: Implement.** `checkRoadGap` calls `edgeGaps(cell.x, cell.z, PATROL_CELL / 2, 0.5, heights)`, drops samples whose
  `cellId` is not `cell.id`, and returns the largest `gap` when it exceeds `PATROL_LIMITS.roadGap`. `gapSeverity` is `'error'`
  for `value > GAP_WARN`.
- [ ] **Step 4:** `node --test tests/patrolchecks.test.mjs tests/groundgap.test.mjs tests/patrolreport.test.mjs`: PASS.
- [ ] **Step 5:** commit `feat(patrol): roadGap check from the ground grid's measurement (#2633)`, push, open the draft PR.

### Task 2: the patrol measures `roadGap`

**Files:** `game.js`, `strings.js`, `tests/test_patrol_mode.py`, `tests/test_schulhaus_ground.py`

**Interfaces:**
- Consumes: Task 1's functions, `GGRID_H`, `createScanner`.
- Produces: `window.__mm.patrolRoadGaps(x, z, r) -> finding[]` (every cell centre within r, measured now, nothing stored).

- [ ] **Step 1: Write the failing browser tests.** In `test_patrol_mode.py`, in the driving test after the progress asserts:
  `assert "roadGap" in second["counts"], second` and `print("roadGap", second["counts"]["roadGap"])`.
  In `test_schulhaus_ground.py`, in the existing parametrised test before `b.close()`:

```python
        found = page.evaluate("() => window.__mm.patrolRoadGaps(1700, -440, 30)")
        print(f"{profile}: roadGap {[(f['id'], round(f['value'], 2)) for f in found]}")
        assert [f for f in found if f["value"] > GAP_WARN] == [], f"roadGap still reports an error on {profile}"
        wide = page.evaluate("() => window.__mm.patrolRoadGaps(1722, -442, 600).map((f) => f.value)")
        print(f"{profile}: r 600: {sum(v > GAP_WARN for v in wide)} errors, {sum(v <= GAP_WARN for v in wide)} warnings")
```

- [ ] **Step 2: Implement in `game.js`.** `PATROL_GAP_REACH = 36`. `patrolScanners` gets
  `gaps: createScanner(gapCells({ cx, cz }, reach), PATROL_GAP_REACH)`. `scanAround` visits it with `checkRoadGap(e, GGRID_H)`, but only
  when `WV.levels.isSurface()`, so a tunnel does not use up the cells above it. `PATROL_LABEL_KEYS.roadGap = 'patrolRoadGap'`.
- [ ] **Step 3: Strings.** en `patrolRoadGap: 'Road floats'`, de `patrolRoadGap: 'Fahrbahn schwebt'`, next to `patrolRoad`.
- [ ] **Step 4:** `node --test tests/*.test.mjs`: PASS. Browser tests run in the PR. Put the printed r 600 counts in the PR body:
  they decide whether warnings can be posted later.
- [ ] **Step 5:** commit `feat(patrol): the patrol measures every road cell it passes (#2633)`, push.

### Task 3: shared service URL and `?at=`

**Files:** `anomalypose.js`, `tests/anomalypose.test.mjs`, `poc/webgpu-zuerich/js/zuerich-anomaly.js`, `game.js`, `tests/test_anomaly_hochrhein.py`

**Interfaces:**
- Produces, from `anomalypose.js` (pure; imports only `debugPosition` from `./debug.js`):
  `DEFAULT_SERVICE`, `serviceUrl(search, stored, fallback)` (moved unchanged), `manualId(game, date) -> 'anomalie-<game>-<YYYYMMDD-HHMMSS>'`,
  `atFromSearch(search) -> { x, z, th } | null`, `atLink(base, { x, z, th }) -> '<base>?at=x,z,th&debug=1'`,
  `reportPose(spot, { origin, y, th }) -> { x, z, y, heading, lv95: { E, N }, wgs84: { lat, lon } }`.
- `zuerich-anomaly.js` re-exports `DEFAULT_SERVICE` and `serviceUrl`; its `reportStem(date)` returns `manualId('zuerich', date)`.

- [ ] **Step 1: Write the failing node tests:**

```js
test('serviceUrl_foreignHost_isIgnored', () => {
  assert.equal(serviceUrl('?reportservice=https://evil.example', null, null), null);
  assert.equal(serviceUrl('?reportservice=https://anomaly.home.freaxnx01.ch', null, null), 'https://anomaly.home.freaxnx01.ch');
  assert.equal(serviceUrl('', 'http://localhost:8080', null), 'http://localhost:8080');
  assert.equal(serviceUrl('', null, null), null);
});
test('manualId_localTime', () => {
  assert.equal(manualId('hochrhein', new Date(2027, 0, 13, 9, 5, 7)), 'anomalie-hochrhein-20270113-090507');
});
test('at_roundTrip_andGarbage', () => {
  assert.equal(atLink('https://h/', { x: 1722.24, z: -442.06, th: 2.356 }), 'https://h/?at=1722.2,-442.1,2.36&debug=1');
  assert.deepEqual(atFromSearch('?at=1722.2,-442.1,2.36&debug=1'), { x: 1722.2, z: -442.1, th: 2.36 });
  for (const bad of ['', '?at=', '?at=1,2', '?at=1,,3', '?at=a,b,c', '?at=1,2,Infinity']) assert.equal(atFromSearch(bad), null, bad);
});
test('reportPose_withoutOrigin_hasNullLv95', () => {
  const p = reportPose({ x: 1, z: 2 }, { origin: null, y: 3, th: 0.5 });
  assert.deepEqual([p.x, p.z, p.y, p.heading, p.lv95.E], [1, 2, 3, 0.5, null]);
});
```

- [ ] **Step 2:** `node --test tests/anomalypose.test.mjs`: FAIL, no module. Implement, then also run
  `node --test tests/poc-zuerich-anomaly.test.mjs`: PASS unchanged.
- [ ] **Step 3: Write the failing browser test** in `tests/test_anomaly_hochrhein.py` (page loading as `open_page` in
  `test_patrol_mode.py`, wait with `conftest.start_ready()`): with `?at=1722.2,-442.1,2.36`, after a click on `#cruisebtn`,
  `__mm.debug().pos` is within 2 m of (1722.2, -442.1). With `?at=1,2` the start is the same as without the parameter.
- [ ] **Step 4: Implement in `game.js`.** The pose applies once, on the first free drive (`startRace('cruise')`) after its own start
  pose is set: `P.safe = [x, z, th]; resetCar();`. Races and missions ignore it. With `?patrol=1` and no `pcx`/`pcz`, apply it
  before `startPatrol` so the patrol starts there.
- [ ] **Step 5:** commit `feat(anomaly): shared service URL and a repro link for Hochrhein (#2633)`, push.

### Task 4: patrol findings and key X reach the service

**Files:** `game.js`, `strings.js`, `tests/test_anomaly_hochrhein.py`

**Interfaces:**
- Consumes: `createReporter({ game, service, token, version, run, storage })` and `report(finding, { pose, repro, source, snapshot })`
  from `anomalyreporter.js`; Tasks 1 and 3.
- Produces: `window.__mm.patrol.reportable` (listed findings where `isReportable`), `window.__mm.anomaly() -> { on, queued, results }`
  with `results` counting the reporter's answers. Never the token or the URL.

- [ ] **Step 1: Write the failing browser tests.** Use `?reportservice=http://127.0.0.1:9` with a Playwright route on
  `http://127.0.0.1:9/**` that records the bodies and answers 201 (CORS header included, OPTIONS answered). Trigger a finding with
  `mm.patrolFindings` seeded and `window.__mm.patrolNote(finding)`, a test hook that calls `addFinding`:
  - `test_patrol_finding_is_posted_with_a_png_and_a_repro_link`: one POST; `game` `hochrhein`, `kind` `house`, `source` `patrol`,
    `png` starts with `iVBOR`, `repro` contains `?at=`, `text` contains `House floats`.
  - `test_a_restored_finding_is_reported_again_once_per_run`: seeded `house:4711`, noted twice: exactly one POST.
  - `test_a_roadgap_warning_stays_local`: value 0.2: listed, no POST. Value 0.5: posted.
  - `test_x_saves_the_photo_and_reports_the_frame`: X gives a download **and** a POST with `kind` `manual` and an `id` matching
    `^anomalie-hochrhein-\d{8}-\d{6}$`. The same from the pause menu.
  - `test_without_a_service_nothing_is_posted`: no `reportservice`; X downloads, a noted finding is listed, no request to any `/report`.
  - `test_a_dead_service_does_not_stop_the_patrol`: route aborts; `patrolSim(5)` progresses, the finding is still listed.
- [ ] **Step 2: Implement the reporter.** `ANOMALY = { reporter, queue: [], seen: new Set(), results: {} }`. Service from
  `serviceUrl(location.search, localStorage 'anomaly-service', null)`, token from `localStorage` `'anomaly-token'`, both read in
  try/catch. `reporter` is null without a service.
- [ ] **Step 3: Hook `addFinding`.** For a non-null finding, before `PATROL.findings.add`: when a reporter exists,
  `isReportable(finding)` holds and `kind:id` is not in `seen`, queue `{ finding, car: { x, z, th, y } }`. `startPatrol` creates a new
  reporter (new `run` id, the ISO start time) and clears `seen`. `text` is `findingLine(finding, label)`.
- [ ] **Step 4: Hook X.** `capturePhoto()` with no `photoSink` queues `{ kind: 'manual', id: manualId('hochrhein', new Date()), x: P.x, z: P.z }`
  with `source: 'manual'`. It runs right after `renderer.render`, in both the driving and the paused branch of `loop`.
- [ ] **Step 5: Drain.** `flushAnomalies()` directly after the `if (photoPending) capturePhoto();` of both branches. One lazy snapshot per
  frame, shared by the queue: `photoCanvas().toBlob` must start in that task; base64 is the part after the comma of
  `blobToDataUrl`. Pose from `reportPose`, `repro` from `atLink` with the **car's** pose, which is what the picture shows.
  Nothing is thrown into the loop. A manual report toasts `anomalySent` / `anomalyFailed` (de `Anomalie gemeldet` /
  `Meldung fehlgeschlagen, Foto gespeichert`, en `Anomaly reported` / `Report failed, photo saved`).
- [ ] **Step 6:** `node --test tests/*.test.mjs`: PASS. Commit `feat(anomaly): Hochrhein patrol and key X report to the service (#2633)`, push.

### Task 5: unattended runner for Hochrhein

**Files:** `poc/webgpu-zuerich/tools/patrol_shots.py`, `tests/test_patrol_shots_report.py`

**Interfaces:**
- Produces: `GAMES = { 'zuerich': {...}, 'hochrhein': {...} }` with `modes`, `token_key`, `ready`, `state`, `start`, `beam` (can the page
  photograph a finding by beaming?), and `--game {zuerich,hochrhein}` (default `zuerich`, behaviour unchanged).

- [ ] **Step 1: Write the failing tests** (no browser):

```python
def test_hochrhein_page_url_opens_the_game_not_the_poc():
    args = patrol_shots.parse_args(["--out", "o", "--game", "hochrhein", "--report-service", "https://anomaly.home.freaxnx01.ch"])
    url = patrol_shots.page_url("http://192.168.1.5:1234", args)
    assert url.startswith("http://192.168.1.5:1234/index.html?")
    assert "webgpu-zuerich" not in url and "reportservice=https%3A%2F%2F" in url and "token" not in url.lower()
    assert args.modes == ["drive"]

def test_zuerich_stays_the_default():
    args = patrol_shots.parse_args(["--out", "o"])
    assert args.game == "zuerich" and args.modes == list(patrol_shots.MODES)

def test_hochrhein_token_goes_to_its_own_storage_key():
    assert patrol_shots.GAMES["hochrhein"]["token_key"] == "anomaly-token"
    assert patrol_shots.GAMES["zuerich"]["token_key"] == "zuerich-report-token"

def test_hochrhein_envelope_from_a_finding_without_a_view_is_valid():
    finding = {"kind": "roadGap", "id": "70,-19", "x": 1684.0, "z": -439.0, "value": 3.88, "key": "roadGap:70,-19"}
    envelope = patrol_shots.envelope_from_finding("hochrhein", finding, "run-1", "2.0.0", "https://h/")
    assert patrol_shots.fingerprint("hochrhein", "roadGap", "70,-19") == "hochrhein:roadGap:70,-19"
    assert server.validate_envelope(envelope) is None
```

- [ ] **Step 2:** `python3 -m pytest tests/test_patrol_shots_report.py -q`: FAIL.
- [ ] **Step 3: Implement.** For Hochrhein:
  - page `index.html?gfx=full&season=green&advent=0`; ready is `scripts/shots.py`'s `READY` and `LOADED`; then click `#cruisebtn`.
  - refuse software rendering before `goto` with `poc_backends.software_gl_problem(poc_backends.gl_renderer(page), os.environ)`, as
    `scripts/patrol.py` does. `--webgpu` and `--from-list` with this game are argument errors.
  - start: with `--cx/--cz`, `__mm.place(cx, cz)` first (`patrol.start` does not move the car), then `__mm.patrol.start({ cx, cz, r })`.
  - state: map `__mm.patrol` onto the script's shape, `progress: { s: progress, total: span, centre }`, and `findings` from
    `patrol.reportable`, so the fallback cannot post a warning. `span` is 0 after the end; the script already reads the total at
    the start. Both `span` (straight lines) and the total are lower bounds, so `reached_m` may exceed `route_m`.
  - `beam: False`: a finding shot is a plain screenshot. `warp` does not exist here; the patrol runs in real time.
  - `report_to_service` gets `game=args.game`.
- [ ] **Step 4:** the same pytest command: PASS. Commit `feat(anomaly): unattended Hochrhein patrol runner (#2633)`, push.

### Task 6: docs and changelog

**Files:** `AGENT-NOTES.md`, `CHANGELOG.md`

- [ ] `AGENT-NOTES.md`: a section "Anomaly reports from Hochrhein (#2633)": the two storage keys, `?reportservice=`, "off unless
  configured", X does photo plus report, `?at=`, `roadGap` warning/error and that only errors are posted, and one runner example:
  `python3 poc/webgpu-zuerich/tools/patrol_shots.py --game hochrhein --cx 1722 --cz -442 --r 200 --out <dir> --report-service https://anomaly.home.freaxnx01.ch`.
- [ ] `CHANGELOG.md` under `[Unreleased]` / `Added`, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`:
  `Die **Patrouille** (`?patrol=1`) findet jetzt auch **schwebende Fahrbahnen**.` with
  `  - en: The **patrol** (`?patrol=1`) now also finds **floating roads**.`
- [ ] `node --test tests/*.test.mjs` and `python3 -m pytest tests/test_patrol_shots_report.py tests/test_anomaly_receiver.py -q`: PASS.
  Commit `docs(anomaly): Hochrhein reporting and the runner (#2633)`, push.

## Manual check after the merge (maintainer, GPU browser; not for the pipeline)

`git worktree add --detach <dir> 3c6f2ad1^`, copy the merged `patrolchecks.js` and `groundgap.js` into it, serve it and evaluate `checkRoadGap` for
the cells around (1700, -440) with `__mm.roadSurf`, `__mm.roadTop`, `__mm.terrainAt`: at least one value above 0.3 m (expected
about 4 m). On `main` the same call gives none.
