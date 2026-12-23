# Classic Paint Choice Implementation Plan (#2248)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The thirteen vehicles with a fixed look can take all fifteen paints, with the classic look as the first choice.

**Architecture:** A pure module `classicpaint.js` holds a rules table (which materials are body colour, how to find that colour in a texture), the per-car stored pick and the texel recolouring. `game.js` gives the player's car its own copies of those materials and repaints only the copies, so the shared GLB scene keeps the classic look.

**Tech Stack:** Vanilla ES modules, three.js 0.187 (CDN), node --test, pytest + Playwright on the GPU runners.

**Spec:** `docs/superpowers/specs/2026-12-23-classic-paint-choice-design.md`

## Global Constraints

- `PAINTS` stays at fifteen entries; `classic` is a paint id beside it, never in it.
- Vehicle entries keep `paint: false`, and `paintable(def)` keeps its meaning. The per-vehicle `paintable(...) === false` tests stay green unchanged.
- No GLB file changes. No new dependency.
- Only the player's own material copies are repainted, never a material in `GLTF_CARS[id].scene` (one exception: the Mini's two lamp maps) and never `carMats.steel`.
- Never put a texture or a `Color` into `material.userData`: `Material.clone()` copies `userData` through JSON.
- Strings: en `Classic`, de `Klassisch`.
- Pipeline agents do not run Playwright (AGENT-NOTES.md, "No SwiftShader"). The PR's `Tests` run is the evidence for browser tests; say so in the PR body.

## Review Focus

- A player picks red on the bus: the Postauto service buses and the Intro's bus must stay yellow. Pinned in Task 3.
- A returning player with a chosen paint and a stored classic car, for example `{"id":"mini","paint":"sunflower","paintChosen":true}`: the Mini stays classic and the hatchback stays sunflower. Pinned in Tasks 1 and 4.
- Paint and then Classic again: colour, map and finish must be exactly the original ones. Pinned in Task 3.
- Change vehicle in the pause menu, repaint the classic car, then Back: the old pick returns and is stored. Pinned in Task 4.
- A paint picked while the classic car's file is still loading: it must be on the car when the model arrives, and the stand-in must not change the shared paint. Pinned in Task 4.

---

### Task 1: The rules, the stored pick and the texel recolouring

**Files:** `classicpaint.js`, `carselect.js`, `tests/classicpaint.test.mjs`, `tests/carselect.test.mjs`

**Interfaces:**
- Produces, from `classicpaint.js` (it imports nothing):
  - `CLASSIC: 'classic'`, `CLASSIC_LOOKS: { [vehicleId]: { swatch, materials: { [materialName]: rule } } }`
  - `hasClassic(id): boolean` (own properties only)
  - `wornPaint(choice, id): string`: for a classic car `choice.classicPaints?.[id] ?? CLASSIC`, else `choice.paint`
  - `withClassicPaint(choice, id, paint): choice`: a copy; `CLASSIC` removes the entry, and an empty map removes the field
  - `withClassicPaints(choice, map | undefined): choice`: a copy with the whole map put back, or without the field
  - `parseClassicPaints(raw, validIds, validPaintIds): map | null`
  - `classicSwatches(id, paints)`: for a classic car `[{ id: CLASSIC, hex: swatch, nameKey: 'paintClassic' }, ...paints]`, else `paints`
  - `repaintTexels(data, rule, hex): void`: changes RGBA bytes in place, never alpha
- `carselect.js`: `parseChoice` keeps a valid `classicPaints`.

- [ ] **Step 1: Write the failing tests** in `tests/classicpaint.test.mjs`

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CLASSIC, CLASSIC_LOOKS, hasClassic, wornPaint, withClassicPaint, withClassicPaints, parseClassicPaints, classicSwatches, repaintTexels } from '../classicpaint.js';
import { PAINTS } from '../carselect.js';

const IDS = ['blaze', 'boxer', 'bulldog', 'bus', 'delorean', 'fizz', 'knight', 'mini', 'mixer', 'modelt', 'rally', 'tanker', 'tumbler'];
const RED = '#e0322d', RED_RGB = [224, 50, 45];
const texel = (rgb, rule, hex = RED) => { const d = new Uint8ClampedArray([...rgb, 200]); repaintTexels(d, rule, hex); return [...d]; };

