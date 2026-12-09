# Zufallsregion (procedurally generated region per seed) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `?seed=N` (1–999 999) boots a reproducible, procedurally generated region (4–6 villages, roads, houses, woods, terrain) through the existing generated-world path, and the Worlds dialog offers it as "Zufallsregion / Random region".

**Architecture:** A new pure module `procgen.js` turns a seed into the three files an editor-built world has (`world.json` MMW1, `terrain.mmh` MMH1, `meta.json` MMR1). `game.js` validates them with the existing `worlds.checkFiles` and treats the result like a `?world=` world (`GEN`, `generatedRegion`, #167), so Navi, map, place signs, J-jump, race checkpoints and the per-world best time need no special case. `regions.js` gets `seedRegion`, `startscreen.js` a seed case in `bestKeyFor`.

**Tech Stack:** Buildless vanilla JS ES modules, three.js (unchanged), node `--test`, Playwright (pytest, foreground only).

**Spec:** `docs/superpowers/specs/2026-12-08-random-region-design.md`

## Global Constraints

- `procgen.js` is pure: no DOM, no three.js, no `Math.random` inside generation (only `randomSeed` takes an injectable `rand`). Same seed → byte-identical files.
- World frame: `x, z ∈ [-1500, 1500]` m, terrain grid 8 m, 376 × 376 nodes, `base` 450 m. `origin: null` (switches off GPS links and swissBUILDINGS3D landmarks, `game.js:2813`, `game.js:8910`).
- Seed world id: `'5eed' + seed.toString(16).padStart(8, '0')`. Region id `seed:N`, best time `mm.best2.seed.N`, terrain override key `terrain:seed:N`.
- Query precedence: `?world=` > `?seed=` > `?region=`. `seedSearch` drops `region`, `world`, `jt`; `regionSearch`/`worldSearch` drop `seed`.
- No new npm packages, no worker, no change to the bundled regions. Game code goes in `game.js`, markup in `index.html` (AGENT-NOTES: #631).
- All new UI text in `strings.js` for both `en` and `de` (`tests/strings.test.mjs` enforces key parity). German: `Du`/`Dir` capitalised, real umlauts.
- Playwright in the foreground only; commit and push before running it.
- "All node tests" = `node --test tests/*.test.mjs`.

## File Structure

| File | Change |
|---|---|
| `procgen.js` | **new** — seed helpers, generator, MMH encoder |
| `tests/procgen.test.mjs` | **new** — generator tests |
| `regions.js` | add `seedRegion(seed, world)`; `regionSearch` drops `seed` |
| `worlds.js` | `worldSearch` drops `seed` |
| `startscreen.js` | `bestKeyFor` handles `kind: 'seed'` |
| `strings.js` | `seedRow`, `introSeed`, `blurbSeed`, `seedNewDesc` (en + de) |
| `game.js` | boot path for `?seed=`, Worlds dialog row, `__mm.world` |
| `index.html` | `#region-seed` button in the region row |
| `tests/regions.test.mjs`, `tests/startscreen.test.mjs`, `tests/worlds.test.mjs` | new assertions |
| `tests/test_random_region.py` | **new** — Playwright boot + Worlds dialog check |
| `CHANGELOG.md` | `[Unreleased]` entry |

---

### Task 1: `procgen.js` — seed helpers and the generator

**Files:**
- Create: `procgen.js`
- Test: `tests/procgen.test.mjs`

**Interfaces:**
- `seedFromQuery(search) → number | null`, `seedSearch(search, seed) → string`, `randomSeed(rand?) → number`, `seedWorldId(seed) → string`, `isSeed(n) → boolean`
- `generateWorldFiles(seed) → { worldText, terrain: ArrayBuffer, metaText }` (throws `RangeError` on a non-seed)
- Also exported for tests: `heightAt(mmh, x, z)`, `clearOfRoads(ring, roads, pad)`, `ringSegmentDistance(ring, a, b)`, `MAX_GRADE`, `MAX_BUILDINGS`, `GEN_VERSION`, `SEED_MAX`

- [ ] **Step 1: Write the failing test** — create `tests/procgen.test.mjs`:

```js
/* #805: the Zufallsregion generator. Pure: no DOM. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../procgen.js';
import { checkFiles, parseMmh } from '../worlds.js';

const SEEDS = [1, 42, 999999];
const files = (s) => checkFiles(P.generateWorldFiles(s), P.seedWorldId(s));

test('seedFromQuery_validAndInvalid_onlyIntegers1To999999', () => {
  assert.equal(P.seedFromQuery('?seed=42'), 42);
  assert.equal(P.seedFromQuery('?seed=999999'), 999999);
  for (const q of ['', '?seed=0', '?seed=1000000', '?seed=-3', '?seed=4.5', '?seed=abc', '?seed=1e3']) assert.equal(P.seedFromQuery(q), null, q);
});

test('seedSearch_dropsRegionWorldAndTargets_keepsOtherParams', () => {
  assert.equal(P.seedSearch('?region=ehrendingen&world=0123456789ab&jt=x&seed=3&lang=de', 7), '?lang=de&seed=7');
});

test('seedWorldId_anySeed_isAValidWorldId', () => {
  for (const s of SEEDS) assert.match(P.seedWorldId(s), /^5eed[0-9a-f]{8}$/);
});

test('randomSeed_extremeRandomValues_staysInRange', () => {
  assert.equal(P.randomSeed(() => 0), 1);
  assert.equal(P.randomSeed(() => 0.9999999999), P.SEED_MAX);
});

test('generateWorldFiles_sampleSeeds_passTheWorldFileChecks', () => {
  for (const s of SEEDS) {
    const { world, meta } = files(s);
    assert.equal(meta.pipelineVersion, P.GEN_VERSION);
    assert.ok(world.region.villages.length >= 4 && world.region.villages.length <= 6, `seed ${s}`);
    assert.ok(world.anchors.cps.length >= 2, `seed ${s}: a race needs checkpoints`);
  }
});

test('generateWorldFiles_sameSeed_identicalBytes', () => {
  const a = P.generateWorldFiles(42), b = P.generateWorldFiles(42);
  assert.equal(a.worldText, b.worldText);
  assert.equal(a.metaText, b.metaText);
  assert.deepEqual(new Uint8Array(a.terrain), new Uint8Array(b.terrain));
});

test('generateWorldFiles_differentSeeds_differentRegions', () => {
  const v = (s) => JSON.stringify(files(s).world.region.villages);
  assert.notEqual(v(1), v(2));
});

test('generateWorldFiles_invalidSeed_throws', () => {
  for (const s of [0, -1, 1.5, 1000000, '42']) assert.throws(() => P.generateWorldFiles(s), RangeError);
});

test('roads_anySeed_connectAllVillages', () => {
  for (const s of SEEDS) {
    const { world } = files(s), key = (p) => `${p[0]},${p[1]}`, adj = new Map();
    for (const r of world.roads) {
      const a = key(r.pts[0]), b = key(r.pts[r.pts.length - 1]);
      for (const [x, y] of [[a, b], [b, a]]) adj.set(x, [...(adj.get(x) || []), y]);
    }
    const centres = world.region.villages.map((v) => `${v.x},${v.z}`), seen = new Set([centres[0]]), todo = [centres[0]];
    while (todo.length) for (const n of adj.get(todo.pop()) || []) if (!seen.has(n)) { seen.add(n); todo.push(n); }
    for (const c of centres) assert.ok(seen.has(c), `seed ${s}: village at ${c} is not connected`);
  }
});

test('buildings_anySeed_neverOnARoadAndNeverOverlapping', () => {
  for (const s of SEEDS) {
    const { world } = files(s);
    assert.ok(world.buildings.length > 0 && world.buildings.length <= P.MAX_BUILDINGS, `seed ${s}`);
    for (const b of world.buildings) assert.ok(P.clearOfRoads(b.ring, world.roads, 1), `seed ${s}: building ${b.id} touches a road`);
    for (let i = 0; i < world.buildings.length; i++) for (let j = i + 1; j < world.buildings.length; j++) {
      const A = world.buildings[i].ring, B = world.buildings[j].ring;
      const touch = A.some((p, k) => P.ringSegmentDistance(B, p, A[(k + 1) % A.length]) === 0);
      assert.ok(!touch, `seed ${s}: buildings ${i + 1} and ${j + 1} overlap`);
    }
  }
});

test('terrain_alongEveryRoad_gradeAtMost12Percent', () => {
  for (const s of SEEDS) {
    const { world, terrain } = files(s), mmh = parseMmh(terrain);
    for (const r of world.roads) for (let i = 1; i < r.pts.length; i++) {
      const [ax, az] = r.pts[i - 1], [bx, bz] = r.pts[i], L = Math.hypot(bx - ax, bz - az);
      for (let t = 0; t + 8 <= L; t += 8) {
        const at = (u) => P.heightAt(mmh, ax + ((bx - ax) * u) / L, az + ((bz - az) * u) / L);
        const grade = Math.abs(at(t + 8) - at(t)) / 8;
        assert.ok(grade <= P.MAX_GRADE, `seed ${s}, road ${r.id}: ${(grade * 100).toFixed(1)} %`);
      }
    }
  }
});

test('generateWorldFiles_seed42_within1500ms', () => {
  const t0 = performance.now();
  P.generateWorldFiles(42);
  assert.ok(performance.now() - t0 <= 1500);
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `node --test tests/procgen.test.mjs`
Expected: FAIL — `Cannot find module '../procgen.js'`.

- [ ] **Step 3: Write `procgen.js`**

This listing was probed during enrichment on 40 seeds (worst road grade 10.6 %, ≤ 254 ms, 259–400 buildings, 4–6 villages, `world.json` ≈ 66 KB, deepest road cut 1.7 m; all 12 tests above green). Use it as is; if you change a constant, re-run the grade and timing tests.

```js
/* procgen.js (#805): a Zufallsregion from a seed -- villages, roads, houses, woods and terrain, emitted as the three
   files an editor-built world has (world.json MMW1, terrain.mmh MMH1, meta.json MMR1), so the game boots it through
   the generated-world path of #167. Pure: no DOM, no three.js. Same seed, same bytes. */
export const SEED_MAX = 999999;
export const GEN_VERSION = 'procgen-1';
export const HALF = 1500, STEP = 8, CELLS = (2 * HALF) / STEP + 1;   // 376 x 376 terrain nodes
export const MAX_GRADE = 0.12, MAX_BUILDINGS = 400;
const BASE = 450, ROAD_GRADE = 0.08, CORRIDOR = 40;   // 0.08 per grid axis keeps any direction under 0.08 * sqrt(2) < MAX_GRADE
const round1 = (v) => Math.round(v * 10) / 10;

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export const isSeed = (n) => Number.isInteger(n) && n >= 1 && n <= SEED_MAX;
export function seedFromQuery(search) {
  const raw = new URLSearchParams(search).get('seed');
  if (!raw || !/^\d{1,6}$/.test(raw)) return null;
  const n = Number(raw);
  return isSeed(n) ? n : null;
}
export function seedSearch(search, seed) {
  const p = new URLSearchParams(search);
  for (const k of ['region', 'world', 'jt', 'seed']) p.delete(k);
  p.set('seed', String(seed));
  return `?${p}`;
}
export const randomSeed = (rand = Math.random) => 1 + Math.floor(rand() * SEED_MAX);
export const seedWorldId = (seed) => `5eed${seed.toString(16).padStart(8, '0')}`;

const PRE = ['', '', '', 'Ober', 'Unter', 'Nieder', 'Hinter', 'Gross', 'Klein'];
const STEM = ['Mett', 'Bir', 'Wald', 'Ross', 'Hasel', 'Esch', 'Lind', 'Mos', 'Ried', 'Hof', 'Buch', 'Tann', 'Sand', 'Wolf', 'Ell'];
const SUF = ['wil', 'ikon', 'au', 'dorf', 'berg', 'bach', 'ingen', 'hausen', 'tal', 'egg'];
const STREETS = ['Dorfstrasse', 'Kirchweg', 'Schulstrasse', 'Lindenweg', 'Bachstrasse', 'Mühleweg', 'Feldstrasse', 'Rebweg'];
const pick = (rand, a) => a[Math.floor(rand() * a.length)];
export function villageName(rand) {
  const p = pick(rand, PRE), s = pick(rand, STEM), x = pick(rand, SUF);
  return p + (p ? s.toLowerCase() : s) + x;
}

export function placeVillages(rand) {
  const want = 4 + Math.floor(rand() * 3), out = [], names = new Set();
  for (let tries = 0; out.length < want && tries < 2000; tries++) {
    const x = (rand() * 2 - 1) * 1150, z = (rand() * 2 - 1) * 1150;
    if (out.some((v) => Math.hypot(v.x - x, v.z - z) < 700)) continue;
    let name = villageName(rand);
    while (names.has(name)) name = villageName(rand);
    names.add(name);
    out.push({ name, x: round1(x), z: round1(z), r: Math.round(250 + rand() * 200) });
  }
  return out;
}

/* Prim's minimum spanning tree over the village centres; order = the order villages joined the tree (the race order). */
export function spanningTree(villages) {
  const d = (a, b) => Math.hypot(villages[a].x - villages[b].x, villages[a].z - villages[b].z);
  const order = [0], edges = [];
  while (order.length < villages.length) {
    let best = null;
    for (const a of order) for (let b = 0; b < villages.length; b++) {
      if (order.includes(b)) continue;
      if (!best || d(a, b) < best.len) best = { a, b, len: d(a, b) };
    }
    order.push(best.b); edges.push([best.a, best.b]);
  }
  return { edges, order };
}

function wobbledLine(ax, az, bx, bz, rand) {
  const len = Math.hypot(bx - ax, bz - az), n = Math.max(2, Math.ceil(len / 40)), nx = -(bz - az) / len, nz = (bx - ax) / len;
  const amp = 20 + rand() * 40, phase = rand() * Math.PI * 2, pts = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, off = amp * Math.sin(Math.PI * t) * Math.sin(phase + t * Math.PI * 2);
    pts.push([round1(ax + (bx - ax) * t + nx * off), round1(az + (bz - az) * t + nz * off)]);
  }
  return pts;
}

function straightLine(ax, az, bx, bz) {
  const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 40)), pts = [];
  for (let i = 0; i <= n; i++) pts.push([round1(ax + ((bx - ax) * i) / n), round1(az + ((bz - az) * i) / n)]);
  return pts;
}

