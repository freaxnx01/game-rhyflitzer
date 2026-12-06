# Königsweg underpass trail Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The two Königsweg underpass crossings at (4609, 5561) / (4609, 5565) are no longer capped by a dead end and follow the swissTLM3D heights like every other matched crossing.

**Architecture:** The pipeline keeps the paved track w56451841 that the Königsweg runs into as a #127 trail (`anchors.json` `trails`). A small idempotent step adds it to the committed world from a committed OSM excerpt, because CI has no Hochrhein extract. The game drops a `dead` cap that sits on the world's edge, where the clipped trail ends: the road goes on outside the world.

**Tech Stack:** Python 3 pipeline (shapely, pyosmium, pyproj via `pipeline/requirements.txt`, pytest), vanilla ES modules (`node --test`), Playwright browser tests.

**Spec:** `docs/superpowers/specs/2026-12-06-koenigsweg-underpass-trail-design.md`

## Global Constraints

- Never hand-edit `data/world_hochrhein.json`. It is changed only by running `pipeline/world_trails.py`.
- Trail id: `w56451841` only. The gravel track w738662261 is not added.
- Edge tolerance: `dropEdgeCaps` default `tol = 1` (m). Only caps with `kind === 'dead'` are dropped.
- Junction dedupe radius: 0.5 m.
- Do not touch `test_every_underpass_has_headroom` (it stays red at the uncapped TLM crossings; see #996).
- CHANGELOG entry under `[Unreleased]`, timestamped `TZ=Europe/Zurich date '+%F %H:%M'`, written for players.
- Every browser test runs in the foreground. Commit and push before running them.

## Review Focus

- Running `world_trails.py` twice must leave the file byte-identical (Task 1 test `test_merge_is_idempotent`).
- A `dead` cap in the interior of the world must still cap (Task 2 test `dropEdgeCaps keeps interior dead caps`).
- A `bridge` cap on the edge must still cap (Task 2, same test).
- No other crossing may change: diff `__mm.crossings()` before and after (Task 3 Step 5).
- The excerpt's Königsweg way must not be appended as a second Königsweg road (Task 1 test `test_merge_adds_only_the_trail`).

---

### Task 1: Pipeline: keep the track as a trail and add it to the world

**Files:**
- Create: `pipeline/koenigsweg_trail.osm`
- Create: `pipeline/world_trails.py`
- Create: `pipeline/tests/test_world_trails.py`
- Modify: `pipeline/anchors.json` (add the `trails` key)
- Modify: `docs/11-pipeline-osm.md:218-225` (the Hochrhein trail is no longer absent; document the step), `data/README.md` (one line on `world_trails.py`)
- Modify (generated): `data/world_hochrhein.json`

**Interfaces:**
- Produces: `merge(world: dict, roads: list[dict], junctions: list[list[float]]) -> tuple[int, int]`: appends the `trail` roads whose `(id, pts)` the world lacks, and the junctions not within 0.5 m of an existing one. Returns `(roads_added, junctions_added)`.
- Produces: `trail_roads(world: dict, osm_path: Path, spec: dict) -> tuple[list[dict], list]`: runs `osm_read.read(osm_path, geo.Frame(world["origin"]["lat"], world["origin"]["lon"]))` and `world_roads.build(data.ways, data.nodes, data.way_nodes, clip, trail_ids=anchors.trail_ids(spec))`. `clip` is `shapely.box` over the min and max of every road point in `world["roads"]`. It returns only the roads with `"trail": True`, plus all junctions.
- Produces: CLI `python world_trails.py --world ../data/world_hochrhein.json --osm koenigsweg_trail.osm --anchors anchors.json`. It writes with `json.dumps(world, ensure_ascii=False, separators=(",", ":"))`, like `road_profiles.py`, and prints `world_trails: +N roads, +M junctions`.

- [ ] **Step 1: Create `pipeline/koenigsweg_trail.osm` with exactly this content**

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!-- OSM ways w545663868 (Königsweg, south piece) and w56451841 (the track it continues into), fetched from
     api.openstreetmap.org on 2026-12-06. © OpenStreetMap contributors, ODbL 1.0. #388 -->
<osm version="0.6">
  <node id="707519091" lat="47.5002182" lon="8.0277764"/>
  <node id="707519101" lat="47.5001032" lon="8.0277812"/>
  <node id="707523189" lat="47.4999059" lon="8.0268167"/>
  <node id="707523191" lat="47.4997116" lon="8.0263348"/>
  <node id="707523193" lat="47.4992996" lon="8.0256796"/>
  <node id="1794866109" lat="47.4999762" lon="8.0272101"/>
  <node id="1794866110" lat="47.5000069" lon="8.0276075"/>
  <node id="6916874935" lat="47.5000749" lon="8.0277349"/>
  <node id="6916874936" lat="47.5000377" lon="8.0276786"/>
  <node id="6916874937" lat="47.4999988" lon="8.0275431"/>
  <node id="6916874938" lat="47.4999462" lon="8.0270134"/>
  <node id="6916874939" lat="47.4998330" lon="8.0266044"/>
  <node id="6916874940" lat="47.4997632" lon="8.0264394"/>
  <node id="6916874941" lat="47.4996282" lon="8.0261913"/>
  <way id="545663868"><nd ref="707519091"/><nd ref="707519101"/>
    <tag k="highway" v="residential"/>
    <tag k="lane_markings" v="no"/>
    <tag k="maxspeed" v="80"/>
    <tag k="name" v="Königsweg"/>
    <tag k="source" v="GPS"/>
    <tag k="source:maxspeed" v="CH:rural"/>
    <tag k="surface" v="asphalt"/>
  </way>
  <way id="56451841"><nd ref="707519101"/><nd ref="6916874935"/><nd ref="6916874936"/><nd ref="1794866110"/><nd ref="6916874937"/><nd ref="1794866109"/><nd ref="6916874938"/><nd ref="707523189"/><nd ref="6916874939"/><nd ref="6916874940"/><nd ref="707523191"/><nd ref="6916874941"/><nd ref="707523193"/>
    <tag k="highway" v="track"/>
    <tag k="maxspeed" v="80"/>
    <tag k="source:maxspeed" v="CH:rural"/>
    <tag k="surface" v="paved"/>
    <tag k="tracktype" v="grade1"/>
  </way>
</osm>
```

- [ ] **Step 2: Add `"trails": ["w56451841"]` to `pipeline/anchors.json`** (top-level key, next to the existing keys).

- [ ] **Step 3: Write the failing tests** in `pipeline/tests/test_world_trails.py`

```python
def _world():   # the real committed world, copied: origin + roads + junctions
    return json.loads((ROOT / "data" / "world_hochrhein.json").read_text(encoding="utf-8"))

def test_anchors_list_the_koenigsweg_track():
    assert 56451841 in anchors.trail_ids(anchors.load(PIPE / "anchors.json"))

def test_trail_roads_are_the_clipped_track():
    roads, junctions = world_trails.trail_roads(_world(), PIPE / "koenigsweg_trail.osm", {"trails": ["w56451841"]})
    assert {r["id"] for r in roads} == {56451841}
    r = roads[0]
    assert r["trail"] is True and r["w"] == 3.0 and r["cls"] == "track"
    assert math.dist(r["pts"][0], [4609.8, 5582.0]) < 1.0          # starts at the Königsweg's end node
    assert max(p[1] for p in r["pts"]) <= 5592.2 + 0.1              # clipped at the world's south edge
    assert any(math.dist(j[:2], [4609.8, 5582.0]) < 1.0 for j in junctions)

def test_merge_adds_only_the_trail():
    w = _world(); n0 = len(w["roads"])
    roads, junctions = world_trails.trail_roads(w, PIPE / "koenigsweg_trail.osm", {"trails": ["w56451841"]})
    added = world_trails.merge(w, roads, junctions)
    assert added[0] == len(roads) >= 1 and len(w["roads"]) == n0 + added[0]
    assert sum(1 for r in w["roads"] if r["id"] == 545663868) == sum(1 for r in _world()["roads"] if r["id"] == 545663868)

def test_merge_is_idempotent(tmp_path):
    p = tmp_path / "w.json"; p.write_text((ROOT / "data" / "world_hochrhein.json").read_text(encoding="utf-8"), encoding="utf-8")
    args = ["--world", str(p), "--osm", str(PIPE / "koenigsweg_trail.osm"), "--anchors", str(PIPE / "anchors.json")]
    world_trails.main(args); once = p.read_bytes(); world_trails.main(args)
    assert p.read_bytes() == once
```

If the committed world already contains the trail (after Step 7), `test_merge_adds_only_the_trail` must still hold. Have it start from a world with the `56451841` roads filtered out first.

- [ ] **Step 4: Run them and see them fail.** Run: `cd pipeline && python -m pytest tests/test_world_trails.py -v`. Expected: FAIL (`ModuleNotFoundError: world_trails`; the anchors test fails on the missing key if Step 2 was not done yet).

- [ ] **Step 5: Implement `pipeline/world_trails.py`** with the interfaces above. Give it a module docstring in the style of `road_profiles.py` (purpose, retrofit command, ODbL licence line).

- [ ] **Step 6: Run the tests and see them pass.** Run the same command. Expected: 4 passed. Then run the whole pipeline suite: `python -m pytest -q`. Expected: no new failures against main.

- [ ] **Step 7: Patch the world.** Run: `cd pipeline && python world_trails.py --world ../data/world_hochrhein.json --osm koenigsweg_trail.osm --anchors anchors.json`. Expected: `world_trails: +1 roads, +1 junctions`. It may be +2 roads if the clip splits the way. Run it again; expected: `+0 roads, +0 junctions`, and `git diff --stat data/` shows one changed file.

- [ ] **Step 8: Docs.** In `docs/11-pipeline-osm.md`, replace "Hochrhein has no `trails` key, so its world file is byte-for-byte unaffected." with the Hochrhein trail `w56451841` (#388) and the `world_trails.py` retrofit command. Add one line to `data/README.md` saying that trails added by `world_trails.py` come from `pipeline/koenigsweg_trail.osm` (© OpenStreetMap contributors, ODbL).

- [ ] **Step 9: Commit**

```bash
git add pipeline/koenigsweg_trail.osm pipeline/world_trails.py pipeline/tests/test_world_trails.py pipeline/anchors.json data/world_hochrhein.json docs/11-pipeline-osm.md data/README.md
git commit -m "feat(pipeline): keep the track the Königsweg runs into as a trail (#388)"
```

### Task 2: Game: a dead end on the world's edge is no dead end

**Files:**
- Modify: `world.js` (next to `capFloor`, ~line 305)
- Modify: `game.js:900-903` (`makeCut`'s network callback)
- Test: `tests/world.test.mjs`

**Interfaces:**
- Produces (world.js): `export function roadBounds(roads) -> [x0, z0, x1, z1]`, the min and max over every `pts` point of every road.
- Produces (world.js): `export function dropEdgeCaps(caps, bounds, tol = 1) -> caps[]`, a new array without the caps that have `kind === 'dead'` and lie within `tol` of any side of `bounds`.
- Consumes (game.js): `cutNetwork(...)` returns `{ arms, caps }`. The callback returns `{ ...net, caps: dropEdgeCaps(net.caps, ROAD_BOUNDS) }`, where `const ROAD_BOUNDS = L ? roadBounds(L.roads) : null` is computed once before the cut loop. With `ROAD_BOUNDS === null` the caps are unchanged.

- [ ] **Step 1: Write the failing tests** in `tests/world.test.mjs` (add both names to the `../world.js` import)

```js
test('roadBounds spans every road point', () => {
  assert.deepEqual(roadBounds([{ pts: [[0, 5], [10, -2]] }, { pts: [[-3, 1]] }]), [-3, -2, 10, 5]);
});
test('dropEdgeCaps drops dead caps on the world edge only', () => {
  const b = [-100, -100, 100, 100];
  const edge = { x: 40, z: 99.5, kind: 'dead' }, inner = { x: 40, z: 90, kind: 'dead' }, bridge = { x: 40, z: 100, kind: 'bridge' };
  assert.deepEqual(dropEdgeCaps([edge, inner, bridge], b), [inner, bridge]);
  assert.deepEqual(dropEdgeCaps([{ x: -100.8, z: 0, kind: 'dead' }], b), []);
  assert.deepEqual(dropEdgeCaps([{ x: -98.9, z: 0, kind: 'dead' }], b).length, 1);
});
```

- [ ] **Step 2: Run them and see them fail.** Run: `node --test tests/world.test.mjs`. Expected: FAIL (`roadBounds` is not exported).

- [ ] **Step 3: Implement both functions in `world.js`.** Add a `// #388:` comment explaining why: a piece clipped at the world's edge goes on outside it, so it is not a #120 dead end.

- [ ] **Step 4: Run the tests and see them pass.** Run: `node --test tests/*.test.mjs`. Expected: all pass, or no new failures against main.

- [ ] **Step 5: Wire it into `game.js` `makeCut`** as in Interfaces. Also update the comment at `game.js:870-873` ("dead ends" → "dead ends inside the world").

- [ ] **Step 6: Commit**

```bash
git add world.js game.js tests/world.test.mjs
git commit -m "fix(world): a road clipped at the world's edge does not cap an underpass cut (#388)"
```

### Task 3: Browser tests: the Königsweg follows TLM

**Files:**
- Modify: `tests/test_tlm_heights.py:18-20` (remove `KOENIGSWEG` and its comment), `:61-64` (remove the Königsweg skip), `:81-85` (`test_koenigsweg_and_ankengasse`)
- Modify: `CHANGELOG.md` (`[Unreleased]`)

- [ ] **Step 1: Record the baseline before changing tests.** On this branch with Tasks 1 and 2, and separately on `origin/main` (`git stash`/worktree), dump `window.__mm.crossings()` to `/tmp/xs-before.json` (main) and `/tmp/xs-after.json` (branch). Reuse the `load()` helper from `tests/test_tlm_heights.py` in a one-off script under `$TMPDIR`.

- [ ] **Step 2: Change the tests.** In `test_koenigsweg_and_ankengasse`, replace the `koenig` assertion with:

```python
    koenig = [c for c in world["rail"] if math.hypot(c["x"] - 4609, c["z"] - 5563) < 6]
    assert len(koenig) == 2 and all(c["capped"] is None for c in koenig), koenig   # #388: the track w56451841 goes on
```

Remove the `KOENIGSWEG` exemption so that `test_matched_crossings_follow_tlm` checks both Königsweg fixture crossings: deck and road within `TOL` 0.5 m of TLM, clearance ≥ 3.0.

- [ ] **Step 3: Commit and push** (before running the browser tests).

- [ ] **Step 4: Run them.** Foreground, generous timeout: `python -m pytest tests/test_tlm_heights.py::test_matched_crossings_follow_tlm tests/test_tlm_heights.py::test_koenigsweg_and_ankengasse tests/test_underpass.py::test_side_roads_descend_with_the_cut tests/test_underpass.py::test_walls_follow_skewed_decks_and_leave_side_roads_open -v`. Expected: 4 passed. If the Königsweg is still capped, print its `capped` and stop after 3 attempts; do not loosen the test.

- [ ] **Step 5: No other crossing changed.** Compare `/tmp/xs-before.json` and `/tmp/xs-after.json` by `(round(x), round(z))`. Expected: only the two Königsweg entries differ. `test_every_underpass_has_headroom` may still fail. Its Königsweg entries must now show `capped: None`, and no new road may appear in its failure list.

- [ ] **Step 6: CHANGELOG** under `[Unreleased]`, e.g. ``- `<timestamp>` The **Königsweg** dips under the railway at the southern edge of the map at last; it now runs on into the **farm track** beyond it.``

- [ ] **Step 7: Commit and push**

```bash
git add tests/test_tlm_heights.py CHANGELOG.md
git commit -m "test(world): the Königsweg underpass follows TLM, no exemption (#388)"
git push
```