test('CLASSIC_LOOKS_everyFixedCar_namesMaterialsItsGlbHas', () => {
  assert.deepEqual(Object.keys(CLASSIC_LOOKS).sort(), IDS);
  for (const id of IDS) {
    const b = readFileSync(new URL(`../assets/${id}.glb`, import.meta.url));
    const names = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12))).materials.map((m) => m.name);
    assert.match(CLASSIC_LOOKS[id].swatch, /^#[0-9a-f]{6}$/, id);
    for (const name of Object.keys(CLASSIC_LOOKS[id].materials)) assert.ok(names.includes(name), `${id}: ${name}`);
  }
});

test('hasClassic_onlyFixedCars', () => {
  assert.equal(hasClassic('mini'), true);
  for (const id of ['hatchback', 'constructor', undefined]) assert.equal(hasClassic(id), false, String(id));
});

test('wornPaint_classicCarIgnoresTheSharedPaint', () => {
  const c = { id: 'mini', paint: 'sunflower', paintChosen: true };
  assert.equal(wornPaint(c, 'mini'), CLASSIC);
  assert.equal(wornPaint(c, 'hatchback'), 'sunflower');
  assert.equal(wornPaint({ ...c, classicPaints: { mini: 'ice' } }, 'mini'), 'ice');
});

test('withClassicPaint_setsPerCarAndClassicRemoves', () => {
  const c = { id: 'mini', paint: 'navy' }, ice = withClassicPaint(c, 'mini', 'ice');
  assert.deepEqual(ice, { id: 'mini', paint: 'navy', classicPaints: { mini: 'ice' } });
  assert.deepEqual(c, { id: 'mini', paint: 'navy' });
  assert.deepEqual(withClassicPaint(ice, 'bus', 'plum').classicPaints, { mini: 'ice', bus: 'plum' });
  assert.deepEqual(withClassicPaint(ice, 'mini', CLASSIC), c);
  assert.deepEqual(withClassicPaints(ice, undefined), c);
  assert.deepEqual(withClassicPaints(c, { bus: 'plum' }).classicPaints, { bus: 'plum' });
});

test('parseClassicPaints_dropsWhatIsNotAClassicCarOrAPaint', () => {
  const parse = (raw) => parseClassicPaints(raw, ['mini', 'bus', 'hatchback'], ['navy', 'ice']);
  assert.deepEqual(parse({ mini: 'ice', bus: 'zebra', hatchback: 'ice', knight: 'ice' }), { mini: 'ice' });
  for (const raw of [undefined, null, 'x', 7, [], {}, { mini: 'classic' }]) assert.equal(parse(raw), null, JSON.stringify(raw));
});

test('classicSwatches_classicFirstOnClassicCarsOnly', () => {
  const s = classicSwatches('mini', PAINTS);
  assert.equal(s.length, 16);
  assert.deepEqual(s[0], { id: CLASSIC, hex: CLASSIC_LOOKS.mini.swatch, nameKey: 'paintClassic' });
  assert.equal(classicSwatches('hatchback', PAINTS), PAINTS);
});

test('repaintTexels_flat_bodyTurnsDecorStays', () => {
  const m = (id, name) => CLASSIC_LOOKS[id].materials[name];
  const cases = [
    [m('knight', 'Body'), [15, 15, 15], [[133, 0, 0], [29, 0, 0], [245, 253, 255]]],
    [m('bulldog', 'Livery'), [18, 18, 20], [[255, 198, 26], [176, 26, 10], [10, 10, 10]]],
    [m('rally', 'Livery'), [169, 200, 230], [[11, 42, 92], [214, 32, 42], [244, 246, 248]]],
    [m('mixer', 'Cab'), [205, 120, 25], [[207, 203, 192], [255, 255, 255], [0, 0, 0]]],
    [m('mixer', 'Drum'), [205, 120, 25], [[207, 203, 192]]],
  ];
  for (const [rule, body, decor] of cases) {
    assert.deepEqual(texel(body, rule), [...RED_RGB, 200], String(body));
    for (const c of decor) assert.deepEqual(texel(c, rule), [...c, 200], String(c));
  }
});

