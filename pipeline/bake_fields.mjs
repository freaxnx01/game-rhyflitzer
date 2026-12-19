#!/usr/bin/env node
// #2212: bakes the light-profile field ground (today's fields and the 1952 eraFields) into
// data/bake_hochrhein_light_fields.bin (FPB1) -- the browser's fieldMeshes loads the baked height per point instead
// of running meshLift live, falling back per parcel on a point-count mismatch (A4) or as a whole if the file is
// missing, stale or undecodable (G5). `--check` re-bakes in memory and compares against the committed file instead
// of overwriting it, for CI's drift check (tests/fieldbake-drift.test.mjs). Light only (A5/C7): the full profile
// refines fields live and is never baked.
import { writeFileSync, readFileSync, existsSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { loadHochrheinNode } from './hochrhein-node.mjs';
import { profileSettings } from '../gfxprofile.js';
import { bakeKey } from '../terrainbake.js';
import { encodeFieldBake, decodeFieldBake } from '../fieldbake.js';
import { fieldTopology, liftField } from '../fielddrape.js';
import { triangulateRing } from '../triangulate.js';
import { depotFieldRect } from '../depot.js';
import { FIELD_KINDS } from '../world.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const RERUN = 're-run node pipeline/bake_fields.mjs';
const BUDGET = 5_000_000;   // transferred (gzip) bytes, light terrain + fields together (G4/C7)

export function fileFor() { return ROOT + 'data/bake_hochrhein_light_fields.bin'; }

function centroid(ring) { let cx = 0, cz = 0; for (const [x, z] of ring) { cx += x; cz += z; } return [cx / ring.length, cz / ring.length]; }

// one list's records (today's fields or the 1952 eraFields): the topology + live lift for every parcel FIELD_KINDS
// recognises, exactly as the browser's fieldMeshes would drape it (C3)
function bakeList(list, fields, terrainH, depotRect) {
  const records = []; let points = 0, triangles = 0;
  fields.forEach((f, index) => {
    if (!FIELD_KINDS[f.kind]) return;
    const topo = fieldTopology(f, { triangulate: triangulateRing, depotRect }); if (!topo) return;
    const { pts, tris } = topo;
    const y = liftField(pts, tris, terrainH);
    const [cx, cz] = centroid(f.ring);
    records.push({ list, index, cx, cz, y, pts, tris });
    points += pts.length; triangles += tris.length;
  });
  return { records, points, triangles };
}

export async function bakeFields() {
  const { fitN, fieldRefine } = profileSettings('light');
  if (fieldRefine) throw new Error('bake_fields: the light profile refines fields live -- nothing to bake');
  const t0 = performance.now();
  const { HDATA, HW } = await loadHochrheinNode({ fitN });
  const L = HDATA.layout;
  const terrainKey = bakeKey({ worldHash: HDATA.worldHash, terrainHash: HDATA.terrainHash, fitN });
  const terrainH = HW.terrain.terrainH, depotRect = depotFieldRect();
  const today = bakeList(0, L.fields, terrainH, depotRect);
  const era = bakeList(1, L.eraFields || [], terrainH, depotRect);
  const ms = performance.now() - t0;
  const encoded = encodeFieldBake({ terrainKey, profile: 'light', records: [...today.records, ...era.records] });
  return { terrainKey, encoded, ms,
    parcels: { fields: today.records.length, eraFields: era.records.length },
    points: today.points + era.points, triangles: today.triangles + era.triangles };
}

const within = (a, b, eps) => a.length === b.length && Array.from(a).every((v, i) => Math.abs(v - b[i]) <= eps);
const same = (a, b) => a.length === b.length && Array.from(a).every((v, i) => v === b[i]);

// compares the just-baked, in-memory encoding against the committed file: same terrain key, same record set, every
// height within 0.01 m and the topology (pts/tris) identical -- a difference means the committed file is stale
// against the current inputs or field code. The topology check matters as much as the height one (#2285 A1): the
// browser's baked path trusts the committed pts/tris without recomputing them, so a stale topology would otherwise
// ship silently as long as its point count happens to still match (the runtime fallback only checks the count).
export function checkFields({ terrainKey, encoded }, path = fileFor()) {
  if (!existsSync(path)) { console.error(`${path} is missing -- ${RERUN}`); return false; }
  const committed = decodeFieldBake(new Uint8Array(readFileSync(path)));
  const fresh = decodeFieldBake(encoded);
  if (committed.header.terrainKey !== terrainKey) { console.error(`field bake is stale (committed key ${committed.header.terrainKey}, live ${terrainKey}) -- ${RERUN}`); return false; }
  for (let list = 0; list < 2; list++) {
    const c = committed.lists[list], f = fresh.lists[list];
    if (c.size !== f.size || [...f.keys()].some((k) => !c.has(k))) { console.error(`field bake is stale (list ${list} index set differs) -- ${RERUN}`); return false; }
    for (const [k, rec] of f) {
      const cr = c.get(k);
      if (!within(rec.y, cr.y, 0.01)) { console.error(`field bake is stale (list ${list} index ${k} differs by more than 0.01 m) -- ${RERUN}`); return false; }
      if (!within(rec.pts, cr.pts, 1e-3) || !same(rec.tris, cr.tris)) { console.error(`field bake is stale (list ${list} index ${k} topology differs) -- ${RERUN}`); return false; }
    }
  }
  console.log(`fields: matches the committed bake (key ${terrainKey})`);
  return true;
}

async function main(check) {
  const baked = await bakeFields();
  const fieldsGz = gzipSync(baked.encoded).byteLength, mb = baked.encoded.byteLength / 1e6, gz = fieldsGz / 1e6;
  console.log(`light: parcels=${baked.parcels.fields}+${baked.parcels.eraFields} points=${baked.points} triangles=${baked.triangles} bytes=${baked.encoded.byteLength} (${mb.toFixed(2)}MB raw, ${gz.toFixed(2)}MB gzip) node=${baked.ms.toFixed(0)}ms key=${baked.terrainKey}`);

  const terrainPath = ROOT + 'data/bake_hochrhein_light_terrain.bin';
  const terrainBytes = existsSync(terrainPath) ? statSync(terrainPath).size : 0;
  const terrainGz = terrainBytes ? gzipSync(readFileSync(terrainPath)).byteLength : 0;
  const totalRawMb = (terrainBytes + baked.encoded.byteLength) / 1e6, totalGzMb = (terrainGz + fieldsGz) / 1e6;
  console.log(`light total (terrain + fields): ${totalRawMb.toFixed(2)}MB raw, ${totalGzMb.toFixed(2)}MB gzip transferred (budget ${(BUDGET / 1e6).toFixed(0)}MB)`);
  if (terrainGz + fieldsGz > BUDGET) { console.error(`light terrain + fields exceed the ${(BUDGET / 1e6).toFixed(0)}MB transferred budget`); process.exitCode = 1; return; }

  if (check) { if (!checkFields(baked)) process.exitCode = 1; }
  else writeFileSync(fileFor(), baked.encoded);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main(process.argv.includes('--check'));
