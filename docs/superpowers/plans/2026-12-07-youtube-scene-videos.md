# YouTube scene videos (#536) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Four committed scene camera paths plus a batch renderer and a runbook, so the maintainer can render the
Rhyflitzer marketing videos (Holzbrücke, Dampflok, Hideout, Plattform Sisslerfeld) reproducibly and upload them.

**Architecture:** Scene paths are `rhyflitzer-campath` v1 files (`campath.js`, #900) listed in a manifest
`marketing/youtube/scenes.json`. `scripts/scene_videos.py` reads the manifest and renders each scene through the
existing `scripts/campath_video.py` (#875) into a directory outside the repo. No game code changes.

**Tech Stack:** vanilla JS (`node --test`), Python 3 + Playwright + pytest, ffmpeg (already required by #875).

**Spec:** `docs/superpowers/specs/2026-12-07-youtube-scene-videos-design.md`

## Global Constraints

- No game behaviour changes; do not edit `game.js`, `campath.js` or `scripts/campath_video.py` except if a task says so (none does).
- No new dependencies (no npm, no new pip packages).
- Rendered videos never land in the repo; default output dir `~/Videos/rhyflitzer`.
- Region of every scene: `hochrhein`. Scene duration (from `buildTrack(path).duration`): 20–40 s inclusive.
- Every waypoint: within the scene's `radius` metres (horizontal) of its `near` point, and ≥ 1 m above `__mm.ground(x, z, y)`.
- Scene ids exactly: `holzbruecke`, `dampflok`, `hideout`, `plattform`.
- Output file name: `rhyflitzer-<id>-<YYYYMMDD>.mp4`.
- Browser tests run in the foreground (stack rule); commit and push before running the slow browser test.

## Review Focus

1. `--out-dir` given as a path inside the repo via `..` or a symlink-free relative path (`./out`) → refused (resolved path check). Test in Task 2.
2. `--only` with an unknown id → exit 2 with the unknown id named, nothing rendered. Test in Task 2.
3. A manifest scene whose `near` is a landmark key missing from the world file → node test fails with the scene id, not a TypeError. Test in Task 1.
4. A scene path file the game would reject (bad `format`/`version`) → node test fails via `parseCamPath` error. Test in Task 1.
5. One scene render fails → the batch stops and returns that exit code; later scenes are not started. Test in Task 2.

---

### Task 1: Scene paths and manifest

**Files:**
- Create: `marketing/youtube/scenes.json`
- Create: `marketing/youtube/scenes/holzbruecke.json`, `dampflok.json`, `hideout.json`, `plattform.json`
- Test: `tests/scenes.test.mjs`

**Interfaces:**
- Produces: manifest shape
  `{ "region": "hochrhein", "scenes": [ { "id", "path", "near", "radius", "title": {"de","en"}, "description": {"de","en"} } ] }`
  where `path` is relative to `marketing/youtube/`, `near` is a key of `data/world_hochrhein.json` `anchors.landmarks`
  or `{ "x": number, "z": number }`, `radius` in metres.
- Scenes: `holzbruecke` near `holzbruecke` (-1182.4, -83.4); `dampflok` near `stationSisseln` (1940.5, 539.0);
  `hideout` near `{ "x": -703.7, "z": 1423.6 }` (`hideout.js:8`, `HIDEOUT.mouth`); `plattform` near `plattform` (304.8, 427.1).
  Radius 250 for all unless a scene needs less.

- [ ] **Step 1: Write the failing test** `tests/scenes.test.mjs`

```js
// #536: the YouTube scene paths -- valid campaths in hochrhein, 20-40 s, near what they show.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseCamPath, buildTrack } from '../campath.js';

const BASE = new URL('../marketing/youtube/', import.meta.url);
const manifest = JSON.parse(readFileSync(new URL('scenes.json', BASE), 'utf8'));
const landmarks = JSON.parse(readFileSync(new URL('../data/world_hochrhein.json', import.meta.url), 'utf8')).anchors.landmarks;
const nearPoint = (near) => (typeof near === 'string' ? landmarks[near] : near);

test('manifest_FourScenes_ExpectedIds', () => {
  assert.equal(manifest.region, 'hochrhein');
  assert.deepEqual(manifest.scenes.map(s => s.id).sort(), ['dampflok', 'hideout', 'holzbruecke', 'plattform']);
});
for (const s of manifest.scenes) {
  test(`scene_${s.id}_TextsInDeAndEn`, () => {
    for (const k of ['title', 'description']) for (const l of ['de', 'en']) assert.ok(s[k]?.[l]?.trim(), `${s.id}.${k}.${l}`);
  });
  test(`scene_${s.id}_ParsesAsHochrheinCamPath`, () => {
    const r = parseCamPath(readFileSync(new URL(s.path, BASE), 'utf8'));
    assert.equal(r.error, undefined, `${s.id}: ${r.error}`);
    assert.equal(r.path.region, 'hochrhein');
  });
  test(`scene_${s.id}_Lasts20To40Seconds`, () => {
    const { path } = parseCamPath(readFileSync(new URL(s.path, BASE), 'utf8'));
    const d = buildTrack(path).duration;
    assert.ok(d >= 20 && d <= 40, `${s.id}: ${d.toFixed(1)} s`);
  });
  test(`scene_${s.id}_EveryWaypointNearItsSubject`, () => {
    const c = nearPoint(s.near);
    assert.ok(c && Number.isFinite(c.x) && Number.isFinite(c.z), `${s.id}: unknown near ${JSON.stringify(s.near)}`);
    const { path } = parseCamPath(readFileSync(new URL(s.path, BASE), 'utf8'));
    for (const [i, p] of path.points.entries()) {
      const d = Math.hypot(p.x - c.x, p.z - c.z);
      assert.ok(d <= s.radius, `${s.id} point ${i}: ${d.toFixed(0)} m > ${s.radius} m`);
    }
  });
}
```

- [ ] **Step 2: Run it** — `node --test tests/scenes.test.mjs` → FAIL (`scenes.json` missing).

- [ ] **Step 3: Author the four paths and the manifest.** Waypoints are world metres (x east, z south, y up), yaw/pitch
  degrees, game heading forward = (cos yaw, sin yaw). Measure ground heights with a short Playwright session
  (load the game as `scripts/campath_video.py` `start_page` does, then `page.evaluate("([x,z]) => __mm.ground(x, z)", …)`);
  each point ≥ 1 m above ground (Holzbrücke deck points ~1.8 m above the deck: use `__mm.ground(x, z, y)` with a
  y above the deck). Scene content per the spec table: Holzbrücke along the deck, then rising to see both banks;
  Dampflok along the track at Bahnhof Sisseln; Hideout approach to the tunnel mouth and the first metres in;
  Plattform rising past the stair to the deck, turning to the DSM chimney (`dsmChimney` 1065.2, 345.1).
  Tune `speed`/`ease`/per-point `dt` until each lasts 20–40 s. Write de/en title and a 1–2 sentence description per
  scene (place names untranslated).

- [ ] **Step 4: Run it** — `node --test tests/scenes.test.mjs` → PASS; then `node --test tests/*.test.mjs` → all PASS.

- [ ] **Step 5: Commit** — `git add marketing tests/scenes.test.mjs && git commit -m "feat(marketing): add YouTube scene camera paths (#536)"`

### Task 2: Batch renderer `scripts/scene_videos.py`

**Files:**
- Create: `scripts/scene_videos.py`
- Test: `tests/test_scene_videos.py`

**Interfaces:**
- Consumes: Task 1 manifest; `campath_video.main(argv: list[str]) -> int` (existing).
- Produces:
  - `load_manifest(path: Path) -> list[dict]` — the `scenes` list; each scene's `path` resolved to an absolute `Path` relative to the manifest's directory.
  - `select_scenes(scenes: list[dict], only: list[str] | None) -> list[dict]` — manifest order; `ValueError` naming unknown ids.
  - `inside_repo(path: Path, root: Path = ROOT) -> bool` — on resolved paths.
  - `out_name(scene_id: str, day: datetime.date) -> str` — `rhyflitzer-<id>-<YYYYMMDD>.mp4`.
  - `render_args(scene: dict, out: Path, args) -> list[str]` — argv for `campath_video.main`: `--path`, `--out`, `--fps`, `--crf`, `--size WxH`, plus `--no-terrain` when set.
  - `render_all(scenes, out_dir: Path, args, render=campath_video.main) -> int` — renders in order, returns the first non-zero code and stops; 0 when all succeed.
  - CLI: `--manifest` (default `ROOT/marketing/youtube/scenes.json`), `--out-dir` (default `~/Videos/rhyflitzer`, created if missing), `--only` (repeatable), `--fps` (60), `--crf` (18), `--size` (`campath_video.parse_size`, default 1920x1080), `--no-terrain`. In-repo out-dir or unknown `--only` → message on stderr, exit 2. Module docstring with usage examples like `campath_video.py`'s.

- [ ] **Step 1: Write the failing tests** `tests/test_scene_videos.py` (import like `tests/test_campath_video.py`):

```python
def test_load_manifest_lists_four_scenes_with_absolute_paths():
    scenes = sv.load_manifest(sv.ROOT / "marketing/youtube/scenes.json")
    assert {s["id"] for s in scenes} == {"holzbruecke", "dampflok", "hideout", "plattform"}
    assert all(s["path"].is_absolute() and s["path"].exists() for s in scenes)

def test_select_scenes_keeps_manifest_order_and_rejects_unknown():
    scenes = [{"id": "a"}, {"id": "b"}, {"id": "c"}]
    assert [s["id"] for s in sv.select_scenes(scenes, None)] == ["a", "b", "c"]
    assert [s["id"] for s in sv.select_scenes(scenes, ["c", "a"])] == ["a", "c"]
    with pytest.raises(ValueError, match="zzz"):
        sv.select_scenes(scenes, ["a", "zzz"])

def test_inside_repo_resolves_relative_and_dotdot(tmp_path):
    assert sv.inside_repo(sv.ROOT / "out")
    assert sv.inside_repo(sv.ROOT / "scripts" / ".." / "out")
    assert not sv.inside_repo(tmp_path)

def test_out_name_is_stamped_by_day():
    assert sv.out_name("hideout", datetime.date(2026, 12, 7)) == "rhyflitzer-hideout-20261207.mp4"

def test_render_args_pass_through_options(tmp_path):
    args = argparse.Namespace(fps=30, crf=20, size=(1280, 720), no_terrain=True)
    argv = sv.render_args({"id": "x", "path": tmp_path / "x.json"}, tmp_path / "x.mp4", args)
    assert argv[argv.index("--path") + 1] == str(tmp_path / "x.json")
    assert argv[argv.index("--out") + 1] == str(tmp_path / "x.mp4")
    assert argv[argv.index("--fps") + 1] == "30" and argv[argv.index("--crf") + 1] == "20"
    assert argv[argv.index("--size") + 1] == "1280x720" and "--no-terrain" in argv

def test_render_all_stops_at_first_failure(tmp_path):
    calls = []
    def fake(argv):
        calls.append(argv); return 1 if len(calls) == 2 else 0
    args = argparse.Namespace(fps=60, crf=18, size=(1920, 1080), no_terrain=False)
    scenes = [{"id": i, "path": tmp_path / f"{i}.json"} for i in "abc"]
    assert sv.render_all(scenes, tmp_path, args, render=fake) == 1
    assert len(calls) == 2

def test_main_refuses_out_dir_inside_repo(capsys):
    assert sv.main(["--out-dir", str(sv.ROOT / "videos")]) == 2
    assert "outside the repo" in capsys.readouterr().err

def test_main_rejects_unknown_only(tmp_path, capsys):
    assert sv.main(["--out-dir", str(tmp_path), "--only", "nope"]) == 2
    assert "nope" in capsys.readouterr().err
```

- [ ] **Step 2: Run** — `python -m pytest tests/test_scene_videos.py -q` → FAIL (module missing).

- [ ] **Step 3: Implement** `scripts/scene_videos.py` per the Interfaces block. `main` validates (in-repo out-dir, unknown `--only`) **before** checking ffmpeg or starting a browser; the ffmpeg check stays in `campath_video.main`.

- [ ] **Step 4: Run** — `python -m pytest tests/test_scene_videos.py tests/test_campath_video.py -q` → PASS.

- [ ] **Step 5: Commit** — `git commit -m "feat(marketing): batch-render the YouTube scenes (#536)"`

### Task 3: Ground clearance browser test

**Files:**
- Create: `tests/test_scene_paths.py`

**Interfaces:**
- Consumes: Task 1 manifest and paths; `server` fixture (`tests/conftest.py`); `scripts/shots.py` `ARGS`, `READY`, `LOADED`, `T`.

- [ ] **Step 1: Write the test** `test_every_scene_waypoint_is_above_the_ground(server)`: launch Chromium with `shots.ARGS`
  (viewport 480x270), `goto f"{server}/index.html?region=hochrhein"`, wait `shots.READY`, click `#cruisebtn`, wait
  `shots.LOADED` with arg `True` (real terrain). For every scene and waypoint,
  `g = page.evaluate("([x, z, y]) => __mm.ground(x, z, y)", [p["x"], p["z"], p["y"]])`; assert
  `p["y"] - g >= 1.0`, message `"<id> point <i>: <clearance> m"`. Collect all failures, assert the list is empty. No page errors.

- [ ] **Step 2: Commit and push the branch first** (stack rule), then run in the foreground with a generous timeout:
  `python -m pytest tests/test_scene_paths.py -v` → PASS. A failure means a waypoint is too low: raise it in Task 1's file, re-run Task 1's node test.

- [ ] **Step 3: Commit** — `git commit -m "test(marketing): scene waypoints stay above the ground (#536)"`

### Task 4: Runbook `marketing/youtube/README.md`

**Files:**
- Create: `marketing/youtube/README.md` (German, real umlauts, capitalised `Du`)

- [ ] **Step 1: Write the runbook** with these sections:
  1. Zweck: Videos für die Rhyflitzer-Playlist im gemeinsamen Kanal (freaxnx01/freaxnx01.github.io#35).
  2. Voraussetzungen: ffmpeg, Playwright, GPU-Browser via `PW_CDP_ENDPOINT` (`tests/gpu_browser.py`), sonst SwiftShader (langsam).
  3. Rendern: `python scripts/scene_videos.py`, `--only hideout`, Vorschau `--size 640x360 --fps 10`, Ausgabe `~/Videos/rhyflitzer/` (nie ins Repo).
  4. Szene ändern: Pfad im Spiel laden/aufnehmen (#900-Panel, Export), Datei in `scenes/` ersetzen, `node --test tests/scenes.test.mjs` und `tests/test_scene_paths.py`.
  5. Musik: Videos sind stumm; Musik in YouTube Studio hinzufügen — YouTube-Audiomediathek oder ein Titel, dessen Lizenz es erlaubt (Spielmusik siehe `CREDITS.md`).
  6. Upload-Checkliste (aus #35): Playlist Rhyflitzer, „Für Kinder gemacht“ bewusst setzen, keine Monetarisierung (CC BY-NC-SA-Modell), Titel/Beschreibung aus `scenes.json` (de + en), Credits in die Beschreibung.
  7. Beschreibungsvorlage: Szenentext de, Szenentext en, Link https://github.freaxnx01.ch/game-rhyflitzer/, Block „Credits“ = Verweis, die Daten- und Modell-Credits aus `CREDITS.md` einzufügen (swisstopo, OSM/ODbL, CC-BY-Modelle, Musik falls verwendet).

- [ ] **Step 2: Verify** every command in the runbook runs as written: `python scripts/scene_videos.py --help` exits 0, and the paths named exist.

- [ ] **Step 3: Commit** — `git commit -m "docs(marketing): YouTube runbook for the scene videos (#536)"`

### Task 5: Smoke render (optional, foreground)

- [ ] **Step 1:** With ffmpeg available, run `python scripts/scene_videos.py --only plattform --size 640x360 --fps 10 --out-dir "$(mktemp -d)"` in the foreground (timeout ≥ 30 min). Expected: exit 0 and an MP4. If ffmpeg or time is not available, say so in the PR instead of skipping silently. Note in the PR whether the dampflok preview catches the loco (render `--only dampflok` the same way if time allows). Delete the temp dir.