test('repaintTexels_hue_miniKeepsShadeAndChrome', () => {
  const rule = CLASSIC_LOOKS.mini.materials.Body;
  const lit = texel([163, 173, 18], rule), shaded = texel([82, 87, 9], rule);
  assert.ok(lit[0] > 200 && lit[1] < 70, String(lit));
  assert.ok(shaded[0] < lit[0] * 0.6 && shaded[0] > shaded[1] * 3, String(shaded));
  for (const c of [[180, 184, 190], [0, 0, 0], [230, 85, 45], [170, 130, 90]]) assert.deepEqual(texel(c, rule), [...c, 200], String(c));
});

test('repaintTexels_dark_tumblerPanelsTurnCopperAndMetalStays', () => {
  const rule = CLASSIC_LOOKS.tumbler.materials.Body;
  const panel = texel([40, 40, 38], rule), deep = texel([0, 0, 0], rule);
  assert.ok(panel[0] > 200 && panel[1] < 70, String(panel));
  assert.ok(deep[0] > 80 && deep[0] < 120, String(deep));
  for (const c of [[150, 90, 70], [200, 215, 220], [255, 0, 0]]) assert.deepEqual(texel(c, rule), [...c, 200], String(c));
});
```

Append to `tests/carselect.test.mjs`:

```js
test('parseChoice: keeps valid classic paints, drops the rest; an old stored choice has none', () => {
  const ids = ['hatchback', 'mini', 'bus'];
  assert.deepEqual(parseChoice('{"id":"mini","paint":"navy","classicPaints":{"mini":"ice","bus":"zebra"}}', ids, PAINT_IDS), { id: 'mini', paint: 'navy', classicPaints: { mini: 'ice' } });
  assert.deepEqual(parseChoice('{"id":"mini","paint":"sunflower","paintChosen":true}', ids, PAINT_IDS), { id: 'mini', paint: 'sunflower', paintChosen: true });
  assert.ok(!('classicPaints' in parseChoice('{"id":"mini","paint":"navy","classicPaints":[1]}', ids, PAINT_IDS)));
});
```

- [ ] **Step 2: Run them**

Run: `node --test tests/classicpaint.test.mjs tests/carselect.test.mjs`
Expected: FAIL, `classicpaint.js` not found.

- [ ] **Step 3: Write `classicpaint.js`** with the interface above and exactly this table

```js
const PLAIN = { kind: 'plain', shade: 1 };
const flat = (from, tol, soft) => ({ kind: 'flat', from, tol, soft });
const MINI = { kind: 'hue', from: 50, to: 82, ref: 0.68 };
const MIXER = flat([205, 120, 25], 30, 40);

