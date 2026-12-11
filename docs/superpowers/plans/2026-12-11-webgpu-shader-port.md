# Port the WebGL-only shaders to TSL for the WebGPU page (#1377) — implementation plan

**Goal:** on `webgpu/` (three r187 `WebGPURenderer`, #1376) the sky, backdrop, car env sky, tree crowns, season
billboards, tyre stacks and the rear-view mirror render exactly like on the WebGL page; the WebGL page is unchanged.

**Architecture:** a new module `nodeport.js` holds (a) pure colour math that `node --test` can import and (b) TSL
material builders that receive the three namespace and use `THREE.TSL` (exported by `three.webgpu.js`, no importmap
change). `game.js` and `tyres.js` call the builders only when `isWebGPUBuild(THREE)` (`renderbackend.js`, #1376); the
GLSL paths stay as they are. Raw-output GLSL values are reproduced through r187's global output pass with an exact
inverse (`undoOutput`).

**Spec:** [`docs/superpowers/specs/2026-12-11-webgpu-shader-port-design.md`](../specs/2026-12-11-webgpu-shader-port-design.md)

## Global constraints

- **#1376 must be merged first.** Task 0 checks it; if it is missing, stop and report — do not implement #1376 here.
- Buildless: no `package.json` dependencies, no bundler. Node tests: `node --test tests/*.test.mjs`.
- The WebGL page's GLSL code is not edited. Every change is behind `WEBGPU` (`const WEBGPU = isWebGPUBuild(THREE)`,
  defined once in `game.js` next to the `renderbackend.js` import).
- `nodeport.js` imports nothing from `three` at top level (node tests import it); builders take `THREE` as a parameter
  and read `const T = THREE.TSL`.
- Every node material keeps the uniform shape the game writes: `mat.uniforms = { name: uniformNode, … }`
  (`UniformNode.value` is the same object the GLSL uniform held).
- Line numbers are as of `2cf38f7`; search for the quoted code if #1376 shifted them.
- Every Playwright run in the foreground, never in the background (stack overlay). Commit and push before the
  browser checks.

---

### Task 0: precondition — #1376 is on `main`

**Files:** none (verification only)

- [ ] `test -f renderbackend.js && test -f webgpu/index.html && grep -q createRenderer game.js` — if any fails, stop
  and report "blocked: #1376 not merged".

### Task 1: pure colour and wind math in `nodeport.js`

**Files:** `nodeport.js`, `tests/nodeport.test.mjs`

- [ ] **Step 1: Write the failing test** — `tests/nodeport.test.mjs`:

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { srgbDecode, srgbEncode, acesFilmic, inverseAcesFilmic, undoOutputRef, treeWind, windOffset } from '../nodeport.js';

const close = (a, b, eps = 1e-4) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < eps, `${a} vs ${b}`));

test('srgbDecode / srgbEncode are inverse on [0,1], both branches', () => {
  for (const v of [0, 0.002, 0.04045, 0.2, 0.5, 0.9, 1]) close([srgbEncode(srgbDecode(v))], [v], 1e-6);
});

test('acesFilmic matches three r187 ACESFilmicToneMapping at known points', () => {
  close(acesFilmic([0, 0, 0], 1), [0, 0, 0], 2e-3);
  close(acesFilmic([0.18, 0.18, 0.18], 1), [0.2131, 0.2131, 0.2131], 2e-3);   // three r187 ACESFilmicToneMapping (RRTAndODTFit fit) at exposure 1
});

test('inverseAcesFilmic undoes acesFilmic for in-gamut sky and haze colours', () => {
  for (const c of [[0.04, 0.16, 0.48], [0.8, 0.5, 0.25], [0.3, 0.3, 0.3], [0.05, 0.05, 0.04]])
    for (const e of [1, 0.8]) close(acesFilmic(inverseAcesFilmic(c, e), e), c, 1e-4);
});