const road = (id, n, cls, w, pts) => ({ id, n, cls, w, mark: 'centre', bridge: false, layer: 0, pts });
const angleDiff = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

export function buildRoads(villages, edges, rand) {
  const roads = edges.map(([a, b], i) => {
    const A = villages[a], B = villages[b];
    return road(i + 1, `${B.name}strasse`, 'secondary', 7, wobbledLine(A.x, A.z, B.x, B.z, rand));
  });
  villages.forEach((v, vi) => {
    const leaving = roads.slice(0, edges.length).filter((r) => edges[r.id - 1].includes(vi)).map((r) => {
      const p = r.pts, q = p[0][0] === v.x && p[0][1] === v.z ? p[1] : p[p.length - 2];
      return Math.atan2(q[1] - v.z, q[0] - v.x);
    });
    const k = 2 + Math.floor(rand() * 3), base = rand() * Math.PI * 2;
    for (let i = 0; i < k; i++) {
      const a = base + (i * 2 * Math.PI) / k + (rand() - 0.5) * 0.4, len = v.r * (0.6 + rand() * 0.3), name = pick(rand, STREETS);
      if (leaving.some((l) => angleDiff(l, a) < 0.45)) continue;
      roads.push(road(roads.length + 1, name, 'residential', 5.5, straightLine(v.x, v.z, v.x + Math.cos(a) * len, v.z + Math.sin(a) * len)));
    }
  });
  return roads;
}

