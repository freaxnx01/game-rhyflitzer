# Mood Video Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Render one silent 1080p60 mood video for YouTube from seven short in-game shots (harvester on a field, Holzbrücke, the Fricktal view near Gipf-Oberfrick, Münster, DSM, Landi-Turm, Plattform), joined with crossfades, plus a German runbook with de/en texts.

**Architecture:** A committed montage manifest lists the shots in cut order, each a committed #900 camera path plus optional scene setup (a parked, visible vehicle). The pure module `moodvideo.js` validates the manifest. `scripts/mood_video.py` renders each shot frame by frame in stepped mode (reusing `campath_video.py`'s helpers), then joins the shot files with one ffmpeg `xfade` filter graph into a file outside the repo.

**Tech Stack:** Vanilla ES modules + `node --test`; Python 3, Playwright, ffmpeg, pytest.

**Spec:** `docs/superpowers/specs/2026-12-07-mood-video-design.md`

## Global Constraints

- Buildless: no npm dependencies, no `package.json` change; Python uses only what `scripts/campath_video.py` already uses.
- No change to game behaviour and **no edit to `scripts/campath_video.py`** (#758 builds on it). Import its helpers.
- Do not create `marketing/youtube/README.md`, `scripts/scene_videos.py` (#536), `marketing/youtube/postauto-suedspange.*`, `scripts/postauto_video.py`, `charter.js` (#758).
- Never write video into the repo: the script refuses `--out` / `--keep-shots` inside the repo root.
- Browser tests and renders run in the **foreground** with a generous timeout, under `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0` on agent-dev.
- No CHANGELOG entry (players see no change).
- Commit and push the branch before any slow browser check.

## File Structure

| File | Responsibility |
|---|---|
| `moodvideo.js` | pure: `MONTAGE_FORMAT`, `parseMontage`, `resolveNear`, `MONTAGE_LIMITS` |
| `tests/moodvideo.test.mjs` | node: parser unit tests + the committed manifest and all its shot paths |
| `scripts/mood_video.py` | CLI: per-shot stepped render + `xfade` join |
| `tests/test_mood_video.py` | pytest: pure helpers of the script |
| `tests/test_mood_shots.py` | browser: ground clearance per shot, harvester loaded and visible |
| `marketing/youtube/mood/montage.json` | the manifest |
| `marketing/youtube/mood/shots/*.json` | seven `rhyflitzer-campath` v1 paths |
| `marketing/youtube/mood/README.md` | German runbook + de/en title and description |

---

### Task 1: `moodvideo.js` — manifest parser

**Files:**
- Create: `moodvideo.js`
- Test: `tests/moodvideo.test.mjs`

**Interfaces:**
- `parseMontage(input: string | object) → { montage } | { error: 'json'|'format'|'version'|'region'|'season'|'crossfade'|'shots'|'shot' , at?: number }`
- `resolveNear(near: string | {x,z}, landmarks: object) → { x, z } | null`
- `MONTAGE_LIMITS = { crossfade: [0.3, 2], shots: [1, 20], radius: [10, 1000] }`, `MONTAGE_SEASONS = ['green', 'autumn', 'winter']`

- [ ] **Step 1: Write the failing test**

```js
// tests/moodvideo.test.mjs — #766: the mood video's montage manifest. Pure module, node --test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseMontage, resolveNear, MONTAGE_FORMAT } from '../moodvideo.js';

const shot = (over = {}) => ({ id: 'holzbruecke', path: 'shots/holzbruecke.json', near: 'holzbruecke', radius: 250, ...over });
const base = (over = {}) => ({
  format: MONTAGE_FORMAT, version: 1, region: 'hochrhein', season: 'green', crossfade: 0.8,
  title: { de: 'T', en: 'T' }, description: { de: 'D', en: 'D' }, shots: [shot()], ...over,
});

test('parseMontage_ValidObject_ReturnsMontage', () => {
  const r = parseMontage(base());
  assert.equal(r.error, undefined);
  assert.equal(r.montage.shots[0].id, 'holzbruecke');
});
test('parseMontage_String_ParsesJson', () => {
  assert.equal(parseMontage(JSON.stringify(base())).montage.region, 'hochrhein');
  assert.equal(parseMontage('{').error, 'json');
});
test('parseMontage_WrongHeader_NamedError', () => {
  assert.equal(parseMontage(base({ format: 'x' })).error, 'format');
  assert.equal(parseMontage(base({ version: 2 })).error, 'version');
  assert.equal(parseMontage(base({ region: '' })).error, 'region');
  assert.equal(parseMontage(base({ season: 'summer' })).error, 'season');
});
test('parseMontage_CrossfadeOutOfRange_Error', () => {
  assert.equal(parseMontage(base({ crossfade: 0.1 })).error, 'crossfade');
  assert.equal(parseMontage(base({ crossfade: 3 })).error, 'crossfade');
});
test('parseMontage_NoShots_Error', () => {
  assert.equal(parseMontage(base({ shots: [] })).error, 'shots');
});
test('parseMontage_BadShot_ErrorWithIndex', () => {
  const r = parseMontage(base({ shots: [shot(), shot({ id: 'x', path: '../escape.json' })] }));
  assert.deepEqual([r.error, r.at], ['shot', 1]);
  assert.equal(parseMontage(base({ shots: [shot({ id: 'Bad Id' })] })).error, 'shot');
  assert.equal(parseMontage(base({ shots: [shot(), shot()] })).error, 'shot');   // duplicate id
  assert.equal(parseMontage(base({ shots: [shot({ radius: 5 })] })).error, 'shot');
  assert.equal(parseMontage(base({ shots: [shot({ place: { x: 1, z: 2 } })] })).error, 'shot');   // place without vehicle
  assert.equal(parseMontage(base({ shots: [shot({ vehicle: 'harvester' })] })).error, 'shot');     // vehicle without place
});
test('parseMontage_VehicleShot_KeepsPlace', () => {
  const s = shot({ id: 'harvester', path: 'shots/harvester.json', near: { x: 10, z: 20 }, vehicle: 'harvester', place: { x: 10, z: 20, th: 1.5 } });
  const r = parseMontage(base({ shots: [s] }));
  assert.deepEqual(r.montage.shots[0].place, { x: 10, z: 20, th: 1.5 });
});
test('parseMontage_MissingTexts_Error', () => {
  assert.equal(parseMontage(base({ title: { de: 'T' } })).error, 'format');
});
test('resolveNear_LandmarkKeyOrPoint', () => {
  const lm = { holzbruecke: { x: -1182.4, z: -83.4, kind: 'bridgeWood' } };
  assert.deepEqual(resolveNear('holzbruecke', lm), { x: -1182.4, z: -83.4 });
  assert.deepEqual(resolveNear({ x: 1, z: 2 }, lm), { x: 1, z: 2 });
  assert.equal(resolveNear('nowhere', lm), null);
  assert.equal(resolveNear({ x: 'a', z: 2 }, lm), null);
});
```

- [ ] **Step 2: Run it to see it fail** — `node --test tests/moodvideo.test.mjs` → FAIL (module not found).

- [ ] **Step 3: Implement `moodvideo.js`**

```js
// moodvideo.js (#766): the mood video's montage manifest -- an ordered list of #900 camera-path shots joined with crossfades.
// Pure: no DOM, no three.js (node --test and scripts/mood_video.py's browser check both read the same rules).
// See docs/superpowers/specs/2026-12-07-mood-video-design.md.

export const MONTAGE_FORMAT = 'rhyflitzer-montage';
export const MONTAGE_VERSION = 1;
export const MONTAGE_SEASONS = ['green', 'autumn', 'winter'];
export const MONTAGE_LIMITS = { crossfade: [0.3, 2], shots: [1, 20], radius: [10, 1000] };

const ID = /^[a-z0-9-]{1,32}$/;
const PATH = /^shots\/[a-z0-9-]+\.json$/;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const inRange = (v, [lo, hi]) => isNum(v) && v >= lo && v <= hi;
const isText = (v) => typeof v === 'string' && v.trim() !== '';
const hasTexts = (t) => !!t && isText(t.de) && isText(t.en);
const isPoint = (p) => !!p && isNum(p.x) && isNum(p.z);

function validNear(near) {
  return isText(near) || isPoint(near);
}

function validShot(s) {
  if (!s || typeof s !== 'object') return false;
  if (!ID.test(s.id ?? '') || !PATH.test(s.path ?? '')) return false;
  if (!validNear(s.near) || !inRange(s.radius, MONTAGE_LIMITS.radius)) return false;
  const hasVehicle = s.vehicle !== undefined, hasPlace = s.place !== undefined;
  if (hasVehicle !== hasPlace) return false;
  if (!hasVehicle) return true;
  return isText(s.vehicle) && isPoint(s.place) && isNum(s.place.th ?? 0);
}

function headerError(m) {
  if (m.format !== MONTAGE_FORMAT || !hasTexts(m.title) || !hasTexts(m.description)) return 'format';
  if (m.version !== MONTAGE_VERSION) return 'version';
  if (!isText(m.region)) return 'region';
  if (!MONTAGE_SEASONS.includes(m.season)) return 'season';
  if (!inRange(m.crossfade, MONTAGE_LIMITS.crossfade)) return 'crossfade';
  if (!Array.isArray(m.shots) || !inRange(m.shots.length, MONTAGE_LIMITS.shots)) return 'shots';
  return null;
}

function shotError(shots) {
  const seen = new Set();
  for (let i = 0; i < shots.length; i++) {
    if (!validShot(shots[i]) || seen.has(shots[i].id)) return { error: 'shot', at: i };
    seen.add(shots[i].id);
  }
  return null;
}

export function parseMontage(input) {
  let m = input;
  if (typeof input === 'string') {
    try { m = JSON.parse(input); } catch { return { error: 'json' }; }
  }
  if (!m || typeof m !== 'object') return { error: 'format' };
  const header = headerError(m);
  if (header) return { error: header };
  return shotError(m.shots) ?? { montage: m };
}

export function resolveNear(near, landmarks) {
  if (isPoint(near)) return { x: near.x, z: near.z };
  const lm = isText(near) ? landmarks?.[near] : null;
  return lm && isPoint(lm) ? { x: lm.x, z: lm.z } : null;
}
```

- [ ] **Step 4: Run the test** — `node --test tests/moodvideo.test.mjs` → PASS.
- [ ] **Step 5: Commit** — `git add moodvideo.js tests/moodvideo.test.mjs && git commit -m "feat(marketing): montage manifest parser for the mood video (#766)"`

---

### Task 2: `scripts/mood_video.py` — pure helpers

**Files:**
- Create: `scripts/mood_video.py`
- Test: `tests/test_mood_video.py`

**Interfaces:**
- `query_for(shot: dict, region: str, season: str) -> str` → `"?region=hochrhein&season=green&advent=0[&vehicle=<id>]"`
- `xfade_offsets(durations: list[float], fade: float) -> list[float]` (len n−1; offset_i = sum(d[0..i]) − (i+1)·fade)
- `xfade_filter(n: int, offsets: list[float], fade: float) -> str`
- `join_cmd(files: list[str], offsets: list[float], fade: float, out: str, crf: int) -> list[str]`
- `inside_repo(path: Path) -> bool`
- `select_shots(shots: list[dict], only: list[str] | None) -> list[dict]` (raises `ValueError` on an unknown id)
- `default_out(now) -> Path` → `~/Videos/rhyflitzer/rhyflitzer-mood-YYYYMMDD.mp4`
- `check_durations(durations, fade) -> None` (raises `ValueError` if any shot ≤ 2 × fade)

- [ ] **Step 1: Write the failing test**

```python
"""#766: the pure parts of scripts/mood_video.py (no browser)."""
import datetime
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parents[1] / "scripts"))
import mood_video as mv  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]


def test_query_for_pins_season_and_advent_off():
    assert mv.query_for({"id": "a"}, "hochrhein", "green") == "?region=hochrhein&season=green&advent=0"


def test_query_for_adds_vehicle():
    q = mv.query_for({"id": "h", "vehicle": "harvester"}, "hochrhein", "green")
    assert q.endswith("&vehicle=harvester")


def test_xfade_offsets_subtract_each_fade():
    assert mv.xfade_offsets([5.0, 6.0, 4.0], 1.0) == pytest.approx([4.0, 9.0])
    assert mv.xfade_offsets([5.0], 1.0) == []


def test_xfade_filter_chains_labels():
    f = mv.xfade_filter(3, [4.0, 9.0], 1.0)
    assert "[0:v][1:v]xfade=transition=fade:duration=1.000:offset=4.000[v1]" in f
    assert "[v1][2:v]xfade=transition=fade:duration=1.000:offset=9.000[vout]" in f


def test_join_cmd_one_input_per_file_and_h264():
    cmd = mv.join_cmd(["a.mp4", "b.mp4"], [4.0], 0.8, "out.mp4", 18)
    assert cmd[0] == "ffmpeg" and cmd[-1] == "out.mp4"
    assert [cmd[i + 1] for i, c in enumerate(cmd) if c == "-i"] == ["a.mp4", "b.mp4"]
    assert cmd[cmd.index("-map") + 1] == "[vout]"
    assert cmd[cmd.index("-c:v") + 1] == "libx264"
    assert cmd[cmd.index("-pix_fmt") + 1] == "yuv420p"
    assert "+faststart" in cmd


def test_join_cmd_single_file_copies():
    cmd = mv.join_cmd(["a.mp4"], [], 0.8, "out.mp4", 18)
    assert "-filter_complex" not in cmd
    assert cmd[cmd.index("-c") + 1] == "copy"


def test_inside_repo():
    assert mv.inside_repo(ROOT / "marketing" / "x.mp4")
    assert not mv.inside_repo(Path("/tmp/x.mp4"))


def test_select_shots_keeps_manifest_order():
    shots = [{"id": "a"}, {"id": "b"}, {"id": "c"}]
    assert [s["id"] for s in mv.select_shots(shots, None)] == ["a", "b", "c"]
    assert [s["id"] for s in mv.select_shots(shots, ["c", "a"])] == ["a", "c"]
    with pytest.raises(ValueError):
        mv.select_shots(shots, ["zzz"])


def test_default_out_outside_repo_and_dated():
    out = mv.default_out(datetime.datetime(2026, 12, 7, 20, 0))
    assert out.name == "rhyflitzer-mood-20261207.mp4"
    assert not mv.inside_repo(out)


def test_check_durations_needs_more_than_two_fades():
    mv.check_durations([5.0, 4.0], 0.8)
    with pytest.raises(ValueError):
        mv.check_durations([5.0, 1.5], 0.8)


def test_main_refuses_out_inside_repo(capsys):
    assert mv.main(["--out", str(ROOT / "x.mp4")]) == 2
    assert "inside the repo" in capsys.readouterr().err
```

- [ ] **Step 2: Run to see it fail** — `python3 -m pytest tests/test_mood_video.py -q` → FAIL (no module).

- [ ] **Step 3: Implement the helpers and the argument checks** (the browser part is Task 3; here `run()` may be a stub that Task 3 replaces — but `main` must already do every check before it)

```python
#!/usr/bin/env python3
"""#766: the mood video -- several #900 camera-path shots rendered frame by frame (#875) and joined with crossfades.

    python scripts/mood_video.py                                  # all shots, 1920x1080 60 fps, into ~/Videos/rhyflitzer/
    python scripts/mood_video.py --size 640x360 --fps 10          # quick preview
    python scripts/mood_video.py --only harvester --only holzbruecke --keep-shots /tmp/mood

Silent (music is added in YouTube Studio), no HUD. PW_CDP_ENDPOINT selects the GPU browser (tests/gpu_browser.py).
ffmpeg must be on the PATH. Never writes into the repo.
"""
from __future__ import annotations

import argparse
import datetime
import json
import shutil
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
sys.path.insert(0, str(ROOT / "tests"))

import campath_video as cv  # noqa: E402  frame_count, ffmpeg_cmd, png_bytes, parse_size, MIN_FPS

DEFAULT_MANIFEST = ROOT / "marketing" / "youtube" / "mood" / "montage.json"


def query_for(shot: dict, region: str, season: str) -> str:
    query = f"?region={region}&season={season}&advent=0"
    return query + (f"&vehicle={shot['vehicle']}" if shot.get("vehicle") else "")


def xfade_offsets(durations: list[float], fade: float) -> list[float]:
    offsets, total = [], 0.0
    for i, d in enumerate(durations[:-1]):
        total += d
        offsets.append(total - (i + 1) * fade)
    return offsets


def xfade_filter(n: int, offsets: list[float], fade: float) -> str:
    parts, prev = [], "[0:v]"
    for i in range(1, n):
        label = "[vout]" if i == n - 1 else f"[v{i}]"
        parts.append(f"{prev}[{i}:v]xfade=transition=fade:duration={fade:.3f}:offset={offsets[i - 1]:.3f}{label}")
        prev = label
    return ";".join(parts)


def join_cmd(files: list[str], offsets: list[float], fade: float, out: str, crf: int) -> list[str]:
    inputs = [arg for f in files for arg in ("-i", f)]
    if len(files) == 1:
        return ["ffmpeg", "-y", *inputs, "-c", "copy", "-movflags", "+faststart", out]
    return ["ffmpeg", "-y", *inputs, "-filter_complex", xfade_filter(len(files), offsets, fade),
            "-map", "[vout]", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", str(crf), "-preset", "slow",
            "-movflags", "+faststart", out]


def inside_repo(path: Path) -> bool:
    return path.expanduser().resolve().is_relative_to(ROOT)


def select_shots(shots: list[dict], only: list[str] | None) -> list[dict]:
    if not only:
        return list(shots)
    unknown = sorted(set(only) - {s["id"] for s in shots})
    if unknown:
        raise ValueError(f"unknown shot id(s): {', '.join(unknown)}")
    return [s for s in shots if s["id"] in only]


def default_out(now) -> Path:
    return Path.home() / "Videos" / "rhyflitzer" / f"rhyflitzer-mood-{now:%Y%m%d}.mp4"


def check_durations(durations: list[float], fade: float) -> None:
    short = [d for d in durations if d <= 2 * fade]
    if short and len(durations) > 1:
        raise ValueError(f"every shot must be longer than two crossfades ({2 * fade:.1f} s), got {short}")


def fail(message: str, code: int = 2) -> int:
    print(message, file=sys.stderr)
    return code


def parse_args(argv):
    ap = argparse.ArgumentParser(description="Render the mood video (#766): camera-path shots joined with crossfades.")
    ap.add_argument("--manifest", type=Path, default=DEFAULT_MANIFEST)
    ap.add_argument("--out", type=Path, default=None, help="output video (default ~/Videos/rhyflitzer/rhyflitzer-mood-<date>.mp4)")
    ap.add_argument("--only", action="append", default=None, help="render only this shot id (repeatable)")
    ap.add_argument("--keep-shots", type=Path, default=None, help="keep the per-shot videos in this directory")
    ap.add_argument("--fps", type=int, default=60)
    ap.add_argument("--crf", type=int, default=18)
    ap.add_argument("--size", type=cv.parse_size, default=(1920, 1080))
    ap.add_argument("--no-terrain", action="store_true")
    args = ap.parse_args(argv)
    if args.fps < cv.MIN_FPS:
        ap.error(f"--fps must be at least {cv.MIN_FPS}")
    if args.out is None:
        args.out = default_out(datetime.datetime.now())
    return args


def main(argv=None) -> int:
    args = parse_args(argv)
    for label, path in (("--out", args.out), ("--keep-shots", args.keep_shots)):
        if path is not None and inside_repo(path):
            return fail(f"{label} {path} is inside the repo; videos never go into the repo")
    if shutil.which("ffmpeg") is None:
        return fail("ffmpeg is not on the PATH (needed to encode H.264). Install it first, e.g. apt install ffmpeg.")
    try:
        manifest = json.loads(args.manifest.read_text(encoding="utf-8"))
        shots = select_shots(manifest["shots"], args.only)
    except (OSError, json.JSONDecodeError, KeyError, ValueError) as e:
        return fail(f"cannot use the manifest {args.manifest}: {e}")
    return render_all(args, manifest, shots)


if __name__ == "__main__":
    sys.exit(main())
```

(`render_all` is defined in Task 3; until then `main` is only reached by the `--out` refusal test, which returns before it.)

- [ ] **Step 4: Run** — `python3 -m pytest tests/test_mood_video.py tests/test_campath_video.py -q` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(marketing): mood video script helpers (#766)"`

---

### Task 3: `scripts/mood_video.py` — render and join

**Files:**
- Modify: `scripts/mood_video.py`

**Interfaces:**
- `render_all(args, manifest, shots) -> int` — one browser, one shot file per shot in `--keep-shots` or a `tempfile.TemporaryDirectory()`, then `join_cmd` → `subprocess.run`; exit 1 and no `--out` on any failure.
- `render_shot(context, base_url, shot, manifest, args, out: Path) -> tuple[int, float]` — (exit code, shot duration).
- `prepare_page(page, base_url, shot, manifest, args)` — opens `base_url + "/index.html" + query_for(...)`, waits `shots.READY`, clicks `#cruisebtn`, waits `shots.LOADED`; with `shot["vehicle"]`: `__mm.place(x, z, th)` then `wait_for_function("(id) => __mm.gltfVehicle(id).state === 'ready'", arg=shot['vehicle'], timeout=shots.T)`; without: press `KeyV` once (hide the car, as `campath_video.start_page`).

- [ ] **Step 1: Implement** — reuse `gpu_browser.resolve_endpoint`, `shots.serve`, `hermetic_api.route_gallery`, and mirror `campath_video.run`/`capture` per shot: load `(ROOT/manifest_dir/shot.path)` text via `__mm.campath.load`, `__mm.stepped(true)`, `__mm.campath.play({ record: false })`, read `state().duration`, capture `cv.frame_count(duration, fps)` frames into `cv.ffmpeg_cmd(out, fps, crf)` with `cv.png_bytes(page.evaluate("(dt) => __mm.tick(dt, { grab: 'png' })", 1/fps))`, print progress every 30 frames; in `finally` `__mm.campath.stop(); __mm.stepped(false)` and close the page. A fresh page per shot (each shot has its own query). Collect durations, call `check_durations`, `xfade_offsets`, `join_cmd`; create `args.out.parent`; on ffmpeg failure delete a partial `args.out` and return 1. Keep each function ≤ 20 lines.
- [ ] **Step 2: Smoke** — with any one committed path (Task 4 not done yet: use a throwaway manifest in the scratch dir pointing at a temporary shot dir) run `python3 scripts/mood_video.py --manifest <scratch>/montage.json --size 320x180 --fps 10 --no-terrain --out /tmp/mood-smoke.mp4` under the memory cap, foreground; expect exit 0 and `ffprobe` showing a duration ≈ sum − fades. Note: `PATH` in the manifest is relative to the manifest file's directory.
- [ ] **Step 3: Run the unit tests again** — `python3 -m pytest tests/test_mood_video.py -q` → PASS.
- [ ] **Step 4: Commit and push** — `git commit -m "feat(marketing): render and crossfade the mood video shots (#766)" && git push`

---

### Task 4: the manifest and the seven shot paths

**Files:**
- Create: `marketing/youtube/mood/montage.json`, `marketing/youtube/mood/shots/{harvester,holzbruecke,gipf-oberfrick,muenster,dsm,landi,plattform}.json`
- Modify: `tests/moodvideo.test.mjs` (add the committed-files test)

- [ ] **Step 1: Write the failing test** (append to `tests/moodvideo.test.mjs`)

```js
import { readFileSync } from 'node:fs';
import { parseCamPath, buildTrack } from '../campath.js';

const MOOD = new URL('../marketing/youtube/mood/', import.meta.url);
const WORLD = JSON.parse(readFileSync(new URL('../data/world_hochrhein.json', import.meta.url), 'utf8'));

test('committedMontage_Valid_SevenShotsInOrder', () => {
  const r = parseMontage(readFileSync(new URL('montage.json', MOOD), 'utf8'));
  assert.equal(r.error, undefined, JSON.stringify(r));
  assert.deepEqual(r.montage.shots.map((s) => s.id),
    ['harvester', 'holzbruecke', 'gipf-oberfrick', 'muenster', 'dsm', 'landi', 'plattform']);
  assert.equal(r.montage.season, 'green');
  assert.equal(r.montage.shots[0].vehicle, 'harvester');
});

test('committedShots_ParseLast4To8SecondsAndStayNear', () => {
  const { montage } = parseMontage(readFileSync(new URL('montage.json', MOOD), 'utf8'));
  let total = 0;
  for (const s of montage.shots) {
    const parsed = parseCamPath(readFileSync(new URL(s.path, MOOD), 'utf8'));
    assert.ok(parsed.path, `${s.id}: ${parsed.error}`);
    assert.equal(parsed.path.region, montage.region, s.id);
    const d = buildTrack(parsed.path).duration;
    assert.ok(d >= 4 && d <= 8, `${s.id}: ${d.toFixed(2)} s`);
    total += d;
    const c = resolveNear(s.near, WORLD.anchors.landmarks);
    assert.ok(c, `${s.id}: near`);
    for (const p of parsed.path.points) assert.ok(Math.hypot(p.x - c.x, p.z - c.z) <= s.radius, `${s.id}: point too far`);
    if (s.place) assert.ok(Math.hypot(s.place.x - c.x, s.place.z - c.z) <= s.radius, `${s.id}: place too far`);
  }
  const film = total - (montage.shots.length - 1) * montage.crossfade;
  assert.ok(film >= 40 && film <= 60, `film ${film.toFixed(1)} s`);
});
```

- [ ] **Step 2: Run to see it fail** — `node --test tests/moodvideo.test.mjs` → FAIL (no files).
- [ ] **Step 3: Author the shots.** In a browser on the local server (`python3 -m http.server`), `?region=hochrhein&season=green&advent=0`: fly (F) to each place, set waypoints with ü (`[`), check each height with `__mm.ground(x, z, y)` (≥ 2 m clearance), export via `__mm.campath.get()`; set `speed`/`ease` so each shot lasts 4–8 s (slow, calm moves; `ease` 1–2). Places: harvester — a `cereal` field near Sisseln (from `world_hochrhein.json` landuse, close to a road), `place.th` so the header faces the camera at the start, orbit radius ~12–16 m (the harvester is 11.7 m long, `harvester.js:5`), `near` = the place point, `radius` 120; holzbruecke — `near: "holzbruecke"`, 250; gipf-oberfrick — `near: {x:1764.6,z:5094.5}`, radius 600, camera on the slope looking north (yaw ≈ −90°, pitch −5…−10°; if the measured terrain does not cover it, use the nearest high point inside the terrain over the Fricktal and say so in the PR); muenster — `"muenster"`, 300; dsm — `"dsmChimney"`, 400; landi — `"landiTurm"`, 150; plattform — `"plattform"`, 150.
- [ ] **Step 4: Write `montage.json`** with `format: "rhyflitzer-montage"`, `version: 1`, `region: "hochrhein"`, `season: "green"`, `crossfade: 0.8`, the shots in the order above, and the texts:
  - title de: „Rhyflitzer – Stimmungen vom Hochrhein“; en: “Rhyflitzer – Moods of the Upper Rhine”
  - description de/en: two or three sentences naming the places (Mähdrescher bei Sisseln, Holzbrücke Stein–Bad Säckingen, Blick ins Fricktal bei Gipf-Oberfrick, Fridolinsmünster, DSM, Landi-Turm, Plattform Sisslerfeld) and that everything is in-game footage; the game link and credits live in the runbook template (Task 6).
- [ ] **Step 5: Run** — `node --test tests/moodvideo.test.mjs` → PASS; then `node --test tests/*.test.mjs` → all PASS.
- [ ] **Step 6: Commit and push** — `git commit -m "feat(marketing): mood video shots and montage (#766)" && git push`

---

### Task 5: browser check of the shots

**Files:**
- Create: `tests/test_mood_shots.py`

- [ ] **Step 1: Write the test** (real world + terrain; slow; foreground). For each shot in the committed manifest, open `server + "/index.html" + mood_video.query_for(shot, region, season)` at 480x270, wait `shots.READY`, click `#cruisebtn`, wait `shots.LOADED` with terrain; then:
  - for every waypoint, `__mm.ground(p.x, p.z, p.y)` is at least 2 m below `p.y`;
  - for the harvester shot: after `__mm.place(...)`, `__mm.gltfVehicle('harvester').state === 'ready'` within `shots.T`, and `__mm.vehicle().gltf.id === 'harvester'`;
  - no `pageerror`.
  Use one browser for all shots, a new page per shot; reuse the `server` fixture from `tests/conftest.py`.

```python
"""#766: every mood-video waypoint clears the ground, and the harvester shot really shows the harvester.
Real world + terrain. Slow (Playwright): run in the foreground."""
import json
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import mood_video as mv  # noqa: E402
import shots  # noqa: E402

MANIFEST = ROOT / "marketing" / "youtube" / "mood" / "montage.json"
CLEARANCE = 2.0


def low_points(page, points):
    return page.evaluate("(pts) => pts.filter(p => p.y - __mm.ground(p.x, p.z, p.y) < %s)" % CLEARANCE, points)


def test_mood_shots_clear_the_ground_and_show_the_harvester(server):
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    problems = []
    with sync_playwright() as p:
        browser = p.chromium.launch(args=shots.ARGS)
        try:
            for shot in manifest["shots"]:
                page = browser.new_page(viewport={"width": 480, "height": 270})
                errors = []
                page.on("pageerror", lambda e: errors.append(str(e)))
                page.goto(server + "/index.html" + mv.query_for(shot, manifest["region"], manifest["season"]))
                page.wait_for_function(shots.READY, timeout=shots.T)
                page.click("#cruisebtn", timeout=shots.T)
                page.wait_for_function(shots.LOADED, arg=True, timeout=shots.T)
                path = json.loads((MANIFEST.parent / shot["path"]).read_text(encoding="utf-8"))
                low = low_points(page, path["points"])
                if low:
                    problems.append(f"{shot['id']}: {len(low)} waypoint(s) under {CLEARANCE} m clearance: {low[:2]}")
                if shot.get("vehicle"):
                    pl = shot["place"]
                    page.evaluate("(p) => __mm.place(p.x, p.z, p.th)", pl)
                    page.wait_for_function("(id) => __mm.gltfVehicle(id).state === 'ready'", arg=shot["vehicle"], timeout=shots.T)
                if errors:
                    problems.append(f"{shot['id']}: page error {errors[0]}")
                page.close()
        finally:
            browser.close()
    assert not problems, "\n".join(problems)
```

- [ ] **Step 2: Run** (foreground, capped): `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 python3 -m pytest tests/test_mood_shots.py -q` (timeout ≥ 20 min) → PASS. If a waypoint is too low, raise it in the shot file (fix the data, never the threshold).
- [ ] **Step 3: Commit and push** — `git commit -m "test(marketing): mood video shots clear the ground (#766)" && git push`

---

### Task 6: runbook

**Files:**
- Create: `marketing/youtube/mood/README.md`

- [ ] **Step 1: Write the runbook in German** (capitalised Du/Dir, real umlauts), with:
  1. Was es ist: Stimmungsvideo, sieben Einstellungen, Überblendungen, stumm, 1080p60.
  2. Voraussetzungen: ffmpeg, Playwright; GPU-Browser über `PW_CDP_ENDPOINT` (`tests/gpu_browser.py`), sonst SwiftShader (langsam).
  3. Rendern: `python3 scripts/mood_video.py` → `~/Videos/rhyflitzer/rhyflitzer-mood-<Datum>.mp4`; Vorschau `--size 640x360 --fps 10`; einzelne Einstellungen `--only <id>`; Einzeldateien behalten `--keep-shots <dir>`. Auf agent-dev unter `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0`, oder auf `agent-jobs`.
  4. Einstellungen ändern: Wegpunkte im Spiel setzen (ü / ö / ä, #900), `__mm.campath.get()` exportieren, Datei unter `shots/` ersetzen, `node --test tests/moodvideo.test.mjs` und `tests/test_mood_shots.py` laufen lassen.
  5. Musik: im YouTube-Studio-Editor (Audio Library) oder ein Titel mit passender Lizenz (`CREDITS.md`).
  6. Upload: Skill `youtube-upload-de-en`, Playlist „Rhyflitzer – Map Madness“; Regeln aus freaxnx01/freaxnx01.github.io#35 (Credits in der Beschreibung, „Made for Kids“ bewusst setzen, keine Monetarisierung, MP4 H.264 1080p, 60 fps).
  7. Titel und Beschreibung de + en (aus `montage.json`), plus Link https://github.freaxnx01.ch/game-rhyflitzer/ und den Credits-Block aus `CREDITS.md` (Kartendaten © OpenStreetMap-Mitwirkende, swisstopo usw. — wörtlich aus `CREDITS.md` übernehmen, nicht neu formulieren).
- [ ] **Step 2: Commit and push** — `git commit -m "docs(marketing): mood video runbook (#766)" && git push`

---

### Task 7: preview render

- [ ] **Step 1:** Foreground, capped: `python3 scripts/mood_video.py --size 640x360 --fps 10 --out /tmp/rhyflitzer-mood-preview.mp4`. Expect exit 0; `ffprobe -v error -show_entries format=duration -of csv=p=0 /tmp/rhyflitzer-mood-preview.mp4` between 40 and 60.
- [ ] **Step 2:** Extract one frame per shot (`ffmpeg -ss <mid of shot> -i … -frames:v 1 /tmp/mood-<id>.png`) and look at them: harvester visible on a field, bridge in view, valley view not inside a hill, no winter/snow/Advent tree. Fix shots that fail and re-run Tasks 4–5 checks.
- [ ] **Step 3:** In the PR body, list the preview's duration, the per-shot frame check, and anything moved or dropped (e.g. the Gipf-Oberfrick fallback). If the preview could not run (no GPU browser, timeout), say why. Delete `/tmp/rhyflitzer-mood-preview.mp4` and the frame PNGs.
- [ ] **Step 4: Full suite** — `node --test tests/*.test.mjs` and `python3 -m pytest tests/test_mood_video.py tests/test_campath_video.py -q` → all PASS.