export const CLASSIC_LOOKS = {
  delorean: { swatch: '#b4b9be', materials: { Steel: { ...PLAIN, source: 'steel', finish: { metalness: 0.25, roughness: 0.35 } } } },
  mini: { swatch: '#a8b31c', materials: { Body: MINI, LampHead: { ...MINI, inPlace: true }, LampTail: { ...MINI, inPlace: true } } },
  bus: { swatch: '#ffcb00', materials: { Body: PLAIN } },
  modelt: { swatch: '#191919', materials: { Body: PLAIN } },
  rally: { swatch: '#a9c8e6', materials: { Livery: flat([169, 200, 230], 30, 40) } },
  tumbler: { swatch: '#232321', materials: { Body: { kind: 'dark', ref: 0.16 } } },
  bulldog: { swatch: '#121214', materials: { Livery: flat([18, 18, 20], 4, 6) } },
  mixer: { swatch: '#cd7819', materials: { Cab: MIXER, Drum: MIXER, Orange: PLAIN } },
  fizz: { swatch: '#de553f', materials: { Red: PLAIN, RedShade: { ...PLAIN, shade: 0.63 }, RedDark: { ...PLAIN, shade: 0.47 }, RedDeep: { ...PLAIN, shade: 0.22 } } },
  knight: { swatch: '#0f0f0f', materials: { Body: flat([15, 15, 15], 6, 6) } },
  blaze: { swatch: '#cb1919', materials: { Red: PLAIN } },
  tanker: { swatch: '#196c38', materials: { Cab: PLAIN } },
  boxer: { swatch: '#3055b3', materials: { Body: PLAIN } },
};
```

Comment the module: `paint: false` in the vehicle table still means "does not take the shared paint"; `source` names a `carMats` entry to copy instead of the GLB's material; `inPlace` recolours the map of the GLB's own material because `applyLamps` writes to it.

The texel rule. Channels are sRGB bytes. `V` is max/255, chroma is (max − min)/255, saturation is (max − min)/max, hue is in degrees, and `fall(x, a, b)` is 1 up to `a`, 0 from `b`, linear between. The result is `round(old + (min(255, paint * shade) - old) * w)` per channel.

| kind | weight `w` | `shade` |
|---|---|---|
| `flat` | `fall(distance to from, tol, tol + soft)`, Euclidean over RGB | 1 |
| `hue` | hue within `from`..`to` ? `1 - fall(saturation, 0.25, 0.45)` : 0 | `V / ref`, clamped to 0..1.2 |
| `dark` | `fall(V, 0.38, 0.5) * fall(chroma, 0.06, 0.1)` | `V / ref`, clamped to 0.45..1.6 |

Skip a texel with `w === 0`. `plain` rules never reach `repaintTexels`: throw for an unknown kind.

- [ ] **Step 4: Extend `parseChoice`** in `carselect.js`: import `parseClassicPaints` and set `out.classicPaints` only when it returns a map.

- [ ] **Step 5: Run** `node --test tests/classicpaint.test.mjs tests/carselect.test.mjs`. Expected: PASS.

- [ ] **Step 6: Commit** `feat(carselect): rules for repainting the classic cars`

### Task 2: `classic` on the wire

**Files:** `netcodec.js`, `game.js`, `tests/netcodec.test.mjs`, `tests/test_multiplayer_lobby.py`, `tests/test_join_handoff.py`

**Interfaces:**
- Consumes: `CLASSIC`, `CLASSIC_LOOKS`, `hasClassic`, `wornPaint` from Task 1.
- Produces, in `game.js`: `const ownPaint = (id = CHOICE.id) => wornPaint(CHOICE, id)` (placed below `CHOICE`), and `netPaintHex(paint, car)`.

- [ ] **Step 1: Change the version tests.** In `tests/netcodec.test.mjs` every `R11` becomes `R12`, the wrong-version case `replace(/^R11/, 'R12')` becomes `replace(/^R12/, 'R13')`, `codeVersion_is11` becomes `codeVersion_is12` with 12, and `CODE_VERSION_bumped` expects `11 + 1`. In the two Python files `R11H.` and `R11G.` become `R12H.` and `R12G.`.

- [ ] **Step 2: Run** `node --test tests/netcodec.test.mjs`. Expected: FAIL on the version.

- [ ] **Step 3: Set `CODE_VERSION = 12`** in `netcodec.js` and add `#2248: a pick may carry the paint 'classic'` to its comment.

- [ ] **Step 4: Edit `game.js`:**
  - `netCtx().paintIds` also contains `CLASSIC`.
  - `netTakeCar` and `netSessionPick` send `ownPaint()` instead of `CHOICE.paint` (four places).
  - `netPaintHex(paint, car)`: for `CLASSIC` it returns `CLASSIC_LOOKS[car].swatch` when `hasClassic(car)`, else today's lookup.
  - Callers: `pressFlare` passes `ownPaint(), CHOICE.id`; `netFlare` passes `player?.paint, player?.car`.
  - `netmarks.js` calls `colorOf(entry.paint)` only. Leave that module alone and pass `netMapMarks` a map whose entries carry the hex, or wrap the marks afterwards with `NETCARS.get(mark.id)`. Pick the wrap: `.map((m) => ({ ...m, color: netPaintHex(NETCARS.get(m.id).paint, NETCARS.get(m.id).car) }))`.