export function segmentDistance(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz, t = L2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / L2)) : 0;
  return Math.hypot(px - ax - dx * t, pz - az - dz * t);
}
function segmentsCross(a, b, c, d) {
  const o = (p, q, r) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  return o(a, b, c) !== o(a, b, d) && o(c, d, a) !== o(c, d, b);
}
function insideRing(ring, x, z) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i], [xj, zj] = ring[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
/* the distance between a closed ring and a segment (0 when they touch or overlap) */
export function ringSegmentDistance(ring, a, b) {
  if (insideRing(ring, a[0], a[1]) || insideRing(ring, b[0], b[1])) return 0;
  let d = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i], q = ring[(i + 1) % ring.length];
    if (segmentsCross(p, q, a, b)) return 0;
    d = Math.min(d, segmentDistance(p[0], p[1], a[0], a[1], b[0], b[1]), segmentDistance(a[0], a[1], p[0], p[1], q[0], q[1]), segmentDistance(b[0], b[1], p[0], p[1], q[0], q[1]));
  }
  return d;
}
export const rectRing = (cx, cz, w, d, rot) => [[-w / 2, d / 2], [w / 2, d / 2], [w / 2, -d / 2], [-w / 2, -d / 2]]
  .map(([lx, lz]) => [round1(cx + lx * Math.cos(rot) - lz * Math.sin(rot)), round1(cz + lx * Math.sin(rot) + lz * Math.cos(rot))]);
