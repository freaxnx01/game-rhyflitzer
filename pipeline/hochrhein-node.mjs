// #2211: the terrain stage (hochrhein-load.js + hochrhein-world.js + hochrhein-patchprep.js) in plain Node, from the
// published data files -- the base the step 2b bake (#2215) and its drift test build on.
// #2239: `baked`/`roads` extend it to the road stage (hochrhein-roadbuild.js), for the road bake part of the pipeline.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadHochrheinData } from '../hochrhein-load.js';
import { createHochrheinWorld } from '../hochrhein-world.js';
import { makeHide, prepareTerrainInputs, runTerrainPatches } from '../hochrhein-patchprep.js';
import { makeRoadBuild } from '../hochrhein-roadbuild.js';
import { decodeMmh2 } from '../mmh2.js';
import { bakeKey, decodeTerrainBake } from '../terrainbake.js';
import { REGIONS } from '../regions.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

// same as game.js:269/544 -- pure helpers, not worth importing for two lines
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function segDist(px, pz, ax, az, bx, bz) { const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz; const t = clamp(((px - ax) * dx + (pz - az) * dz) / L2, 0, 1); return Math.hypot(px - ax - dx * t, pz - az - dz * t); }

async function nodeFetch(url) {
  const path = ROOT + url.replace(/^\.\//, '');
  let buf;
  try { buf = readFileSync(path); } catch (e) { return { ok: false }; }
  return { ok: true, json: async () => JSON.parse(buf.toString('utf8')), arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) };
}

/**
 * The whole `terrain` stage, in Node, for one region, optionally extended to the road stage.
 * @param {object} opts
 * @param {number} [opts.fitN]  #2146: the terrain's fit lattice density, 4 (full) or 2 (light)
 * @param {boolean} [opts.baked]  #2239: decode the committed terrain bake for this fitN instead of a live build
 * @param {boolean} [opts.roads]  #2239: also build the road surfaces and seat the decks (hochrhein-roadbuild.js)
 * @param {function} [opts.heightsFor]  #2240 (A2): passed straight through to buildRoadSurfaces -- the pipeline
 *   bake's own second pass (bake_roads.mjs), rebuilding ROAD_SURF from the just-quantised ribbon heights so marks/
 *   discs are baked against what the browser will decode, not the live build's raw heights
 * @param {object} [opts.fine]  #2200: passed straight through to prepareTerrainInputs -- the fine bake's get/record hooks
 * @returns {Promise<object>} `{ HDATA, HW, HIDE, PREP, PATCHES, RB, ROAD_SURF }`
 */
export async function loadHochrheinNode({ fitN, baked = false, roads = false, heightsFor = null, fine = null } = {}) {
  const HDATA = await loadHochrheinData({
    search: '', href: 'http://localhost/', regions: REGIONS,
    idbGet: async () => null, parseMmh: (b) => decodeMmh2(new Uint8Array(b)), fetch: nodeFetch,
  });
  const { region: REGION, real: REAL, layout: L } = HDATA;
  let HIDE = null;   // the hideout() hook below reads this by reference, same as game.js's HW
  // the stub hooks of tests/hochrhein-world.test.mjs -- the chain never queries them (no groundH/roadTopH/onBridge
  // call in the moved terrain-patch code, checked for #2211)
  const hooks = { eraOn: () => false, futureOn: () => false, futureDecks: () => [], pontoonDecks: () => [],
    hideout: () => HIDE, ramp: () => null,
    handRiver: () => ({ hw: 100, pts: [[-1000, 0], [1000, 0]] }), handBridges: () => [], scale: 2.54 };
  const HW = createHochrheinWorld(HDATA, hooks, { fitN });
  const meshH = HW.terrain.meshH;
  const NO_PROFILE = !REAL;
  HIDE = makeHide({ L, REAL, REGION, meshH, found: false });   // found (localStorage) is never read by the patch code (terrainpatch.js reads only HIDE.cuts)
  const ROADS = L ? L.roads : [];
  const PREP = prepareTerrainInputs({ HW, L, REAL, ROADS, NO_PROFILE, HIDE, clamp, segDist, fine });
  let BAKED = null;
  if (baked) {   // #2239: as game.js's own bake load -- a key mismatch is a stale bake, never silently rebuilt live
    const profile = fitN === 4 ? 'full' : 'light';
    const decoded = decodeTerrainBake(new Uint8Array(readFileSync(ROOT + `data/bake_hochrhein_${profile}_terrain.bin`)));
    const key = bakeKey({ worldHash: HDATA.worldHash, terrainHash: HDATA.terrainHash, fitN });
    if (decoded.header.key !== key) throw new Error(`terrain bake key mismatch (bake ${decoded.header.key}, expected ${key})`);
    BAKED = decoded;
  }
  const PATCHES = runTerrainPatches(PREP, BAKED);
  let RB = null, ROAD_SURF = null;
  if (roads) {
    RB = makeRoadBuild({ HW, PREP, L, NO_PROFILE, REAL, segDist });
    ROAD_SURF = RB.buildRoadSurfaces(L.roads, () => {}, heightsFor);
    RB.seatDecks();
  }
  return { HDATA, HW, HIDE, PREP, PATCHES, RB, ROAD_SURF };
}

// #2239: three's RingGeometry(0, r, seg, 3) layout after disc()'s rotate/translate, for Node height sampling only
export function ringXZ(x, z, r, seg = 14) {
  const pts = [];
  for (let j = 0; j <= 3; j++) { const rho = j * r / 3; for (let i = 0; i <= seg; i++) { const a = i / seg * 2 * Math.PI; pts.push([x + rho * Math.cos(a), z - rho * Math.sin(a)]); } }
  return pts;
}