- [ ] **Step 5: Run** `node --test tests/*.test.mjs`. Expected: PASS.

- [ ] **Step 6: Commit** `feat(multiplayer): a pick can carry the classic paint`

### Task 3: The player's car wears its own copies

**Files:** `game.js`, `tests/test_classic_paint.py`

**Interfaces:**
- Consumes: Task 1's exports, `ownPaint` from Task 2, `paintFinish` and `PAINTS` from `carselect.js`.
- Produces, in `game.js`:
  - `GLTF_CARS[id].classic`: `{ worn: string, maps: Texture[], looks: Map<Material, { mat, rule, own: { map, color, metalness, roughness } }> }`, or `null` for other cars
  - `classicCopies(id, mats): classic | null`
  - `wearClassic(id, paintId): void`, a no-op while the model is not loaded
  - `dressStage(id, paint): void`: `wearClassic` for a classic car, else `applyPaint`
  - `window.__mm.classicPaint(id)`: `{ worn, looks: [{ name, color, map: 'own' | 'painted' | null, metalness, roughness, shared }], onBody, onWheels }`. `color` and `shared` are hex strings of the copy and of the GLB's own material. `onBody` and `onWheels` count the stage car's meshes that wear a copy, outside and under a `wheel_*` node.

- [ ] **Step 1: Write the failing browser tests** in `tests/test_classic_paint.py`. Import `open_page`, `open_carsel`, `pick_vehicle`, `wait_frames`, `T` from `test_carselect`.

```python
def drive_classic(page, vid):
    """Pick the classic car and wait until its own model stands on the stage."""
    open_carsel(page)
    pick_vehicle(page, vid)
    page.wait_for_function(f"() => window.__mm.gltfVehicle('{vid}').state === 'ready' && window.__mm.carsel().id === '{vid}' && window.__mm.classicPaint('{vid}').onBody > 0", timeout=180000)


def look(page, vid):
    return page.evaluate(f"() => window.__mm.classicPaint('{vid}')")


def wear(page, vid, paint):
    page.evaluate("([id, paint]) => window.__mm.wearClassic(id, paint)", [vid, paint])
    wait_frames(page)
    return look(page, vid)


@pytest.mark.parametrize("vid,name", [("bus", "Body"), ("delorean", "Steel"), ("boxer", "Body")])
def test_plain_body_takes_the_paint_and_gives_the_classic_look_back(server, vid, name):
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        drive_classic(page, vid)
        before = look(page, vid)
        red = wear(page, vid, "swiss")
        after = wear(page, vid, "classic")
        b.close()
    part = next(m for m in red["looks"] if m["name"] == name)
    assert before["worn"] == "classic" and red["worn"] == "swiss"
    assert part["color"] == "e0322d" and part["map"] is None, part
    assert [m["shared"] for m in red["looks"]] == [m["shared"] for m in before["looks"]]   # the Postauto and the Intro keep theirs
    assert after == before
    assert errors == []


@pytest.mark.parametrize("vid,name", [("mini", "Body"), ("knight", "Body"), ("tumbler", "Body"), ("rally", "Livery")])
def test_textured_body_gets_a_repainted_map_and_the_original_back(server, vid, name):
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        drive_classic(page, vid)
        before = look(page, vid)
        red = wear(page, vid, "swiss")
        after = wear(page, vid, "classic")
        b.close()
    part = next(m for m in red["looks"] if m["name"] == name)
    assert part["map"] == "painted" and part["color"] == "ffffff", part
    assert red["onWheels"] == 0, red          # tyres and rims keep the atlas as it is
    assert after == before
    assert errors == []
```

Add the `pytest` and `sync_playwright` imports and a module docstring in the style of the other test files.