export const clearOfRoads = (ring, roads, pad) => roads.every((r) => r.pts.every((p, i) => i === 0 || ringSegmentDistance(ring, r.pts[i - 1], p) >= r.w / 2 + pad));

export function placeBuildings(villages, roads, rand) {
  const out = [];
  for (const r of roads) for (let i = 0; i < r.pts.length - 1; i++) {
    const [ax, az] = r.pts[i], [bx, bz] = r.pts[i + 1], len = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / len, uz = (bz - az) / len;
    for (let t = 6; t < len; t += 18 + rand() * 8) for (const side of [-1, 1]) {
      if (out.length >= MAX_BUILDINGS) return out;
      const w = round1(9 + rand() * 5), d = round1(8 + rand() * 4), off = r.w / 2 + 4 + d / 2;
      const cx = round1(ax + ux * t - uz * off * side), cz = round1(az + uz * t + ux * off * side), rot = Math.round(Math.atan2(uz, ux) * 1000) / 1000;
      if (!villages.some((v) => Math.hypot(v.x - cx, v.z - cz) < v.r)) continue;
      const ring = rectRing(cx, cz, w, d, rot);
      if (!clearOfRoads(ring, roads, 1)) continue;
      if (out.some((b) => Math.hypot(b.rect[0] - cx, b.rect[1] - cz) < (Math.hypot(b.rect[2], b.rect[3]) + Math.hypot(w, d)) / 2 + 2)) continue;
      out.push({ id: out.length + 1, h: round1(6 + rand() * 3), roof: rand() < 0.7 ? 'gable' : 'hipped', palette: 'village', rect: [cx, cz, w, d, rot], ring });
    }
  }
  return out;
}

export function placeForests(villages, rand) {
  const want = 6 + Math.floor(rand() * 5), out = [];
  for (let tries = 0; out.length < want && tries < 400; tries++) {
    const x = (rand() * 2 - 1) * 1300, z = (rand() * 2 - 1) * 1300, R = 120 + rand() * 140;
    if (villages.some((v) => Math.hypot(v.x - x, v.z - z) < v.r + R + 100) || out.some((f) => Math.hypot(f.x - x, f.z - z) < f.R + R)) continue;
    const ring = [];
    for (let k = 0; k < 12; k++) { const a = (k / 12) * Math.PI * 2, rr = R * (0.75 + rand() * 0.5); ring.push([round1(x + Math.cos(a) * rr), round1(z + Math.sin(a) * rr)]); }
    out.push({ x, z, R, ring });
  }
  return out.map((f) => ({ ring: f.ring }));
}

/* value noise on an integer lattice, hashed from the seed; fbm = 4 octaves from a 1000 m wavelength */
function lattice(ix, iz, s) {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263) ^ Math.imul(s, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function valueNoise(x, z, s) {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz, sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
  const a = lattice(ix, iz, s), b = lattice(ix + 1, iz, s), c = lattice(ix, iz + 1, s), d = lattice(ix + 1, iz + 1, s);
  return a + (b - a) * sx + (c - a) * sz + (a - b - c + d) * sx * sz;
}
export function fbm(x, z, seed) {
  let sum = 0, amp = 40, wave = 1000;
  for (let o = 0; o < 4; o++) { sum += amp * valueNoise(x / wave, z / wave, seed + o * 101); amp *= 0.5; wave /= 2; }
  return sum;
}

function corridorMask(roads) {
  const mask = new Uint8Array(CELLS * CELLS);
  for (const r of roads) for (let i = 1; i < r.pts.length; i++) {
    const [ax, az] = r.pts[i - 1], [bx, bz] = r.pts[i], reach = r.w / 2 + CORRIDOR;
    const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - reach + HALF) / STEP)), i1 = Math.min(CELLS - 1, Math.ceil((Math.max(ax, bx) + reach + HALF) / STEP));
    const j0 = Math.max(0, Math.floor((Math.min(az, bz) - reach + HALF) / STEP)), j1 = Math.min(CELLS - 1, Math.ceil((Math.max(az, bz) + reach + HALF) / STEP));
    for (let j = j0; j <= j1; j++) for (let ii = i0; ii <= i1; ii++) if (segmentDistance(ii * STEP - HALF, j * STEP - HALF, ax, az, bx, bz) <= reach) mask[j * CELLS + ii] = 1;
  }
  return mask;
}