test('undoOutputRef: raw value survives the output pass for both tone mappings, and only on the canvas', () => {
  const raw = [0.23, 0.44, 0.72];
  const pass = (c, aces) => (aces ? acesFilmic(c, 1) : c).map(srgbEncode);
  close(pass(undoOutputRef(raw, { aces: false, exposure: 1, toCanvas: true }), false), raw);
  close(pass(undoOutputRef(raw, { aces: true, exposure: 1, toCanvas: true }), true), raw);
  assert.deepEqual(undoOutputRef(raw, { aces: true, exposure: 1, toCanvas: false }), raw);
});

test('treeWind: GLSL phase and the instance yaw/scale basis', () => {
  const [phase, c, s] = treeWind(10, 20, Math.PI / 2, 3);
  close([phase, c, s], [10 * 0.17 + 20 * 0.23, 0, 3]);
});

test('windOffset equals R_y(yaw) * S(sx) applied to the local GLSL displacement', () => {
  const yaw = 0.7, sx = 2.5, dx = 0.1, dz = -0.04, [, c, s] = treeWind(0, 0, yaw, sx);
  const want = [Math.cos(yaw) * sx * dx + Math.sin(yaw) * sx * dz, -Math.sin(yaw) * sx * dx + Math.cos(yaw) * sx * dz];
  close(windOffset(c, s, dx, dz), want);
});
```

- [ ] **Step 2: Run it, see it fail** — `node --test tests/nodeport.test.mjs` → module not found.
- [ ] **Step 3: Implement the pure half of `nodeport.js`:**

```js
// nodeport.js (#1377): the WebGPU page's versions of the game's WebGL-only shaders. The top half is pure math (node --test
// imports it, and the TSL below mirrors it line for line); the builders take the three namespace of three.webgpu.js and use
// THREE.TSL, so the WebGL page never loads any of it.
//
// r187 sends every canvas frame through one output pass (tone mapping, then sRGB). The GLSL ShaderMaterials write their
// value raw, so a node material that must show raw c outputs undoOutput(c): sRGB-decoded, then inverse-ACES while the style
// tone-maps with ACES. Render targets skip the pass (as WebGL does), so toCanvas = 0 there and c goes out unchanged.

// three's ACESFilmicToneMapping matrices, column-major as in its GLSL (mat3(col0, col1, col2))
const ACES_IN = [[0.59719, 0.07600, 0.02840], [0.35458, 0.90834, 0.13383], [0.04823, 0.01566, 0.83777]];
const ACES_OUT = [[1.60475, -0.10208, -0.00327], [-0.53108, 1.10813, -0.07276], [-0.07367, -0.00605, 1.07602]];

function mulCols(m, v) { return [0, 1, 2].map(r => m[0][r] * v[0] + m[1][r] * v[1] + m[2][r] * v[2]); }
function invertCols(m) {
  const [a, b, c] = m, det = a[0] * (b[1] * c[2] - c[1] * b[2]) - b[0] * (a[1] * c[2] - c[1] * a[2]) + c[0] * (a[1] * b[2] - b[1] * a[2]);
  const cof = (r, k) => { const rows = [0, 1, 2].filter(i => i !== r), cols = [0, 1, 2].filter(i => i !== k); const s = (r + k) % 2 ? -1 : 1; return s * (m[cols[0]][rows[0]] * m[cols[1]][rows[1]] - m[cols[1]][rows[0]] * m[cols[0]][rows[1]]) / det; };
  return [0, 1, 2].map(col => [0, 1, 2].map(row => cof(col, row)));   // inverse = adjugate / det, adjugate = cofactor transposed
}
export const ACES_IN_INV = invertCols(ACES_IN), ACES_OUT_INV = invertCols(ACES_OUT);

export function srgbDecode(v) { return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }
export function srgbEncode(v) { return v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055; }

const rrt = (v) => (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.4329510) + 0.238081);
// RRTAndODTFit solved for v: (1 - 0.983729y) v^2 + (0.0245786 - 0.432951y) v - (0.000090537 + 0.238081y) = 0, positive root
export const rrtInverse = (y) => { const A = 1 - 0.983729 * y, B = 0.0245786 - 0.432951 * y, C = -(0.000090537 + 0.238081 * y); return (-B + Math.sqrt(B * B - 4 * A * C)) / (2 * A); };