- [ ] **Step 2: Build the copies.** `prepareGltfScene(e, root, def)` sets `e.classic = classicCopies(def.gltf.id, [...mats])` before its `CAR_ENV_MATS` loop. For each rule, find the material by name and throw `classic paint: <id> has no material <name>` when it is missing. The copy is:
  - `inPlace`: the material itself
  - `source`: `carMats[source].clone()`, given the GLB material's name
  - otherwise `material.clone()`

  Push every real copy that is a standard material into `CAR_ENV_MATS` and `SHARED_CAR_MATS`, as the loop does for the originals. `own` holds the copy's starting map, `color.clone()`, metalness and roughness. Add `classic: null` to `gltfEntry`.

- [ ] **Step 3: Write `wearClassic(id, paintId)`.** Return when there is no `classic` or `worn === paintId`. An id not in `PAINTS` means `CLASSIC`. Dispose the textures in `maps` and empty the list. Then, per look:
  - Classic: put back `own` map, colour, metalness and roughness.
  - `plain`: `map = null`, `color.set(hex).multiplyScalar(rule.shade)`, finish from `paintFinish(paint, rule.finish ?? own)`.
  - Texture kinds: `map` is the recoloured copy of `own.map`, made once per source texture and call, so the Mini's three materials share one. The colour stays. The finish is `paintFinish(paint, own)`, except for `inPlace` materials, which keep theirs.
  - Set `needsUpdate = true` (the DeLorean loses and regains a map).

  Recolour: draw `own.map.image` on a canvas of its size, run `repaintTexels` on the `ImageData`, and wrap it in a `THREE.CanvasTexture`. Copy `flipY`, `colorSpace`, `wrapS`, `wrapT`, `minFilter`, `magFilter`, `anisotropy` and `channel` from the source, and remember it in `maps`. Do not use `Texture.clone()`: it shares the image source. A clone that still shows a disposed map (a remote car) is safe, because three.js uploads the canvas again on the next draw. Say so in a comment.

- [ ] **Step 4: Dress the stage car.** In `buildGltfVehicle`, right after `e.scene.clone(true)` and before `wireWheels`: call `wearClassic(id, ownPaint(id))`, then give each mesh whose material is a key in `looks` the copy, except below a node whose name starts with `wheel_`. Delete the `Steel` line in `dressGullwing`; the copy from `carMats.steel` replaces it.

- [ ] **Step 5: Free the copies.** `evictVehicleModel` disposes `maps` and every real copy, takes the copies out of `CAR_ENV_MATS` and `SHARED_CAR_MATS`, and sets `e.classic = null`. For `inPlace` materials call `wearClassic(id, CLASSIC)` first, so the original map is the one the existing loop disposes. Never dispose `STEEL_GRAIN`.

- [ ] **Step 6: Keep other people's cars right.**
  - `withStageVehicle`: `dressStage(id, paint)` replaces `applyPaint(paint)` after the first `setVehicle`. The restore path stays; the rebuild puts the player's own pick back.
  - `buildDepotSlot` and `stepRallyhall`: pass `CLASSIC` when `hasClassic(id)`, else today's `paintOnSelect(...)`.
  - `buildNetCar`: pass `entry.paint` when `hasClassic(entry.car)`, else today's `paintOnSelect(...)`.

- [ ] **Step 7: Add the hooks** `window.__mm.classicPaint` (read-only) and `window.__mm.wearClassic = wearClassic` beside `window.__mm.gltfVehicle`.

- [ ] **Step 8: Run** `node --test tests/*.test.mjs`. Expected: PASS. The browser tests run in the PR.

- [ ] **Step 9: Commit** `feat(vehicles): the classic cars wear their own repaintable materials`

### Task 4: The swatches in car select

**Files:** `game.js`, `strings.js`, `tests/test_classic_paint.py`, `tests/test_carselect.py`, `tests/test_bulldog_model.py`, `tests/test_fizz_model.py`, `tests/test_mixer_model.py`

**Interfaces:**
- Consumes: `classicSwatches`, `withClassicPaint`, `withClassicPaints`, `hasClassic` (Task 1), `ownPaint` (Task 2), `wearClassic` (Task 3).
- Produces: `takesPaint(id)` in `game.js`: `hasClassic(id) || paintable(VEHICLES[id] ?? VEH)`.

- [ ] **Step 1: Write the failing browser tests** in `tests/test_classic_paint.py`

