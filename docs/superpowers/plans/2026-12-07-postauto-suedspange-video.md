# Postauto Südspange Video Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Render a silent 1080p60 YouTube video of a Postauto driving a special run (Sonderfahrt) from Sisseln DSM along the Südspange to the Plattform Sisslerfeld, with the F3 chase cam behind it, plus a German runbook with de/en texts.

**Architecture:** A committed charter file describes the run (polyline, two stops, display text). The pure module `charter.js` validates it and turns it into an MMT1 trip. A test-only hook `__mm.charter` adds that route and trip to the running fleet and puts the follow cam on the bus. `scripts/postauto_video.py` drives the game in stepped mode (#875) and pipes the grabbed frames into ffmpeg until the bus has arrived plus a hold.

**Tech Stack:** Vanilla ES modules, `node --test` for pure modules, Python 3 + Playwright + ffmpeg for the renderer, pytest for script helpers and the browser check.

**Spec:** `docs/superpowers/specs/2026-12-07-postauto-suedspange-video-design.md`

## Global Constraints

- Buildless: no npm dependencies, no `package.json` changes; Python uses only what `scripts/campath_video.py` already needs.
- No change to normal game behaviour: `__mm.charter` is inert unless called.
- Raw video is never written inside the repo (the script refuses an `--out` under the repo root).
- Do not create `marketing/youtube/README.md` or `scripts/scene_videos.py` (they belong to #536).
- No CHANGELOG entry (nothing changes for players).
- Browser tests: foreground only, never `run_in_background`, one file at a time, under a memory cap: `systemd-run --user --scope -q -p MemoryMax=3G -p MemorySwapMax=0 python3 -m pytest <file> -x -q` (timeout ≥ 10 min). Commit and push the branch before the browser run.
- Charter values: format `rhyflitzer-charter`, version `1`, region `hochrhein`, route id `charter-suedspange`, line `"133"`, destination `"Plattform Sisslerfeld"`, `lead` 3, `hold` 6, `CHARTER_SPEED` 8 m/s.
- Renderer defaults: `--fps 60`, `--crf 18`, `--size 1920x1080`, `--patime 10:00`, `--max-secs 600`, out `~/Videos/rhyflitzer/rhyflitzer-postauto-suedspange-<YYYYMMDD>.mp4`.

## Review Focus

- A malformed charter text passed to `start` → `{ ok: false, error }`, not a page error (Task 2 browser test, the `'{nope'` call).
- A second `start` → replaces the first charter trip, never two charter buses (Task 2 browser test).
- The bus never arrives (bad polyline, blocked road) → the script stops after `--max-secs` with exit 1 and deletes the partial file (Task 3 pure test on `should_stop`).
- `--out` inside the repo, including a relative path → exit 2 before the browser starts (Task 3 test `inside_repo`).
- A charter whose stops are out of order or past the polyline end → `parseCharter` rejects it (Task 1 tests).

---

### Task 1: Charter file and `charter.js`

**Files:**
- Create: `marketing/youtube/postauto-suedspange.json`
- Create: `charter.js`
- Test: `tests/charter.test.mjs`

**Interfaces:**
- Consumes: `PA` from `postauto.js` (only for the default `cfg` argument).
- Produces:
  - `export const CHARTER_FORMAT = 'rhyflitzer-charter'`, `CHARTER_VERSION = 1`, `CHARTER_SPEED = 8`
  - `export function polylineLength(pts: number[][]): number`
  - `export function parseCharter(json: object | string): { ok: true, charter } | { ok: false, error: string }`
  - `export function charterBusRoute(charter): object` — the `br` object `busRoute()` takes: `{ id, line, pts, stops }`
  - `export function charterTrip(charter, now: number): { line, route, to, fromOutside: false, toOutside: false, calls: [[uic0, dep, dep], [uic1, arr, arr]] }` with `dep = now + charter.lead`, `arr = dep + Math.ceil(len / CHARTER_SPEED)`, `route = charter.route.id`

- [ ] **Step 1: Generate the charter file** (one-off, output committed)

```bash
python3 - <<'EOF'
import json, math
w = json.load(open('data/world_hochrhein.json', encoding='utf-8'))
r = next(b for b in w['busRoutes'] if b['id'] == 11533941)
pts, s, out = r['pts'], 0.0, []
for i, p in enumerate(pts):
    if i: s += math.hypot(p[0] - pts[i-1][0], p[1] - pts[i-1][1])
    if 3990 <= s <= 4936: out.append([p[0], p[1]])
for road in (x for x in w['roads'] if x.get('n') == 'Südspange'):
    for p in road['pts']:
        if math.hypot(p[0] - out[-1][0], p[1] - out[-1][1]) > 0.5: out.append([p[0], p[1]])
L = round(sum(math.hypot(out[i][0]-out[i-1][0], out[i][1]-out[i-1][1]) for i in range(1, len(out))), 1)
doc = {"format": "rhyflitzer-charter", "version": 1, "region": "hochrhein",
       "route": {"id": "charter-suedspange", "line": "133", "pts": out,
                 "stops": [{"uic": "8572418", "name": "DSM", "s": 0, "x": 935.8, "z": -136.0, "rot": 0},
                           {"uic": "charter-plattform", "name": "Plattform Sisslerfeld", "s": L, "x": out[-1][0], "z": out[-1][1], "rot": 0}]},
       "trip": {"line": "133", "to": "Plattform Sisslerfeld"}, "lead": 3, "hold": 6}
json.dump(doc, open('marketing/youtube/postauto-suedspange.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print(len(out), L)
EOF
```

Expected: about `54 2361`. The Südspange road pieces are already ordered east → west in the world file (first piece starts at (1528.2, 409.2), last ends at (353.4, 420.3)); if a future world file reorders them, the geometry test below fails.

- [ ] **Step 2: Write the failing tests** in `tests/charter.test.mjs`

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseCharter, charterTrip, charterBusRoute, polylineLength, CHARTER_SPEED } from '../charter.js';

const FILE = JSON.parse(fs.readFileSync(new URL('../marketing/youtube/postauto-suedspange.json', import.meta.url), 'utf8'));
const WORLD = JSON.parse(fs.readFileSync(new URL('../data/world_hochrhein.json', import.meta.url), 'utf8'));
const clone = () => JSON.parse(JSON.stringify(FILE));

test('parseCharter accepts the committed Südspange charter (#758)', () => {
  const r = parseCharter(FILE);
  assert.equal(r.ok, true);
  assert.equal(r.charter.route.id, 'charter-suedspange');
  assert.equal(r.charter.trip.to, 'Plattform Sisslerfeld');
  assert.equal(parseCharter(JSON.stringify(FILE)).ok, true);   // text too
});

test('parseCharter rejects a wrong format, too few points, bad stops and negative lead (#758)', () => {
  const bad = [
    (c) => { c.format = 'x'; }, (c) => { c.version = 2; }, (c) => { c.route.pts = [[0, 0]]; },
    (c) => { c.route.pts[3] = [NaN, 1]; }, (c) => { c.route.stops.pop(); },
    (c) => { c.route.stops[1].s = c.route.stops[0].s - 1; }, (c) => { c.route.stops[1].s = 1e6; },
    (c) => { c.lead = -1; }, (c) => { c.trip.to = ''; },
  ];
  for (const edit of bad) { const c = clone(); edit(c); assert.equal(parseCharter(c).ok, false); }
  assert.equal(parseCharter('{not json').ok, false);
});

test('the charter runs from the DSM stop along the Südspange to the Plattform (#758)', () => {
  const pts = FILE.route.pts, len = polylineLength(pts);
  assert.ok(len > 2000 && len < 2800, `length ${len}`);
  assert.ok(Math.abs(FILE.route.stops[1].s - len) < 1);
  assert.ok(Math.hypot(pts[0][0] - 935.8, pts[0][1] + 136.0) < 10);   // the DSM stop
  const plat = WORLD.anchors.landmarks.plattform;
  assert.ok(Math.hypot(pts.at(-1)[0] - plat.x, pts.at(-1)[1] - plat.z) < 60);
  const roadPts = WORLD.roads.flatMap((r) => r.pts);
  for (const p of pts) assert.ok(roadPts.some((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 25), `off road at ${p}`);
  const sp = WORLD.roads.filter((r) => r.n === 'Südspange').flatMap((r) => r.pts);
  assert.ok(sp.every((q) => pts.some((p) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 1)));   // the whole Südspange
});

test('charterTrip departs lead seconds from now and allows CHARTER_SPEED for the run (#758)', () => {
  const c = parseCharter(FILE).charter, t = charterTrip(c, 36000);
  assert.equal(t.route, 'charter-suedspange');
  assert.equal(t.line, '133'); assert.equal(t.to, 'Plattform Sisslerfeld');
  assert.equal(t.fromOutside, false); assert.equal(t.toOutside, false);
  assert.deepEqual(t.calls[0], ['8572418', 36003, 36003]);
  assert.equal(t.calls[1][0], 'charter-plattform');
  assert.equal(t.calls[1][1], 36003 + Math.ceil(polylineLength(c.route.pts) / CHARTER_SPEED));
});

test('charterBusRoute is the shape busRoute takes (#758)', () => {
  const br = charterBusRoute(parseCharter(FILE).charter);
  assert.deepEqual(Object.keys(br).sort(), ['id', 'line', 'pts', 'stops']);
  assert.equal(br.stops.length, 2);
});
```

- [ ] **Step 3: Run to verify it fails**

Run: `node --test tests/charter.test.mjs`
Expected: FAIL, `Cannot find module '../charter.js'`.

- [ ] **Step 4: Implement `charter.js`** with the interfaces above. Header comment: `// charter.js (#758): a special Postauto run (Sonderfahrt) for marketing renders -- pure, node --test only.` `parseCharter` accepts a string (JSON.parse in try/catch) or an object and returns a deep copy on success; checks: format/version, `region` non-empty string, `route.id` non-empty string, ≥ 2 points of two finite numbers, exactly 2 stops with string-able `uic`, finite `s`, `0 ≤ s0 < s1 ≤ len + 1`, finite `x`/`z`, `lead`/`hold` finite ≥ 0, `trip.line`/`trip.to` non-empty strings.

- [ ] **Step 5: Run to verify it passes**

Run: `node --test tests/charter.test.mjs`
Expected: PASS (5 tests).

- [ ] **Step 6: Commit**

```bash
git add charter.js tests/charter.test.mjs marketing/youtube/postauto-suedspange.json
git commit -m "feat(marketing): charter run along the Südspange (#758)"
```

---

### Task 2: `__mm.charter` hook in `game.js`

**Files:**
- Modify: `game.js` — import next to the `paclock.js` import (`game.js:73`); the hook next to `window.__mm.postauto` (`game.js:5641`)
- Test: `tests/test_postauto_charter.py`

**Interfaces:**
- Consumes: Task 1's `parseCharter`, `charterBusRoute`, `charterTrip`; existing `busRoute`, `busPose`, `autoGraph()`, `ROADS`, `POSTAUTO`, `postautoClock()`, `startFollow(key)`, `gltfState('bus')`, `LEVELS.isSurface()`, `ERA.on`, `tripKey` (`postauto.js:148`).
- Produces (Task 3 relies on these exact names):
  - `__mm.charter.start(text: string) → { ok: true, key: string, len: number, hold: number } | { ok: false, error: string }`
  - `__mm.charter.follow() → boolean` (true when `POSTAUTO.follow === key`)
  - `__mm.charter.state() → { key, present: boolean, phase, k, s, len, arrived: boolean, model: string, follow: string|null }`

- [ ] **Step 1: Write the failing browser test** `tests/test_postauto_charter.py`, modelled on `tests/test_postauto_debug.py` (imports `math`, `json`, `Path`, `pytest`, `sync_playwright`; `open_at` helper with `?patime=10:00&pasp=30`, swiftshader `ARGS`, the `server` fixture, `needs_data` skip):

```python
CHARTER = (ROOT / "marketing" / "youtube" / "postauto-suedspange.json").read_text(encoding="utf-8")

@needs_data
def test_charter_runs_to_the_plattform_with_the_follow_cam(server):
    with sync_playwright() as p:
        b, page, errors = open_at(p, server, "10:00", pasp=30)
        page.click("#startbtn"); page.wait_for_function("() => document.getElementById('overlay').hidden")
        bad = page.evaluate("() => __mm.charter.start('{nope')")
        assert bad["ok"] is False
        r = page.evaluate("(t) => __mm.charter.start(t)", CHARTER)
        assert r["ok"] and r["key"].startswith("charter-suedspange:") and 2000 < r["len"] < 2800 and r["hold"] == 6
        r2 = page.evaluate("(t) => __mm.charter.start(t)", CHARTER)   # a second start replaces the first
        page.wait_for_function("() => __mm.charter.state().present", timeout=120000)
        keys = page.evaluate("() => __mm.postauto().buses.map(x => x.key).filter(k => k.startsWith('charter-'))")
        assert keys == [r2["key"]]
        assert page.evaluate("() => __mm.charter.follow()") is True
        page.wait_for_function("() => __mm.charter.state().arrived", timeout=480000)
        st = page.evaluate("() => __mm.charter.state()")
        bus = page.evaluate("(k) => __mm.postauto().buses.find(x => x.key === k)", st["key"])
        assert st["follow"] == st["key"]
        assert math.hypot(bus["x"] - 304.8, bus["z"] - 427.1) < 70   # at the Plattform
        assert not errors
        b.close()
```

- [ ] **Step 2: Commit, push the branch, then run to verify it fails**

Run: `systemd-run --user --scope -q -p MemoryMax=3G -p MemorySwapMax=0 python3 -m pytest tests/test_postauto_charter.py -x -q` (foreground, timeout 15 min)
Expected: FAIL, `__mm.charter` is undefined.

- [ ] **Step 3: Implement the hook** (`const CHARTER = { key: null, routeId: null, len: 0 }` next to `POSTAUTO`). `start`: refuse with `{ ok: false, error }` when `!POSTAUTO.ready` (`'timetable not ready'`), `ERA.on` (`'no Postauto in 1952'`), `!LEVELS.isSurface()` (`'below ground'`), or `parseCharter` fails (its error). Otherwise: build `busRoute(charterBusRoute(c), ROADS, autoGraph())`, `POSTAUTO.routes.set(c.route.id, route)`; `trip = charterTrip(c, postautoClock())`; `POSTAUTO.trips = [...POSTAUTO.trips.filter((t) => t.route !== c.route.id), trip]` (a **new** array: `fleetRuns` memoises by reference); drop a previous charter bus from `POSTAUTO.buses`; `POSTAUTO.forceSync = true`; `if (POSTAUTO.follow?.startsWith(c.route.id + ':')) stopFollow()`; store and return `{ ok: true, key: tripKey(trip), len: route.len, hold: c.hold }`. `follow`: `startFollow(CHARTER.key)`, return `POSTAUTO.follow === CHARTER.key`. `state`: find the bus by key among non-`done` buses; `arrived = !!b && ((b.k === 1 && b.phase === 'stand') || b.s >= CHARTER.len - 1)`.

- [ ] **Step 4: Run to verify it passes** (same command as Step 2). Expected: PASS. Also `node --test tests/*.test.mjs` passes.

- [ ] **Step 5: Commit**

```bash
git add game.js tests/test_postauto_charter.py
git commit -m "feat(marketing): __mm.charter puts a special Postauto run on the road (#758)"
```

---

### Task 3: `scripts/postauto_video.py` and the runbook

**Files:**
- Create: `scripts/postauto_video.py`
- Create: `marketing/youtube/postauto-suedspange.md`
- Test: `tests/test_postauto_video.py` (pure, no browser)

**Interfaces:**
- Consumes: Task 2's `__mm.charter.start/follow/state`; `campath_video.parse_size`, `ffmpeg_cmd`, `png_bytes`, `fail`, `MIN_FPS`; `shots.serve/READY/LOADED/T/ARGS`; `gpu_browser.resolve_endpoint`; `hermetic_api.route_gallery` (all used exactly as in `campath_video.run`).
- Produces:
  - `default_out(today: datetime.date, home: Path) -> Path` → `home/'Videos'/'rhyflitzer'/f'rhyflitzer-postauto-suedspange-{today:%Y%m%d}.mp4'`
  - `inside_repo(path: Path, root: Path = ROOT) -> bool` (resolves relative paths against the cwd)
  - `page_query(region: str, patime: str) -> str` → `'?region=hochrhein&patime=10:00'`
  - `parse_args(argv) -> argparse.Namespace` (flags and defaults from Global Constraints; `--patime` validated as `HH:MM`, `--fps` ≥ `MIN_FPS`, `--max-secs` > 0)
  - `should_stop(arrived_at: int | None, frame: int, fps: int, hold: float, max_secs: float) -> str | None` → `'done'` when `arrived_at is not None and frame - arrived_at >= round(hold * fps)`, `'timeout'` when `frame >= max_secs * fps` and not arrived, else `None`
  - `main(argv=None) -> int`

- [ ] **Step 1: Write the failing tests** in `tests/test_postauto_video.py` (import as `test_campath_video.py` does):

```python
def test_default_out_is_dated_under_videos():
    assert pv.default_out(datetime.date(2026, 12, 7), Path("/h")) == Path("/h/Videos/rhyflitzer/rhyflitzer-postauto-suedspange-20261207.mp4")

def test_inside_repo_catches_relative_and_absolute(tmp_path, monkeypatch):
    monkeypatch.chdir(pv.ROOT)
    assert pv.inside_repo(Path("out.mp4")) and pv.inside_repo(pv.ROOT / "x" / "y.mp4")
    assert not pv.inside_repo(tmp_path / "y.mp4")

def test_page_query():
    assert pv.page_query("hochrhein", "10:00") == "?region=hochrhein&patime=10:00"

def test_parse_args_defaults_and_validation():
    a = pv.parse_args([])
    assert (a.fps, a.crf, a.size, a.patime, a.max_secs) == (60, 18, (1920, 1080), "10:00", 600)
    assert a.charter == pv.ROOT / "marketing" / "youtube" / "postauto-suedspange.json"
    for bad in (["--patime", "25:00"], ["--patime", "10"], ["--fps", "5"], ["--max-secs", "0"]):
        with pytest.raises(SystemExit):
            pv.parse_args(bad)

def test_should_stop_holds_after_arrival_and_times_out():
    assert pv.should_stop(None, 100, 60, 6, 600) is None
    assert pv.should_stop(100, 459, 60, 6, 600) is None
    assert pv.should_stop(100, 460, 60, 6, 600) == "done"
    assert pv.should_stop(None, 36000, 60, 6, 600) == "timeout"

def test_main_refuses_an_out_inside_the_repo(monkeypatch):
    monkeypatch.setattr(pv.shutil, "which", lambda _: "/usr/bin/ffmpeg")
    assert pv.main(["--out", str(pv.ROOT / "v.mp4")]) == 2
```

- [ ] **Step 2: Run to verify it fails**

Run: `python3 -m pytest tests/test_postauto_video.py -q`
Expected: FAIL, `No module named 'postauto_video'`.

- [ ] **Step 3: Implement `scripts/postauto_video.py`.** Docstring like `campath_video.py`'s (usage lines, GPU browser via `PW_CDP_ENDPOINT`, silent, HUD-free). `main`: parse; ffmpeg missing → `fail(...)`; `inside_repo(out)` → `fail("--out must be outside the repo ...", 2)`; unreadable/invalid charter JSON → `fail(..., 2)`; create `out.parent`; run. Run flow: as `campath_video.run`, but `page.goto(f"{base_url}/index.html{page_query(region, args.patime)}")`, the same `READY` wait, `#cruisebtn` click, `LOADED` wait and `KeyV`; `__mm.stepped(true)`; wait `__mm.postauto().ready`; `__mm.charter.start(text)` (not ok → `fail`, 1); tick `1/fps` without grab until `state().present and state().model == 'ready'` (give up after `30 * fps` ticks → fail 1); `follow()`; then the capture loop: each frame `ffmpeg.stdin.write(png_bytes(page.evaluate("(dt) => __mm.tick(dt, { grab: 'png' })", 1 / fps)))`, read `state().arrived`, remember the first arrived frame, `should_stop(...)`; `'timeout'` → close ffmpeg, delete the partial file, `fail("the bus did not arrive within --max-secs", 1)`. Progress print every 30 frames as `campath_video.capture` does. `finally`: `__mm.stepped(false)`, close browser, `httpd.shutdown()`. Page errors → exit 1.

- [ ] **Step 4: Run to verify it passes**

Run: `python3 -m pytest tests/test_postauto_video.py tests/test_campath_video.py -q`
Expected: PASS.

- [ ] **Step 5: Write `marketing/youtube/postauto-suedspange.md`** (German, real umlauts): what the video shows and that it is a **Sonderfahrt** (line 133 does not really serve the Südspange); prerequisites (ffmpeg, Playwright Chromium, optional GPU browser via `PW_CDP_ENDPOINT`); the render command `python3 scripts/postauto_video.py` and a preview `python3 scripts/postauto_video.py --size 640x360 --fps 10 --out /tmp/preview.mp4`; expected length (~3:20) and render time; music added in YouTube Studio (YouTube Audio Library or a track whose licence allows it, see `CREDITS.md`); upload with the `youtube-upload-de-en` skill into the playlist „Rhyflitzer – Map Madness“; a title and a description each in de and en, containing the game link https://github.freaxnx01.ch/game-rhyflitzer/ and the credits block copied from `CREDITS.md`.

- [ ] **Step 6: Smoke-render a short preview** (foreground, capped): `systemd-run --user --scope -q -p MemoryMax=3G -p MemorySwapMax=0 python3 scripts/postauto_video.py --size 640x360 --fps 10 --out /tmp/rhyflitzer-preview.mp4` (timeout ≥ 30 min). Expected: exit 0 and `ffprobe /tmp/rhyflitzer-preview.mp4` reports h264, 640x360, 10 fps, duration ≈ travel time + 6 s. Delete the preview afterwards. If the environment has no ffmpeg, say so in the PR instead.

- [ ] **Step 7: Commit**

```bash
git add scripts/postauto_video.py tests/test_postauto_video.py marketing/youtube/postauto-suedspange.md
git commit -m "feat(marketing): render the Postauto Südspange video frame by frame (#758)"
```