export function acesFilmic(c, exposure) {
  const v = mulCols(ACES_IN, c.map(x => x * exposure / 0.6));
  return mulCols(ACES_OUT, v.map(rrt)).map(x => Math.min(1, Math.max(0, x)));
}
export function inverseAcesFilmic(c, exposure) {
  const v = mulCols(ACES_OUT_INV, c).map(rrtInverse);
  return mulCols(ACES_IN_INV, v).map(x => x * 0.6 / exposure);
}
export function undoOutputRef(c, { aces, exposure, toCanvas }) {
  if (!toCanvas) return c;
  const lin = c.map(srgbDecode);
  return aces ? inverseAcesFilmic(lin, exposure) : lin;
}

// #734's crown wind on an instanced crown: [phase, sx cos yaw, sx sin yaw] per instance (see speciesMeshes)
export function treeWind(x, z, yaw, sx) { return [x * 0.17 + z * 0.23, sx * Math.cos(yaw), sx * Math.sin(yaw)]; }
// the local displacement (dx, 0, dz) after the instance's yaw and crown radius, as R_y(yaw) * S(sx) does it
export function windOffset(c, s, dx, dz) { return [c * dx + s * dz, -s * dx + c * dz]; }
```

  The pure half was evaluated while planning: the inverse round-trips to 1e-15 and `ACES_IN · ACES_IN_INV = I`.
- [ ] **Step 4: Run it, see it pass** — `node --test tests/nodeport.test.mjs`.
- [ ] **Step 5: Commit** — `feat(render): colour and wind math for the TSL shader port (#1377)`.

### Task 2: output state, sky and car env sky

**Files:** `nodeport.js`, `game.js`

- [ ] **Step 1: Add the shared output state and the two sky builders to `nodeport.js`:**

```js
// One per page: the uniforms every raw-output material reads. syncOutput after any toneMapping / exposure change.
export function createOutputState(THREE) {
  const T = THREE.TSL;
  const state = { aces: T.uniform(0), exposure: T.uniform(1), toCanvas: T.uniform(1) };
  const inMat = T.mat3(...ACES_IN_INV.flat()), outMat = T.mat3(...ACES_OUT_INV.flat());
  const rrtInv = T.Fn(([y]) => { const A = T.float(1).sub(y.mul(0.983729)), B = T.float(0.0245786).sub(y.mul(0.432951)), C = y.mul(0.238081).add(0.000090537).negate();
    return B.negate().add(B.mul(B).sub(A.mul(C).mul(4)).sqrt()).div(A.mul(2)); });
  state.inverseAces = (c) => { const v = outMat.mul(c); return inMat.mul(T.vec3(rrtInv(v.x), rrtInv(v.y), rrtInv(v.z))).mul(T.float(0.6).div(state.exposure)); };
  state.undoToneMapping = (c) => T.select(state.aces.greaterThan(0.5), state.inverseAces(c), c);
  state.undoOutput = (c) => T.select(state.toCanvas.greaterThan(0.5), state.undoToneMapping(T.sRGBTransferEOTF(c)), c);
  return state;
}
export function syncOutput(state, renderer, THREE) {
  state.aces.value = renderer.toneMapping === THREE.ACESFilmicToneMapping ? 1 : 0;
  state.exposure.value = renderer.toneMappingExposure;
}

// game.js:3169's sky dome: mix(hor, top, smoothstep(-0.02, 0.45, normalize(position).y)), raw on the canvas
export function skyMaterial(THREE, out, top, hor) {
  const T = THREE.TSL, u = { top: T.uniform(top), hor: T.uniform(hor) };
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false });
  const t = T.smoothstep(-0.02, 0.45, T.normalize(T.positionGeometry).y);
  m.colorNode = out.undoOutput(T.mix(u.hor, u.top, t));
  m.uniforms = u; return m;
}

// game.js:3693's car environment sky: drawn only into PMREM's render target, so raw with no undo
export function carEnvMaterial(THREE, top, hor, ground, sunDir) {
  const T = THREE.TSL, u = { top: T.uniform(top), hor: T.uniform(hor), ground: T.uniform(ground), sunDir: T.uniform(sunDir) };
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false });
  m.colorNode = T.Fn(() => {
    const d = T.normalize(T.positionGeometry), h = d.y;
    const sky = T.mix(u.hor, u.top, T.smoothstep(-0.02, 0.14, h));
    const c = T.select(h.lessThan(0), T.mix(u.hor, u.ground, T.smoothstep(0, 0.25, h.negate())), sky).toVar();
    c.addAssign(T.vec3(1.0, 0.95, 0.8).mul(T.smoothstep(0.996, 0.9995, T.dot(d, u.sunDir))).mul(1.2));
    return c;
  })();
  m.uniforms = u; return m;
}
```

- [ ] **Step 2: Wire them into `game.js`:**
  - Import `{ createOutputState, syncOutput, skyMaterial, carEnvMaterial }` from `./nodeport.js`; after the renderer
    is created: `const OUT = WEBGPU ? createOutputState(THREE) : null;`.
  - `game.js:3169`: keep the `ShaderMaterial` literal for WebGL;
    `const skyMat = WEBGPU ? skyMaterial(THREE, OUT, col('#3a6fb8'), col('#e6b98a')) : new THREE.ShaderMaterial({…unchanged…});`
  - `game.js:3693`: same pattern with `carEnvMaterial(THREE, col('#3a6fb8'), col('#e6b98a'), col('#4a4538'), new THREE.Vector3(-300, 400, -200).normalize())`.
  - In `applyStyle` right after `renderer.toneMapping = St.tone;`: `if (OUT) syncOutput(OUT, renderer, THREE);`.
- [ ] **Step 3: Check** — `node --test tests/*.test.mjs` green; load `/webgpu/` once (GPU browser) and confirm the
  console has no `not compatible` line for the sky.
- [ ] **Step 4: Commit** — `feat(render): TSL sky and car environment sky on the WebGPU page (#1377)`.

### Task 3: horizon backdrop

**Files:** `nodeport.js`, `game.js`

- [ ] **Step 1: Add `backdropMaterial` to `nodeport.js`** — a 1:1 port of `game.js:3175-3186`:

```js
// game.js:3175's backdrop (#593, #617): curvature drop and haze per vertex, facet light from screen derivatives, the hill and
// the fog mixed as the screen shows them (shown = the output pass applied by hand), the result raw on the canvas.
export function backdropMaterial(THREE, out, init) {
  const T = THREE.TSL, u = Object.fromEntries(Object.entries(init).map(([k, v]) => [k, T.uniform(v)]));
  const m = new THREE.MeshBasicNodeMaterial({ fog: false, depthTest: false, depthWrite: false });
  const p = T.positionGeometry, d = T.length(p.xz.sub(u.camPos.xz));
  const dropped = T.vec3(p.x, p.y.sub(d.mul(d).div(u.curveR.mul(2))), p.z);
  m.positionNode = dropped;
  const h = u.hMin.add(u.hMax.sub(u.hMin).mul(T.float(1).sub(T.exp(T.max(d.sub(u.d0), 0).negate().div(u.len)))));
  const vH = T.varying(h.add(T.float(1).sub(h).mul(u.vK).mul(T.clamp(T.float(1).sub(p.y.div(u.vTop)), 0, 1))));
  const vP = T.varying(dropped), vC = T.varying(T.attribute('tint', 'vec3'));
  const shown = (c) => T.sRGBTransferOETF(T.select(out.aces.greaterThan(0.5), T.acesFilmicToneMapping(c, out.exposure), c));
  m.colorNode = T.Fn(() => {
    const n = T.normalize(T.cross(T.dFdx(vP), T.dFdy(vP))).toVar();
    T.If(n.y.lessThan(0), () => { n.assign(n.negate()); });
    const lit = T.float(0.38).add(T.max(T.dot(n, u.sunDir), 0).mul(1.25));
    const hill = shown(vC.mul(lit)), fog = shown(u.fogCol);
    return out.undoOutput(T.mix(T.mix(hill, fog, vH), u.hazeCol, T.smoothstep(0.8, u.hMax, vH)));
  })();
  m.uniforms = u; return m;
}
```

  `hazeCol` is copied from the sky's `hor` (`game.js:6823`), which is a raw value — exactly as in the GLSL, so no
  conversion. If `T.acesFilmicToneMapping`'s r187 signature differs (`(color, exposure)`), adapt the call, not the maths.
- [ ] **Step 2: Wire it** — in `game.js:3175` make `backdropMat` return
  `backdropMaterial(THREE, OUT, { camPos: new THREE.Vector3(), hazeCol: new THREE.Color(), fogCol: new THREE.Color(), sunDir: new THREE.Vector3(-1200, 560, -900).normalize(), hMin: HAZE.min, hMax: HAZE.max, d0: HAZE.d0, len: HAZE.len, vK: VALLEY.k, vTop: VALLEY.top, curveR: CURVE_R })`
  when `WEBGPU`, the current `ShaderMaterial` otherwise. `game.js:6823` writes `m.material.uniforms.camPos.value` etc.
  unchanged.
- [ ] **Step 3: Commit** — `feat(render): TSL horizon backdrop on the WebGPU page (#1377)`.

### Task 4: tree crown wind and season billboards

**Files:** `nodeport.js`, `game.js`

- [ ] **Step 1: Add the two builders to `nodeport.js`:**

```js
// #734 on WebGPU: r187 instances before positionNode, so the GLSL's local displacement is rotated and scaled here by the
// per-instance treeWind attribute [phase, sx cos yaw, sx sin yaw] (windOffset) instead of by instanceMatrix.
export function treeCrownMaterial(THREE, params, wind) {
  const T = THREE.TSL, m = new THREE.MeshStandardNodeMaterial(params);
  const w = T.attribute('treeWind', 'vec3'), k = T.positionGeometry.y.mul(T.positionGeometry.y);
  const dx = wind.amp.mul(k).mul(T.sin(wind.time.mul(1.3).add(w.x)));
  const dz = wind.amp.mul(k).mul(0.6).mul(T.sin(wind.time.mul(0.9).add(w.x.mul(1.7))));
  m.positionNode = T.positionLocal.add(T.vec3(w.y.mul(dx).add(w.z.mul(dz)), 0, w.z.negate().mul(dx).add(w.y.mul(dz))));
  return m;
}

// game.js:3468 on WebGPU: the crown texels take the vertex (and instance) colour, the trunk texels the trunkTint; winter shifts
// u into the bare half by the `bare` attribute. r187 multiplies instanceColor in after colorNode, so the trunk branch divides it
// back out (the GLSL never applied it there).
export function seasonBillboardMaterial(THREE, src, season) {
  const T = THREE.TSL, m = new THREE.MeshLambertNodeMaterial({ map: src.map, vertexColors: false, alphaTest: src.alphaTest, side: src.side, transparent: src.transparent });
  m.colorNode = T.Fn((_, builder) => {
    const base = T.uv();
    const uvs = season === 'winter' ? T.vec2(base.x.mul(0.5).add(T.attribute('bare', 'float').mul(0.5)), base.y) : base;
    const texel = T.texture(src.map, uvs);
    const instanced = !!builder.object.instanceColor, inst = instanced ? T.max(T.instanceColor, T.vec3(1e-4)) : T.vec3(1);
    const tint = T.mix(T.attribute('trunkTint', 'vec3').div(inst), T.attribute('color', 'vec3'), T.step(texel.r, texel.g));
    return T.vec4(texel.rgb.mul(tint), texel.a);
  })();
  return m;
}
```

  `TEX.tree` / `TEX.treeAtlas` must have no repeat/offset for `T.uv()` to equal `vMapUv`; check them and, if one has,
  apply its `matrix` first. If `Fn`'s builder argument is not the second parameter in r187, branch on the mesh at
  call sites instead (pass `instanced` in) — keep the maths.
- [ ] **Step 2: Wire them in `game.js`:**
  - `game.js:3445`: `TREE_MAT.crown` — when `WEBGPU`, build it with
    `treeCrownMaterial(THREE, { color: 0xffffff, vertexColors: true, flatShading: true, roughness: 1 }, TREE_WIND)` and
    make `TREE_WIND.time` / `TREE_WIND.amp` `THREE.TSL.uniform(0)` / `uniform(0.035)` (they keep `.value`, so the loop,
    `__mm.lookStill` and `__mm.treeWind` are unchanged); set `TREE_WIND.patched = true` there. Skip the
    `onBeforeCompile` / `customProgramCacheKey` lines on WebGPU. The winter `DoubleSide` line applies to both.
  - `speciesMeshes` (`game.js:3488`): on WebGPU, add to each crown `InstancedMesh` an
    `InstancedBufferAttribute(Float32Array(idx.length * 3), 3)` named `treeWind`, filled per instance with
    `treeWind(x, z, u1 * Math.PI * 2, p.crown.sx)` (the same yaw and radius `m.compose` uses). Give the crown
    geometry clone its own attribute: `G.crowns[s]` is shared, so set it on a `.clone()` only on WebGPU — or, if the
    geometry is shared across tiles, use `crown.geometry = G.crowns[s].clone()` there.
  - `seasonBillboardShader(m)` (`game.js:3468`): on WebGPU return
    `season === 'green' ? m : seasonBillboardMaterial(THREE, m, SEASON)`; at `game.js:4030` assign the result
    (`m` becomes `let`, `m = seasonBillboardShader(m)`).
- [ ] **Step 3: Commit** — `feat(render): TSL tree wind and season billboards on the WebGPU page (#1377)`.

### Task 5: tyre stacks

**Files:** `nodeport.js`, `tyres.js`, `tests/tyres.test.mjs`

- [ ] **Step 1: Write the failing test** — add to `tests/tyres.test.mjs`:

```js
test('buildTyreMaterial_webgpuBuild_returnsTheNodeMaterialWithoutOnBeforeCompile', () => {
  class MeshLambertNodeMaterial { constructor(p) { Object.assign(this, p); } }
  const node = { add: () => node, mul: () => node, div: () => node, sub: () => node };
  const TSL = new Proxy({}, { get: () => () => node });
  const m = buildTyreMaterial({ TSL, MeshLambertNodeMaterial, MeshLambertMaterial: class {} });
  assert.ok(m instanceof MeshLambertNodeMaterial);
  assert.equal(m.onBeforeCompile, undefined);
  assert.equal(m.vertexColors, false);
});
```

- [ ] **Step 2: Run it, see it fail** — `node --test tests/tyres.test.mjs`.
- [ ] **Step 3: Implement** — in `nodeport.js`:

```js
// tyres.js's paint on WebGPU: vColor = colour * mix(1, instanceColor, paint). r187 multiplies instanceColor in after colorNode,
// so divide it back out where paint is 0.
export function tyreMaterial(THREE) {
  const T = THREE.TSL, m = new THREE.MeshLambertNodeMaterial({ vertexColors: false, flatShading: true });
  const inst = T.max(T.instanceColor, T.vec3(1e-4)), paint = T.attribute('paint', 'float');
  m.colorNode = T.attribute('color', 'vec3').mul(T.mix(T.vec3(1).div(inst), T.vec3(1), paint));
  return m;
}
```

  and in `tyres.js:236`, first line of `buildTyreMaterial`: `if (THREE.TSL) return tyreMaterial(THREE);` (import from
  `./nodeport.js`; `THREE.TSL` exists only in the WebGPU build). The tyre mesh always has `instanceColor`
  (`setColorAt`, `tyres.js:254`).
- [ ] **Step 4: Run** — `node --test tests/tyres.test.mjs tests/nodeport.test.mjs` green.
- [ ] **Step 5: Commit** — `feat(render): TSL tyre paint on the WebGPU page (#1377)`.

### Task 6: rear-view mirror

**Files:** `nodeport.js`, `game.js`

- [ ] **Step 1: Add to `nodeport.js`:**

```js
// #92's mirror quad on WebGPU: WebGL draws it with toneMapped: false (sRGB, no tone mapping); r187's output pass tone-maps
// everything, so undo only the tone mapping.
export function mirrorQuadMaterial(THREE, out, map) {
  const T = THREE.TSL, m = new THREE.MeshBasicNodeMaterial();
  const t = T.texture(map);
  m.colorNode = T.vec4(out.undoToneMapping(t.rgb), t.a);
  return m;
}
```

- [ ] **Step 2: Wire it in `game.js`:**
  - `game.js:3150`: `rt: WEBGPU ? new THREE.RenderTarget(MIRROR.w, MIRROR.h) : new THREE.WebGLRenderTarget(MIRROR.w, MIRROR.h)`.
  - `game.js:3151`: the quad material is `WEBGPU ? mirrorQuadMaterial(THREE, OUT, MIR.rt.texture) : new THREE.MeshBasicMaterial({…unchanged…})`.
    `OUT` must exist by then: move `const OUT = …` up to right after the renderer if it is created later.
  - `renderMirrorTarget` (`game.js:6833`): around the mirror render set `if (OUT) OUT.toCanvas.value = 0;` and restore
    `1` in the `finally`, so the sky and backdrop write raw into the target as on WebGL.
  - If the mirror image is upside down on WebGPU (render-target y), flip the quad's uv in the WebGPU branch only.
- [ ] **Step 3: Commit** — `feat(render): mirror render target on the WebGPU page (#1377)`.

### Task 7: shader probe and the two-page comparison

**Files:** `game.js`, `tests/test_webgpu_shaders.py`

- [ ] **Step 1: Debug hook** — `window.__mm.shaderProbe(subject, style)` in `game.js`, next to `__mm.lookStill`:
  applies `style` (`'original'` / `'smooth'`) via `applyStyle`, calls `__mm.lookStill()`, builds a throw-away
  `THREE.Scene` holding only the subject plus clones of `hemi` and `sun`, renders it once with a fixed
  `PerspectiveCamera` at a fixed pose, and returns `{ ok: true }`. Subjects: `'sky'` (the sky mesh), `'backdrop'`
  (`BACKDROP.mesh`, uniforms set as at `game.js:6823` for a fixed camera), `'trees'` (one crown `InstancedMesh` of
  three trees with `TREE_WIND.time.value = 1.7`), `'billboards'` (a 3-instance billboard mesh with distinct
  `setColorAt` colours), `'tyres'` (one stack from `createTyreStacks` before physics), `'mirror'` (the cockpit
  mirror: `renderMirrorTarget()` + `drawMirrorQuad` at a fixed rect), `'carenv'` (a sphere with
  `envMap = CAR_ENV.rt.texture`, metalness 1, roughness 0). Removing the scene afterwards leaves the game untouched.
- [ ] **Step 2: Write the test** — `tests/test_webgpu_shaders.py`, modelled on `tests/test_r1_look.py`
  (`open_page`, `start_ready`, `ARGS`, `SIZE`, `PIXEL_TOL = 8`) and gated like it on `PW_GPU_LOCAL_CHECKS=1` plus a
  WebGPU adapter (`pytest.skip("no WebGPU adapter in this browser")`, as `tests/test_poc_webgpu.py` does):
  - pin `?season=winter&advent=0` for the billboards' winter branch and `?season=autumn&advent=0` for the trunk tint
    (one page each), `?season=green&advent=0` for the rest;
  - for every subject × style: probe on `/index.html?…` and on `/webgpu/?…`, screenshot the canvas, assert that at
    most `SHARE_TOL = 0.01` of the pixels differ by more than `PIXEL_TOL` in a channel;
  - on the WebGPU page after start, assert no console message contains `is not compatible`;
  - assert `window.__mm.treeWind().patched` is true on both pages.
- [ ] **Step 3: Commit and push**, then run in the foreground (GPU browser):
  `PW_GPU_LOCAL_CHECKS=1 python -m pytest tests/test_webgpu_shaders.py -q` and, to prove the WebGL page did not change,
  `PW_GPU_LOCAL_CHECKS=1 python -m pytest tests/test_r1_look.py -q`. Without the GPU browser (CI runner) both skip:
  say so in the PR and list them under "to run by hand".
- [ ] **Step 4: Commit** — `test(render): compare the ported shaders on the WebGL and WebGPU pages (#1377)`.

### Task 8: changelog

**Files:** `CHANGELOG.md`

- [ ] Under `[Unreleased]`, newest first, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`, e.g.
  ``- `YYYY-MM-DD HH:MM` On the **WebGPU page** the **sky**, the horizon, the trees' wind, the tyre stacks and the **mirror** now look as on the normal page.``
- [ ] Commit — `docs(changelog): WebGPU shader port (#1377)`.