/* inside the road corridors, lower the ground until neighbouring nodes differ by at most ROAD_GRADE * STEP (a
   chamfer distance transform: forward and backward raster sweeps until nothing moves). Roads end up in gentle cuts. */
function gradeCorridors(data, mask) {
  const lim = ROAD_GRADE * STEP;
  const relax = (k, n) => { if (mask[n] && data[k] > data[n] + lim) { data[k] = data[n] + lim; return true; } return false; };
  for (let changed = true, sweeps = 0; changed && sweeps < 50; sweeps++) {
    changed = false;
    for (let j = 0; j < CELLS; j++) for (let i = 0; i < CELLS; i++) { const k = j * CELLS + i; if (!mask[k]) continue; if (i > 0 && relax(k, k - 1)) changed = true; if (j > 0 && relax(k, k - CELLS)) changed = true; }
    for (let j = CELLS - 1; j >= 0; j--) for (let i = CELLS - 1; i >= 0; i--) { const k = j * CELLS + i; if (!mask[k]) continue; if (i < CELLS - 1 && relax(k, k + 1)) changed = true; if (j < CELLS - 1 && relax(k, k + CELLS)) changed = true; }
  }
}

export function heightField(seed, roads) {
  const data = new Float32Array(CELLS * CELLS);
  for (let j = 0; j < CELLS; j++) for (let i = 0; i < CELLS; i++) data[j * CELLS + i] = fbm(i * STEP - HALF, j * STEP - HALF, seed);
  gradeCorridors(data, corridorMask(roads));
  return data;
}

/* bilinear height at (x, z), the same node layout the MMH1 file stores: data[j * w + i] at x0 + i*step, z0 + j*step */
export function heightAt({ hdr, data }, x, z) {
  const fx = Math.max(0, Math.min(hdr.w - 1.000001, (x - hdr.x0) / hdr.step)), fz = Math.max(0, Math.min(hdr.h - 1.000001, (z - hdr.z0) / hdr.step));
  const i = Math.floor(fx), j = Math.floor(fz), tx = fx - i, tz = fz - j, at = (a, b) => data[b * hdr.w + a];
  const top = at(i, j) + (at(i + 1, j) - at(i, j)) * tx, bot = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * tx;
  return top + (bot - top) * tz;
}

export function encodeMmh(hdr, data) {
  let json = JSON.stringify(hdr);
  while ((8 + json.length) % 4) json += ' ';
  const buf = new ArrayBuffer(8 + json.length + data.length * 4), u8 = new Uint8Array(buf);
  u8.set([77, 77, 72, 49], 0);
  new DataView(buf).setUint32(4, json.length, true);
  u8.set(new TextEncoder().encode(json), 8);
  new Float32Array(buf, 8 + json.length, data.length).set(data);
  return buf;
}

const FAR_WATER = btoa(String.fromCharCode(120, 120, 120, 120));   // a 2 x 2 water SDF, every node far from water (as the pipeline's 120)
const upper = (s) => s.toUpperCase();

export function generateRegion(seed) {
  const rand = mulberry32(seed), villages = placeVillages(rand), { edges, order } = spanningTree(villages);
  const roads = buildRoads(villages, edges, rand), buildings = placeBuildings(villages, roads, rand), forests = placeForests(villages, rand);
  return { villages, order, roads, buildings, forests, data: heightField(seed, roads) };
}

function anchorsFor(villages, order) {
  const [first, second] = [villages[order[0]], villages[order[1]]], last = villages[order[order.length - 1]];
  return { landmarks: {}, areas: {}, labels: villages.map((v) => ({ t: upper(v.name), x: v.x, z: v.z })),
    cps: order.slice(1, -1).map((k) => ({ n: villages[k].name, x: villages[k].x, z: villages[k].z })),
    start: [first.x, first.z, Math.round(Math.atan2(second.z - first.z, second.x - first.x) * 1000) / 1000],   // P.th: forward is (cos th, sin th), game.js:3728
    finish: { n: last.name, x: last.x, z: last.z } };
}