```python
SWATCHES = """() => ({ ids: [...document.querySelectorAll('#cspaints button')].map(b => b.dataset.paint),
    off: [...document.querySelectorAll('#cspaints button')].filter(b => b.disabled).length,
    pressed: [...document.querySelectorAll('#cspaints button[aria-pressed=true]')].map(b => b.dataset.paint),
    name: document.querySelector('#cspaintname').textContent, stored: JSON.parse(localStorage.getItem('mm.car') || 'null') })"""


def test_classic_car_offers_classic_and_every_paint_and_remembers_the_pick(server):
    """Classic comes first and is on; a pick is stored for this car only and survives a reload; the hatchback keeps its own paint."""
    with sync_playwright() as p:
        b, page, errors = open_page(p, server, stored=None)
        drive_classic(page, "bus")
        first = page.evaluate(SWATCHES)
        page.click("#cspaints button[data-paint=plum]")
        wait_frames(page)
        plum, worn = page.evaluate(SWATCHES), look(page, "bus")
        page.reload()
        page.wait_for_function("() => window.__mm && window.__mm.classicPaint && window.__mm.gltfVehicle('bus').state === 'ready' && window.__mm.classicPaint('bus').onBody > 0", timeout=240000)
        again = look(page, "bus")
        open_carsel(page)
        pick_vehicle(page, "hatchback")
        hatch = page.evaluate(SWATCHES)
        pick_vehicle(page, "bus")
        page.click("#cspaints button[data-paint=classic]")
        wait_frames(page)
        back, classic = page.evaluate(SWATCHES), look(page, "bus")
        b.close()
    assert len(first["ids"]) == 16 and first["ids"][0] == "classic" and first["off"] == 0, first
    assert first["pressed"] == ["classic"] and first["name"] == "Classic", first
    assert plum["pressed"] == ["plum"] and plum["name"] == "Plum" and plum["stored"]["classicPaints"] == {"bus": "plum"}, plum
    assert worn["worn"] == "plum" and again["worn"] == "plum"
    assert len(hatch["ids"]) == 15 and "classic" not in hatch["ids"] and hatch["pressed"] == ["swiss"], hatch
    assert back["pressed"] == ["classic"] and "classicPaints" not in back["stored"] and classic["worn"] == "classic", back
    assert errors == []


def test_a_chosen_paint_does_not_repaint_a_classic_car(server):
    with sync_playwright() as p:
        b, page, errors = open_page(p, server, stored='{"id":"mini","paint":"sunflower","paintChosen":true}')
        drive_classic(page, "mini")
        mini = look(page, "mini")
        pick_vehicle(page, "hatchback")
        hatch = page.evaluate(SWATCHES)
        b.close()
    assert mini["worn"] == "classic" and hatch["pressed"] == ["sunflower"]
    assert errors == []


def test_a_paint_picked_while_the_model_loads_is_on_the_car_when_it_arrives(server):
    """The file is held back: the stand-in keeps the shared paint, the classic car arrives in the picked one."""
    held = []
    with sync_playwright() as p:
        b, page, errors = open_page(p, server, before=lambda pg: pg.route("**/assets/boxer.glb", lambda r: held.append(r)))
        open_carsel(page)
        pick_vehicle(page, "boxer")
        shared = page.evaluate("() => window.__mm.carsel().bodyColor")
        page.click("#cspaints button[data-paint=ice]")
        waiting = page.evaluate("() => window.__mm.carsel().bodyColor")
        page.wait_for_function("() => window.__mm.gltfVehicle('boxer').state === 'loading'", timeout=T)
        while not held:                       # the route handler runs while Playwright waits
            page.wait_for_timeout(50)
        held[0].continue_()
        page.wait_for_function("() => window.__mm.gltfVehicle('boxer').state === 'ready' && window.__mm.classicPaint('boxer').onBody > 0", timeout=180000)
        got = look(page, "boxer")
        b.close()
    assert waiting == shared and got["worn"] == "ice"
    assert errors == []
```

