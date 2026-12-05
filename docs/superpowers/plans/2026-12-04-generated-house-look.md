# Generated house look (#1316) Implementation Plan

**Goal:** OSM `roof:shape`, `roof:height`/`roof:levels`, colour and material tags shape and colour generated houses;
a hipped roof is drawn; untagged houses keep today's seeded colours.

**Spec:** `docs/superpowers/specs/2026-12-04-generated-house-look-design.md`

**Global constraints:** no new packages. In `osmBuilding()` every `rr()`/`rnd()` call stays, same order (#45, #649).
No world file is rebuilt in this PR. Tests: `cd pipeline && python -m pytest tests/test_buildings.py
tests/test_building_heights.py -q`, `node --test tests/world.test.mjs`. No full Playwright suite.

---

### Task 1: tag readers in `pipeline/world_buildings.py`

**Files:** `pipeline/world_buildings.py`, `pipeline/tests/test_buildings.py`

- [ ] **Write the failing tests**

```python
@pytest.mark.parametrize("v,kind", [("gabled", "gable"), ("half-hipped", "gable"), ("hipped", "hipped"),
                                    ("pyramidal", "hipped"), ("flat", "flat"), ("skillion", "flat"), ("dome", None)])
def test_roof_tag(v, kind):
    assert B.roof_tag({"roof:shape": v}) == kind

def test_roof_rise_and_walls():
    assert B.roof_rise({"roof:height": "3.5"}) == 3.5
    assert B.roof_rise({"roof:levels": "1"}) == 3.0
    assert B.roof_rise({}) is None
    assert B.height({"height": "10", "roof:height": "4"}) == 6.0

def test_colours_colour_beats_material():
    assert B.colours({"building:material": "wood", "roof:material": "solar_panels"}) == {"fc": B.FACADE_MATERIAL["wood"], "rc": B.ROOF_MATERIAL["solar_panels"]}
    assert B.colours({"building:colour": "#ABC", "building:material": "wood"}) == {"fc": "#aabbcc"}
    assert B.colours({"roof:colour": "red"}) == {"rc": B.NAMED["red"]}
    assert B.colours({"building:material": "plaster", "roof:material": "roof_tiles", "roof:colour": "nope"}) == {}

def test_tagged_roof_in_build():
    hip = house(1, 0, 10, tags={"roof:shape": "hipped", "roof:height": "4", "building:material": "wood"})
    ell = Area(2, True, {"building": "house", "roof:shape": "hipped"},
               shapely.Polygon([(30, 5), (50, 5), (50, 25), (40, 25), (40, 15), (30, 15)]))
    out, _ = B.build([hip, ell], MAIN, CLIP)
    a, b = sorted(out, key=lambda r: r["id"])
    assert a["roof"] == "hipped" and a["rh"] == 4.0 and a["fc"] == B.FACADE_MATERIAL["wood"]
    assert b["roof"] == "flat" and "fc" not in b       # L-shape: the pitched tag is not honoured
```

- [ ] **Run:** fails (`roof_tag` missing).
- [ ] **Implement** (module level, after `ROOF_SHARE`):

```python
ROOF_KIND = {"gabled": "gable", "half-hipped": "gable", "gambrel": "gable", "saltbox": "gable",
             "hipped": "hipped", "pyramidal": "hipped", "mansard": "hipped", "flat": "flat", "skillion": "flat"}
NAMED = {"white": "#f2f0ea", "grey": "#9a9a96", "gray": "#9a9a96", "black": "#2e2e30", "red": "#9a3a2a",
         "brown": "#7a5a3e", "beige": "#e3d6b8", "yellow": "#e8d48a", "green": "#6f8a5a", "blue": "#5a7898", "orange": "#d08a4a"}
FACADE_MATERIAL = {"wood": "#a0703c", "brick": "#a5523a", "stone": "#bdb5a6", "concrete": "#c4c2bc",
                   "glass": "#9fb4c0", "metal": "#b8bec4"}
ROOF_MATERIAL = {"solar_panels": "#23303f", "metal": "#7d858c", "copper": "#5f9a86", "slate": "#4a4f55",
                 "concrete": "#9aa0a8", "gravel": "#9a958c", "grass": "#6f8a4a", "wood": "#6e5236", "eternit": "#6c6f72"}


def roof_tag(tags):
    return ROOF_KIND.get((tags.get("roof:shape") or "").strip().lower())


def roof_rise(tags):
    rh = _num(tags.get("roof:height"))
    if rh:
        return rh
    lv = _num(tags.get("roof:levels"))
    return lv * FLOOR_H if lv else None


def _hex(v):
    v = (v or "").strip().lower()
    if re.fullmatch(r"#[0-9a-f]{3}", v):
        return "#" + "".join(c * 2 for c in v[1:])
    return v if re.fullmatch(r"#[0-9a-f]{6}", v) else NAMED.get(v)


def colours(tags):
    out = {"fc": _hex(tags.get("building:colour")) or FACADE_MATERIAL.get(tags.get("building:material", "")),
           "rc": _hex(tags.get("roof:colour")) or ROOF_MATERIAL.get(tags.get("roof:material", ""))}
    return {k: v for k, v in out.items() if v}
```

In `height()`: `if h: rise = roof_rise(tags); return round(max(2.5, h - rise), 2) if rise else round(h * ROOF_SHARE, 2)`.

In `build()`, replace `kind, rect = roof(p)` and the `rec = {...}` line:

```python
        kind, rect = roof(p)
        tagged = roof_tag(t)
        if tagged == "flat" or (tagged and p.area / (rect[2] * rect[3]) > 0.85):
            kind = tagged
        ...
        rec = {"id": a.id, "h": height(t), "roof": kind, "palette": pal, "rect": rect, "ring": ring, **colours(t)}
        rise = roof_rise(t)
        if rise and kind != "flat":
            rec["rh"] = round(rise, 1)
```

- [ ] **Run** the test file: all pass. **Commit** `feat(region): read OSM roof shape, rise, colour and material (#1316)`.

### Task 2: DSM keeps a tagged hipped roof

**Files:** `pipeline/building_heights.py`, `pipeline/tests/test_building_heights.py`

- [ ] **Write the failing tests**

```python
def test_measured_pitched_roof_keeps_a_tagged_hipped(tiles):
    b = [bld(20, 40, 0, 10, 8, "hipped"), bld(21, -40, 0, 12, 10, "hipped")]
    BH.apply(b, FRAME, *tiles)
    assert b[0]["roof"] == "hipped" and b[0]["rh"] == pytest.approx(3.2, abs=0.9)
    assert b[0]["h"] == pytest.approx(6.0, abs=0.9)      # eaves slope correction as for a gable
    assert b[1]["roof"] == "flat"                          # measured flat wins

def test_cap_ridge_caps_a_hipped_canopy_ridge():
    b = {"hsrc": "dsm", "roof": "hipped", "rh": 18.0, "rect": [0, 0, 10, 6, 0]}
    assert BH.cap_ridge(b) and b["rh"] == 2.4
```

- [ ] **Run:** fails (hipped becomes gable; cap skipped).
- [ ] **Implement:** add `PITCHED = {"gable", "hipped"}`. In `cap_ridge`: `b["roof"] not in PITCHED`. In `apply`:

```python
            if shape == "gable" and b["roof"] == "hipped":
                shape = "hipped"                       # #1316: OSM says which pitched roof; the surface says pitched or flat
            if shape != b["roof"]: ...                 # unchanged
            if b["roof"] in PITCHED:
                lo = lo_pitched
```

- [ ] **Run** `tests/test_building_heights.py`: pass. **Commit** `feat(region): measured heights keep a tagged hipped roof (#1316)`.

### Task 3: `hipFaces` and `roofTop` in `world.js`

**Files:** `world.js`, `tests/world.test.mjs` (add `hipFaces, PITCHED` to its import)

- [ ] **Write the failing test**

```js
test('hipFaces: equal-pitch hipped roof, pyramid when square; roofTop treats hipped as pitched', () => {
  const f = hipFaces(12, 8, 3, 0);
  assert.equal(f.length, 6);                                   // 2 trapezoids as 2 tris each + 2 hip ends
  const tops = f.flat().filter(v => v[1] === 3).map(v => v[0]);
  assert.deepEqual([Math.min(...tops), Math.max(...tops)], [-2, 2]);   // ridge w - d long
  assert.ok(f.flat().every(v => v[1] === 0 || v[1] === 3));
  assert.ok(hipFaces(8, 8, 3, 0).flat().filter(v => v[1] === 3).every(v => v[0] === 0 && v[2] === 0));
  assert.ok(PITCHED.has('hipped') && PITCHED.has('gable') && !PITCHED.has('flat'));
  assert.equal(roofTop({ h: 6, roof: 'hipped', rect: [0, 0, 12, 8, 0] }), 6 + 0.4 * 8);
});
```

- [ ] **Run** `node --test tests/world.test.mjs`: fails.
- [ ] **Implement** next to `roofTop`:

```js
export const PITCHED = new Set(['gable', 'hipped']);
// #1316: hipped roof over w x d (w along x), eaves y 0, ridge rh, equal pitch; local tris, CCW from outside
export function hipFaces(w, d, rh, over = 0.45) {
  const hw = w / 2 + over, hd = d / 2 + over, r = Math.max(0, hw - hd);
  const A = [-hw, 0, hd], B = [hw, 0, hd], C = [hw, 0, -hd], D = [-hw, 0, -hd], P = [r, rh, 0], Q = [-r, rh, 0];
  return [[A, B, P], [A, P, Q], [C, D, Q], [C, Q, P], [B, C, P], [D, A, Q]];
}
```

and in `roofTop` replace `b.roof === 'gable'` with `PITCHED.has(b.roof)`.

- [ ] **Run:** pass. **Commit** `feat(world): hipped roof faces (#1316)`.

### Task 4: draw hipped roofs and tag colours in `index.html`

**Files:** `index.html`

- [ ] Add `hipFaces, PITCHED` to the `./world.js` import (line ~1099).
- [ ] After `gable()`, add:

```js
// #1316: a hipped roof from hipFaces (world.js): no gable ends, no attic window
function hipped(w, d, h0, rh, x, z, rot, roofC) {
  const pos = [], nrm = [], uv = [];
  for (const [a, b, c] of hipFaces(w, d, rh)) {
    const n = new THREE.Vector3(...b).sub(new THREE.Vector3(...a)).cross(new THREE.Vector3(...c).sub(new THREE.Vector3(...a))).normalize();
    for (const v of [a, b, c]) { pos.push(v[0], v[1] + h0 - 0.05, v[2]); nrm.push(n.x, n.y, n.z); uv.push(v[0], v[2]); }
  }
  rawGeo(pos, nrm, uv, rot, x, z, roofC, 'roof');
}
```

- [ ] In `osmBuilding()`:
  - pitched branch condition: `PITCHED.has(b.roof) && !(dsm && b.rh < 0.6)`;
  - after the `PLASTER`/`ROOFS` draws: `const wc = b.fc ? col(b.fc) : wc0, rc = b.rc ? col(b.rc) : rc0` (rename the drawn
    values `wc0`/`rc0`; the `rr()` calls stay);
  - rise: `const rise = typeof b.rh === 'number' ? b.rh : Math.min(w, d) * 0.4;`
  - roof call: `if (b.roof === 'hipped' && !row) hipped(w, d, base + h, rise, cx, cz, rot, rc); else gable(w, d, base + h, rise, ...)` (rest of the gable call unchanged);
  - flat branch: wall colour `b.fc ? col(b.fc) : <the drawn colour>`, roof colour `b.rc ? col(b.rc) : <today's>`; the `rr()` stays.
- [ ] **Verify** in a browser (foreground, one Playwright check): load Hochrhein; `window.__mm.counts.houseDoors` and the
  console are as on `main`; a world whose buildings carry `roof: "hipped"` renders without errors. **Commit**
  `feat(world): draw hipped roofs and OSM colours (#1316)`.

### Task 5: changelog

- [ ] Under `[Unreleased]` in `CHANGELOG.md`, newest first (`TZ=Europe/Zurich date '+%F %H:%M'`):
  `` - `<ts>` Generated worlds: houses with an OSM **roof shape**, **colour** or **material** now look like it, **hipped roofs** included. ``
- [ ] **Commit** `docs(changelog): generated house look (#1316)`.