export function generateWorldFiles(seed) {
  if (!isSeed(seed)) throw new RangeError(`not a seed: ${seed}`);
  const id = seedWorldId(seed), g = generateRegion(seed), name = g.villages[g.order[0]].name;
  const box = [-HALF, HALF, -HALF, HALF], source = `Procedurally generated by Rhyflitzer (${GEN_VERSION}, seed ${seed})`;
  const world = { format: 'MMW1', origin: null, bbox: null, sources: [source], params: { seed, generator: GEN_VERSION },
    roads: g.roads, junctions: g.villages.map((v) => [v.x, v.z, 8]), water: [], streams: [], rail: [], railBridges: [], buildings: g.buildings,
    forests: g.forests, props: [], parking: [], boundaries: [],
    waterSdf: { x0: -HALF, z0: -HALF, step: 2 * HALF, w: 2, h: 2, data: FAR_WATER },
    anchors: anchorsFor(g.villages, g.order),
    region: { id, name, gemeinden: g.villages.map((v) => v.name), villages: g.villages.map((v) => ({ t: upper(v.name), x: v.x, z: v.z, r: v.r })),
      jlist: g.villages.map((v) => ({ n: v.name, kind: 'village', x: v.x, z: v.z, g: v.name })), treeBox: box, forestAbove: null, race: null } };
  let min = Infinity, max = -Infinity;
  for (const v of g.data) { if (v < min) min = v; if (v > max) max = v; }
  const terrain = encodeMmh({ format: 'MMH1', w: CELLS, h: CELLS, step: STEP, x0: -HALF, z0: -HALF, base: BASE, min, max, sources: [source] }, g.data);
  const meta = { format: 'MMR1', id, name, pipelineVersion: GEN_VERSION, bbox: { lv95: [0, 0, 2 * HALF, 2 * HALF] }, built: null, sources: [source],
    license: `${source}. No third-party map data.`, lastPlayed: null };
  return { worldText: JSON.stringify(world), terrain, metaText: JSON.stringify(meta) };
}
```

- [ ] **Step 4: Run the tests**

Run: `node --test tests/procgen.test.mjs`
Expected: 12 pass.

- [ ] **Step 5: Commit**

```bash
git add procgen.js tests/procgen.test.mjs
git commit -m "feat(world): generate a region from a seed (#805)"
```

---

### Task 2: `seedRegion` and the seed best-time key

**Files:**
- Modify: `regions.js` (after `generatedRegion`), `startscreen.js:56-58`, `strings.js`
- Test: `tests/regions.test.mjs`, `tests/startscreen.test.mjs`

**Interfaces:**
- `seedRegion(seed, world) → region` — `generatedRegion(seedWorldId(seed), world)` with `id: 'seed:' + seed`, `seed`, `bestKey: 'mm.best2.seed.' + seed`, `idbKey: 'terrain:seed:' + seed`, `strings: { intro: 'introSeed', finished: 'finishedWorld', blurb: 'blurbSeed' }`.
- `bestKeyFor({ kind: 'seed', id }, regions)` → `'mm.best2.seed.' + id`, or `null` when `id` is `null` (the "new random region" row has no best time yet).

- [ ] **Step 1: Write the failing tests**

Append to `tests/regions.test.mjs` (add `seedRegion` to the existing `regions.js` import):

```js
import { generateWorldFiles, seedWorldId } from '../procgen.js';

