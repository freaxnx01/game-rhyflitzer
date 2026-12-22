# Zürich PoC: roof records from swissBUILDINGS3D — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A sidecar with one roof record per Zürich building (shape name, ridge rise, mansard break, eaves or gable per footprint edge) from the swissBUILDINGS3D 3.0 roof triangles over it.

**Architecture:** `pipeline/roof_shapes.py`: a line scan of the CityGML for the roof triangles, an overlap assignment to the building rings of the shipped tiles, pure classification, a `build` CLI. No tile is touched (part 3 of #1661 bakes them).

**Spec:** `docs/superpowers/specs/2026-12-22-zuerich-roof-shapes-design.md` (section 1)

## Global Constraints

- No XML tree (`iterparse` died at 2 GB): scan lines, one tag per line.
- Constants (verbatim): `FLAT_TILT = 10`, `FLAT_SHARE = 0.7`, `STEEP_TILT = 55`, `MANSARD_SHARE = 0.3`, `RISE = (1.0, 8.0)`, `MIN_OVERLAP = 0.3` m2, `MIN_COVER = 0.5`, `EAVES_CONE = 50` degrees, `INSET = 1.0` m, `SHORT_EDGE = 1.5` m, `MAX_RING = 40`.
- Weights are true (sloped) areas: plan overlap / `nz`. Percentiles are weighted.
- LV95 from game: `E = x + origin.E`, `N = origin.N - z`. Role `i` is the edge `ring[i] -> ring[i + 1]` of the tile's ring.
- Record: `["flat"]`, `[name, rr, roles]` or `[name, rr, roles, rb]`; `name`: `gable | hipped | gambrel | mansard`; `rr`, `rb`: m, 1 decimal; `roles`: `e` / `g` per edge.
- Tests: no network, no real tile. No new dependency. Budget: a swisstopo tile in 3 min and 1 GB; sidecar at most 1.5 MB.

## Review Focus

- A row house (slopes to street and yard only): party walls `g`, name `gable`; a dormer makes no `e` wall (Task 2). A triangle over two houses counts for both (Task 3).

---

### Task 1: Roof triangles from the CityGML stream

**Files:** `pipeline/roof_shapes.py`, `pipeline/tests/test_roof_shapes.py`

**Interfaces:**
- Produces: `read_roof_triangles(lines) -> Iterator[np.ndarray]` (each `(n, 3)` E N H, closing vertex dropped; only `posList` lines inside a `<bldg:RoofSurface`); `RoofFace = namedtuple("RoofFace", "poly nx ny nz zmin zmax")` (`poly`: shapely Polygon, LV95; unit normal, `nz > 0`); `face_of(vertices) -> RoofFace | None` (`None`: under 3 vertices, invalid polygon, plan area under 0.02 m2, `nz < 0.05`).

- [ ] **Step 1: Write the failing tests**

```python
GML = """<bldg:WallSurface gml:id="w">
<gml:posList>0 0 0 10 0 0 10 0 5 0 0 0</gml:posList>
</bldg:WallSurface>
<bldg:RoofSurface gml:id="r">
\t<gml:posList>0 0 5 10 0 5 10 5 8 0 0 5</gml:posList>
</bldg:RoofSurface>
<gml:posList>0 0 0 10 0 0 10 10 0 0 0 0</gml:posList>""".splitlines()

def test_ReadRoofTriangles_OnlyRoofSurfacePolygons():
    tris = list(RS.read_roof_triangles(GML))
    assert len(tris) == 1 and tris[0].shape == (3, 3) and tris[0][2].tolist() == [10.0, 5.0, 8.0]
def test_ReadRoofTriangles_UnclosedPosList_Raises():      # ["<bldg:RoofSurface>", "<gml:posList>0 0 5 10 0 5"] -> ValueError

def test_FaceOf_Sloped_NormalUpAndHeights_Wall_None():
    f = RS.face_of(np.array([[0, 0, 5], [10, 0, 5], [10, 5, 8.0]]))
    assert f.nz > 0 and f.ny < 0 and (f.zmin, f.zmax) == (5.0, 8.0) and f.poly.area == pytest.approx(25)
    # wall [[0,0,0],[10,0,0],[10,0,5]] -> None
```

- [ ] **Step 2: Run** `python -m pytest pipeline/tests/test_roof_shapes.py -q` — expected FAIL.
- [ ] **Step 3: Implement.** Strip each line; a flag for "inside a RoofSurface". Newell normal, flipped to `nz > 0` (`ny` is north). **Step 4: Run** — expected PASS. **Step 5: Commit** `feat(pipeline): stream swissBUILDINGS3D roof triangles (#1661)`

### Task 2: Profile and edge roles of one building

**Files:** `pipeline/roof_shapes.py`, `pipeline/tests/test_roof_shapes.py`

**Interfaces:**
- Produces: `profile(faces: list[tuple[RoofFace, float]]) -> dict` (`(face, plan overlap m2)` pairs → `{"kind": "flat"}` or `{"kind": "pitched" | "mansard", "rr", "rb"}`); `edge_roles(ring: Polygon, faces) -> str`; `roof_record(ring, faces) -> list | None`.

- [ ] **Step 1: Write the failing tests** (`slab(x0, y0, x1, y1, z_at)`: two triangles, as `(face, plan area)` pairs)

```python
BOX = shapely.Polygon([(0, 0), (8, 0), (8, 12), (0, 12)])     # edges: south, east, north, west
def gable_ns():
    return slab(0, 0, 8, 6, lambda x, y: 10 + y * 0.8) + slab(0, 6, 8, 12, lambda x, y: 10 + (12 - y) * 0.8)
def mansard_ns():                                               # 1 m steep bands, a shallow top
    return (slab(0, 0, 8, 1, lambda x, y: 10 + y * 3) + slab(0, 11, 8, 12, lambda x, y: 10 + (12 - y) * 3)
            + slab(0, 1, 8, 6, lambda x, y: 13 + (y - 1) * 0.3) + slab(0, 6, 8, 11, lambda x, y: 13 + (11 - y) * 0.3))

def test_Profile_Flat_Pitched_Clamped_Mansard():
    assert RS.profile(slab(0, 0, 8, 12, lambda x, y: 10.0)) == {"kind": "flat"}
    assert RS.profile(gable_ns()) == {"kind": "pitched", "rr": 4.8, "rb": None}
    # slopes 1.6 (58 degrees, nothing above): pitched, rr 8.0
    assert RS.profile(mansard_ns()) == {"kind": "mansard", "rr": 4.5, "rb": 3.0}

def test_EdgeRoles_RowHouse_PartyWallsAreGable_DormerIgnored():
    assert RS.edge_roles(BOX, gable_ns()) == "egeg"
    assert RS.edge_roles(BOX, gable_ns() + slab(6, 5, 8, 7, lambda x, y: 13 + (8 - x) * 0.5)) == "egeg"   # dormer

def test_RoofRecord_Names_Flat_Uncovered():
    assert RS.roof_record(BOX, gable_ns()) == ["gable", 4.8, "egeg"]
    assert RS.roof_record(BOX, mansard_ns()) == ["gambrel", 4.5, "egeg", 3.0]
    assert RS.roof_record(shapely.box(0, 0, 10, 10), pyramid()) == ["hipped", 4.0, "eeee"]   # apex 14, eaves 10
    assert RS.roof_record(BOX, slab(0, 0, 8, 12, lambda x, y: 10.0)) == ["flat"]
    assert RS.roof_record(BOX, slab(0, 0, 8, 5, lambda x, y: 10 + y)) is None               # 42 % covered
    assert RS.roof_record(BOX, slab(0, 0, 8, 12, lambda x, y: 10 + x * 0.5)) == ["gable", 4.0, "ggge"]
```

- [ ] **Step 2: Run** — expected FAIL. **Step 3: Implement.**
  - `profile`: tilt `acos(nz)`. Flat when the weight under `FLAT_TILT` is at least `FLAT_SHARE`. Pitched faces: the others. Eaves = 20th percentile of their `zmin`; `rr` = 95th percentile of all `zmax` minus eaves, clamped to `RISE`. Mansard when the steep faces (`STEEP_TILT` or more) weigh at least `MANSARD_SHARE` of the pitched weight **and** other faces exist whose mean mid-height lies above theirs; `rb` = median `zmax` of the steep faces minus eaves, clamped to `RISE[0]..rr`.
  - `edge_roles` (in the ring's own order; outward normal from its orientation): per edge, points at 25/50/75 % (50 % only under 2 m), `INSET` inward; the face under a point: the one containing it with the largest overlap. A hit votes `e` when it is pitched and its downslope (`(nx, ny)` normalised) is within `EAVES_CONE` of the outward normal. `e` when at least half of the hits vote so; no hit: `g`. Then an edge under `SHORT_EDGE` takes the role of its longer neighbour.
  - `roof_record`: `None` when the overlaps sum to under `MIN_COVER` of the ring area, the ring has over `MAX_RING` vertices, or no edge of a pitched roof is `e`. Names: `hipped` / `mansard` when all edges are `e`, else `gable` / `gambrel`.
- [ ] **Step 4: Run** — expected PASS. **Step 5: Commit** `feat(pipeline): roof profile and edge roles (#1661)`

### Task 3: Assignment and the sidecar

**Files:** `pipeline/roof_shapes.py`, `pipeline/tests/test_roof_shapes.py`

**Interfaces:**
- Produces: `tile_rings(tiles_dir, origin) -> dict[str, Polygon]` (every building of `*.json`, id as string, LV95); `assign(rings, triangles) -> dict[str, list[tuple[RoofFace, float]]]` (STRtree; overlaps of at least `MIN_OVERLAP`); `records(rings, assigned) -> dict[str, list]`; `sidecar(records, items, buildings) -> dict`: `source` (`collection`, `items`), `stats` (`buildings`, `listed`, a count per name), `roofs` (sorted keys).

- [ ] **Step 1: Write the failing tests:** `test_TileRings_GameToLv95_KeepsVertexOrder` (ring `[[0,0],[10,0],[10,-10],[0,-10]]`, origin E 1000 N 2000 → first coords `(1000, 2000), (1010, 2000), (1010, 2010)`), `test_Assign_TriangleOverTwoHouses_CountsForBothByOverlap_OutsideDropped`, `test_Sidecar_SortedKeysAndStats`.

- [ ] **Step 2: Run** — expected FAIL. **Step 3: Implement.** **Step 4: Run** — expected PASS. **Step 5: Commit** `feat(pipeline): assign roof triangles to buildings (#1661)`

### Task 4: STAC, `build` and docs

**Files:** `pipeline/roof_shapes.py`, `pipeline/tests/test_roof_shapes.py`, `poc/webgpu-zuerich/README.md`

**Interfaces:**
- Produces: `stac_items(lonlat_bbox) -> list[dict]` (the query of `.claude/skills/ch-landmarks/scripts/fetch_landmarks.py:101-127`: tiled `application/x.gml+zip` assets, newest year per sheet, `next` links; each `id`, `datetime`, `href`, `sha256` = `checksum:multihash` minus its `1220` prefix); CLI `python pipeline/roof_shapes.py build --tiles poc/webgpu-zuerich/data/tiles --meta poc/webgpu-zuerich/data/meta.json --cache DIR --out pipeline/roof_shapes_zuerich.json`.

- [ ] **Step 1: Write the failing tests** (`requests.get` monkeypatched)

`test_StacItems_NewestTiledGmlPerSheet_FollowsNext` (2019 and 2025 of 1091-41, a fullcoverage item, a second page) and `test_Build_WritesSidecarFromCachedZip` (the Task 1 GML zipped in the cache: no download).

- [ ] **Step 2: Run** — expected FAIL. **Step 3: Implement.** `build`: bbox from `meta.json` `bbox.lonlat`; download an item to the cache unless a file with its SHA-256 is there; the zip member as text (`io.TextIOWrapper`) into `read_roof_triangles`; assign tile by tile, keep only the assignments. Log before and after each tile, then the stats.
- [ ] **Step 4: Docs.** README, new section "Roof shapes (#1661)": the record format and the `build` command (on `agent-jobs`, under a 2 GB `systemd-run` cap).
- [ ] **Step 5: Run** `python -m pytest pipeline/tests -q` — expected PASS. **Step 6: Commit** `feat(pipeline): build the Zürich roof-record sidecar (#1661)`