Add `test_back_from_change_vehicle_restores_the_classic_pick`: start with `stored='{"id":"bus","paint":"navy","classicPaints":{"bus":"plum"}}'` and open Change vehicle from the pause menu the way the swap tests in `tests/test_carselect.py` (around line 355) do. Click `ice`, press `#csback`, then assert `worn == "plum"` and stored `classicPaints == {"bus": "plum"}`.

- [ ] **Step 2: Change the assertions this feature makes wrong.** These are requirement changes; list them in the PR body:
  - `tests/test_carselect.py`: `test_delorean_has_fixed_paint_and_its_own_texts_and_bars` becomes `test_delorean_offers_classic_and_its_own_texts_and_bars`, with `fixed == {"disabled": False, "name": "Classic", "paintable": True}`. In the docstrings "paint fixed", "fixed paint" and "no paint choice" become "classic paint first".
  - `tests/test_bulldog_model.py`, `tests/test_fizz_model.py`, `tests/test_mixer_model.py`: the garage test reads `() => [...document.querySelectorAll('#cspaints button')].every(b => !b.disabled)` and still asserts `swatches is True`. The name ends in `swaps_in_with_the_classic_paint`, and the docstring says so. `paintColor is None` stays.

- [ ] **Step 3: Add the strings** next to `paintFixed` in `strings.js`: `paintClassic: 'Classic'` (en) and `paintClassic: 'Klassisch'` (de). `paintFixed` stays: a registered vehicle without paint still uses it.

- [ ] **Step 4: Edit car select in `game.js`:**
  - `renderCarSel`: the swatches come from `classicSwatches(CHOICE.id, PAINTS)`, `can` is `takesPaint(CHOICE.id)`, and the pressed swatch and its name follow `ownPaint()` with today's `PAINTS[0]` fallback.
  - The `#cspaints` click calls a new `pickPaint(paint)`. For a classic car: `CHOICE = withClassicPaint(CHOICE, CHOICE.id, paint)` and `wearClassic(CHOICE.id, paint)`; otherwise today's two calls. Both end with `saveChoice()` and `renderCarSelKeepFocus()`.
  - `galleryPaint(id)` returns `ownPaint(id)` for a classic car, and `photoKey` uses `takesPaint(id)`.
  - `openVehicleSwap` keeps `classicPaints: CHOICE.classicPaints`. `restoreVehicleSwap` compares by identity; when it differs: `CHOICE = withClassicPaints(CHOICE, kept)`, `wearClassic(CHOICE.id, ownPaint())`, `saveChoice()`.
  - `window.__mm.carsel()`: `paint: ownPaint()`, `paintable: takesPaint(CHOICE.id)`.

- [ ] **Step 5: Run** `node --test tests/*.test.mjs`. Expected: PASS. Browser tests: in the PR.

- [ ] **Step 6: Commit** `feat(carselect): classic cars offer Classic and every other paint`

### Task 5: Changelog

**Files:** `CHANGELOG.md`

- [ ] **Step 1: Add the entry** first under `[Unreleased]` / `### Added`, with the output of `TZ=Europe/Zurich date '+%F %H:%M'` as its time:

```markdown
- `<date time>` Autos mit klassischer Farbe wie **Rhy Gullwing**, **Kleiner Klassiker** oder **Überlandbus** gibt es jetzt auch in allen anderen **Lackfarben**. Die Farbe **Klassisch** steht in der Fahrzeugwahl zuvorderst, und das Spiel merkt sich Deine Wahl für jedes dieser Autos.
  - en: Cars with a classic paint such as the **Rhy Gullwing**, the **Little Classic** or the **Regional Bus** now also come in every other **paint**. **Classic** is the first swatch in car select, and the game remembers your pick for each of these cars.
```

- [ ] **Step 2: Commit** `docs(changelog): classic cars in every paint`

### Task 6: Check and hand over

**Files:** none (verification only)

- [ ] **Step 1: Run** `node --test tests/*.test.mjs`. Expected: PASS.
- [ ] **Step 2: Open the PR** and note in its body that the browser tests and the look of the repainted cars are proven by the PR's GPU run. Ask the reviewer to look at the Tumbler, the Mini and the Knight in a light paint: their colour comes from a texture rule.