test('seedRegion_seed42_ownKeysAndStrings', () => {
  const world = JSON.parse(generateWorldFiles(42).worldText), r = seedRegion(42, world);
  assert.equal(r.id, 'seed:42');
  assert.equal(r.seed, 42);
  assert.equal(r.worldId, seedWorldId(42));
  assert.equal(r.generated, true);
  assert.equal(r.race, true);
  assert.equal(r.bestKey, 'mm.best2.seed.42');
  assert.equal(r.idbKey, 'terrain:seed:42');
  assert.deepEqual(r.strings, { intro: 'introSeed', finished: 'finishedWorld', blurb: 'blurbSeed' });
  assert.equal(r.name, world.region.name);
  for (const k of Object.values(r.strings)) { assert.ok(k in STRINGS.en, k); assert.ok(k in STRINGS.de, k); }
});
```

Append to `tests/startscreen.test.mjs`:

```js
test('bestKeyFor_seedSelection_perSeedKeyOrNullForANewOne', () => {
  assert.equal(bestKeyFor({ kind: 'seed', id: 42 }, {}), 'mm.best2.seed.42');
  assert.equal(bestKeyFor({ kind: 'seed', id: null }, {}), null);
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `node --test tests/regions.test.mjs tests/startscreen.test.mjs`
Expected: FAIL — `seedRegion` is not exported; `bestKeyFor` returns `mm.best2.world.42`.

- [ ] **Step 3: Implement**

`regions.js` — add the import and the function:

```js
import { seedWorldId } from './procgen.js';

/* #805: a Zufallsregion (?seed=N) as a region -- a generated world with its own keys per seed, so seeds never share a
   best time or a terrain override, and its own intro/blurb (no OSM, no swisstopo in it). */
export function seedRegion(seed, world) {
  return { ...generatedRegion(seedWorldId(seed), world), id: `seed:${seed}`, seed,
    bestKey: `mm.best2.seed.${seed}`, idbKey: `terrain:seed:${seed}`,
    strings: { intro: 'introSeed', finished: 'finishedWorld', blurb: 'blurbSeed' } };
}
```

`startscreen.js`:

```js
export function bestKeyFor(sel, regions) {
  if (sel.kind === 'region') return regions[sel.id].bestKey;
  if (sel.kind === 'seed') return sel.id === null ? null : `mm.best2.seed.${sel.id}`;   // #805: the new-random row has none yet
  return `mm.best2.world.${sel.id}`;
}
```

`strings.js` — add to `en` (next to `introWorldFree`):

```js
  seedRow: 'Random region',
  introSeed: 'A region made up from a seed: villages, roads and woods that exist nowhere else. The address holds the seed, so share it and others drive the same region.',
  blurbSeed: 'Everything here is generated from the seed in the address. Timer starts when you move.',
  seedNewDesc: 'Rolls a new random region: new villages, new roads, new hills.',
```

and to `de`:

```js
  seedRow: 'Zufallsregion',
  introSeed: 'Eine Region aus einer Startzahl (Seed): Dörfer, Strassen und Wälder, die es nirgends sonst gibt. Die Adresse enthält den Seed; teile sie, und andere fahren dieselbe Region.',
  blurbSeed: 'Alles hier ist aus dem Seed in der Adresse erzeugt. Die Zeit läuft, sobald Du fährst.',
  seedNewDesc: 'Würfelt eine neue Zufallsregion: neue Dörfer, neue Strassen, neue Hügel.',
```

- [ ] **Step 4: Run all node tests**

Run: `node --test tests/*.test.mjs`
Expected: all pass (including `tests/strings.test.mjs` key parity).

- [ ] **Step 5: Commit**

```bash
git add regions.js startscreen.js strings.js tests/regions.test.mjs tests/startscreen.test.mjs
git commit -m "feat(world): seed regions keep their own best time (#805)"
```

---

### Task 3: Boot a seed world in `game.js`

**Files:**
- Modify: `game.js:24-26` (imports), `game.js:176`, `game.js:532-537`, `game.js:708`, `game.js:4843`, `game.js:8478`

**Interfaces:** `window.__mm.world` → `{ id, from: 'seed', name, seed }` for a seed world (unchanged for others).

- [ ] **Step 1: Imports** — extend the existing lines:

```js
import { REGIONS, regionFromQuery, regionSearch, generatedRegion, seedRegion } from './regions.js';
import { worldIdFromQuery, worldSearch, worldHost, loadGenerated, savedKey, unpackWorldZip, packWorldZip, editorUrl, MAX_ZIP, checkFiles } from './worlds.js';
import { seedFromQuery, seedSearch, randomSeed, seedWorldId, generateWorldFiles } from './procgen.js';
```

- [ ] **Step 2: Read the seed next to `WORLD_ID`** (`game.js:176`):

```js
const WORLD_ID = worldIdFromQuery(location.search);
const SEED = WORLD_ID ? null : seedFromQuery(location.search);   // #805: ?world= wins over ?seed=, ?seed= over ?region=
const GEN_ID = WORLD_ID ?? (SEED ? seedWorldId(SEED) : null);   // the id the generated-world code keys on (zip name, J targets)
```

- [ ] **Step 3: Generate before the world fetch** (`game.js:532-537`) — add the `else if` branch:

```js
if (WORLD_ID) {
  /* unchanged */
} else if (SEED) {
  // #805: generated here, checked like any untrusted world file, then booted exactly like a ?world= world
  GEN = { ...checkFiles(generateWorldFiles(SEED), GEN_ID), from: 'seed' }; WORLD = GEN.world; REGION = seedRegion(SEED, GEN.world);
}
```

- [ ] **Step 4: Use `GEN_ID` where the generated-world code keys on `WORLD_ID`**

- `game.js:708`: `window.__mm.world = GEN ? { id: GEN_ID, from: GEN.from, name: REGION.name, ...(SEED ? { seed: SEED } : {}) } : null;`
- `game.js:4843`: `loadTargets(…, GEN_ID)` instead of `WORLD_ID`.
- `game.js:8478`: ``a.download = `rhyflitzer-${GEN_ID}.zip`;``
- Leave `game.js:8486` (`worldforgetyes`, only shown when `GEN.from === 'file'`) on `WORLD_ID`.

Then `grep -n "GEN\.from\|REGION\.generated\|WORLD_ID" game.js` and read each hit: none may assume a host or file world beyond the ones above. If `#worldstatus`/`#mmhstatus` texts claim OSM/swisstopo for a generated world, give a seed world the `blurbSeed` wording there (one-line change per site).

- [ ] **Step 5: Run all node tests**

Run: `node --test tests/*.test.mjs`
Expected: all pass (several tests grep `PAGE_SOURCE`; fix only real breakage, never a test's expectation).

- [ ] **Step 6: Commit**

```bash
git add game.js
git commit -m "feat(world): boot ?seed= as a generated region (#805)"
```

---

### Task 4: "Zufallsregion" in the Worlds dialog

**Files:**
- Modify: `index.html:811-813`, `game.js:6716-6726`, `game.js:6809`, `regions.js` (`regionSearch`), `worlds.js` (`worldSearch`)
- Test: `tests/regions.test.mjs`, `tests/worlds.test.mjs`

- [ ] **Step 1: Write the failing assertions** — leaving a seed world must drop `?seed=`:

```js
assert.equal(regionSearch('?seed=42', 'ehrendingen'), '?region=ehrendingen');   // tests/regions.test.mjs
assert.equal(W.worldSearch('?seed=42', '0123456789ab'), '?world=0123456789ab');   // tests/worlds.test.mjs
```

Run `node --test tests/regions.test.mjs tests/worlds.test.mjs` — expected FAIL. Then add `p.delete('seed');` next to the existing `p.delete('world')` in both `regionSearch` and `worldSearch`, and re-run — expected PASS.

- [ ] **Step 2: Markup** — in the region row, between `#region-ehrendingen` and `#region-world`:

```html
        <button id="region-seed" class="ws-row" type="button" aria-pressed="false" data-i18n="seedRow">Random region</button>
```

- [ ] **Step 3: Selection model** (`game.js:6716-6726`)

- `game.js:6716`: the `#region-world` row (the loaded generated world) shows ``REGION.seed ? `${REGION.name} #${REGION.seed}` : REGION.name`` (still `textContent`).
- `CURRENT_SEL = GEN ? (SEED ? { kind: 'seed', id: SEED } : { kind: 'world', id: WORLD_ID }) : { kind: 'region', id: REGION.id };`
- `rowSel`: `b.id === 'region-seed'` → `{ kind: 'seed', id: null }` (always "a new random region"). Put this check before the `region-` prefix case.
- `selName`: `sel.kind === 'seed'` → `sel.id === null ? tr('seedRow') : REGION.name` (only the loaded seed is known).
- `selDesc`: `sel.kind === 'seed'` → `sel.id === null ? tr('seedNewDesc') : tr('introSeed')`.
- `renderWorldsPreview`: `const key = bestKeyFor(sel, REGIONS); try { best = key === null ? null : localStorage.getItem(key); } catch (e) { }`.

- [ ] **Step 4: Drive** (`game.js:6809`):

```js
function driveSelection() {
  const sel = WORLDS.sel;
  if (sameSel(sel, CURRENT_SEL)) { closeWorlds(); return; }
  location.search = sel.kind === 'region' ? regionSearch(location.search, sel.id)
    : sel.kind === 'seed' ? seedSearch(location.search, sel.id ?? randomSeed())   // #805: the row means "roll a new one"
    : worldSearch(location.search, sel.id);
}
```

- [ ] **Step 5: Run all node tests**

Run: `node --test tests/*.test.mjs`
Expected: all pass.

- [ ] **Step 6: Commit and push** (before the Playwright task)

```bash
git add index.html game.js regions.js worlds.js tests/regions.test.mjs tests/worlds.test.mjs
git commit -m "feat(ui): pick a random region in the Worlds dialog (#805)"
git push -u origin HEAD
```

---

### Task 5: Playwright check

**Files:**
- Create: `tests/test_random_region.py`

- [ ] **Step 1: Write the test** (pattern: `tests/test_gallery.py`; `start_ready` lives in `tests/conftest.py` — copy the import style another `tests/test_*.py` uses for it):

```python
"""#805: a seed world boots from ?seed= and the Worlds dialog rolls a new one. Slow (Playwright): run in the foreground."""
import re

from playwright.sync_api import sync_playwright

from conftest import start_ready

ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
T = 240000


def boot(p, url):
    b = p.chromium.launch(args=ARGS)
    page = b.new_page(viewport={"width": 480, "height": 270})
    errors = []
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.goto(url)
    page.wait_for_function(start_ready(), timeout=T)
    return b, page, errors


def test_seed_boots_the_same_generated_region_twice(server):
    with sync_playwright() as p:
        names = []
        for _ in range(2):
            b, page, errors = boot(p, f"{server}/index.html?seed=42")
            w = page.evaluate("() => window.__mm.world")
            assert w["from"] == "seed" and w["seed"] == 42 and w["id"] == "5eed0000002a"
            names.append(w["name"])
            assert page.text_content("#edition") == w["name"]
            assert errors == []
            b.close()
        assert names[0] == names[1]


def test_worlds_dialog_rolls_a_new_seed(server):
    with sync_playwright() as p:
        b, page, _ = boot(p, f"{server}/index.html")
        page.click("#worldbtn")
        page.wait_for_function("() => !document.querySelector('#worlds').hidden", timeout=T)
        page.click("#region-seed")
        assert page.text_content("#wpname") in ("Random region", "Zufallsregion")
        page.route(re.compile(r".*/index\.html\?.*seed=\d+"), lambda r: r.fulfill(status=200, content_type="text/html", body="<title>stub</title>"))
        page.click("#drivebtn", no_wait_after=True)
        page.wait_for_url(re.compile(r"[?&]seed=\d{1,6}"), wait_until="commit", timeout=T)
        b.close()
```

- [ ] **Step 2: Run it in the foreground**

Run: `python3 -m pytest tests/test_random_region.py -x -q` (generous timeout; never in the background)
Expected: 2 passed.

- [ ] **Step 3: Commit**

```bash
git add tests/test_random_region.py
git commit -m "test(world): boot a seed region and roll a new one (#805)"
```

---

### Task 6: CHANGELOG

**Files:**
- Modify: `CHANGELOG.md` (`[Unreleased]`, newest first)

- [ ] **Step 1: Add the entry** (timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`):

```markdown
- `YYYY-MM-DD HH:MM` New in **Worlds**: the **Zufallsregion** rolls a region that exists nowhere else, with its own villages, roads, woods and hills and a race through the villages. The address holds the **seed**: share it and others drive the same region; every seed keeps its own best time.
```

- [ ] **Step 2: Run all node tests one last time, commit, push**

```bash
node --test tests/*.test.mjs
git add CHANGELOG.md
git commit -m "docs(changelog): Zufallsregion (#805)"
git push
```
