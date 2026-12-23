// #1803: the world fingerprint's pure parts -- where window.__mm.worldProbe asks, how its answers and the geometry digest
// are written down. Pure: no three.js, no DOM (node --test imports this). game.js feeds it the world's query functions.

// n x n cell centres over the terrain grid (x0 .. x0 + GW, z0 .. z0 + GD), row by row from the north-west corner
export function probeGrid(grid, n = 32) {
  const pts = [], dx = grid.GW / n, dz = grid.GD / n;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) pts.push([grid.x0 + (i + 0.5) * dx, grid.z0 + (j + 0.5) * dz]);
  return pts;
}

// the heights a point is asked at: no y (placement), just above the ground, below it (a car under a deck), the sky
export function probeYs(terrain) {
  return [undefined, terrain + 0.5, terrain - 3, 1e4];
}

// one answer as JSON keeps it: numbers to 1e-6 (no -0), infinities and NaN as strings, undefined as null, arrays element-wise
export function probeValue(v) {
  if (Array.isArray(v)) return v.map(probeValue);
  if (v === undefined || v === null) return null;
  if (typeof v !== 'number') return v;
  if (Number.isNaN(v)) return 'nan';
  if (v === Infinity) return 'inf';
  if (v === -Infinity) return '-inf';
  return Math.round(v * 1e6) / 1e6 + 0;
}

export function probeRow(fields) {
  return Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, probeValue(v)]));
}

// an onBridge hit as [kind, index in its list, t]: kind osm / osm-fill (an abutment's fill) / hand / future / pontoon
export function bridgeRef(hit, lists) {
  if (!hit) return null;
  const kind = hit.future ? 'future' : hit.pontoon ? 'pontoon' : hit.osm ? (hit.fill ? 'osm-fill' : 'osm') : 'hand';
  const list = kind === 'osm-fill' ? lists.osm : lists[kind] || [];
  return [kind, list.indexOf(hit.b), probeValue(hit.t)];
}

// x, y, z summed over count items of a flat array, stride floats apart (itemSize, or the interleaved stride); z is 0 for 2D
export function positionSums(array, stride, count, offset = 0, size = Math.min(stride, 3)) {
  let sx = 0, sy = 0, sz = 0;
  for (let i = 0, k = offset; i < count; i++, k += stride) { sx += array[k]; sy += array[k + 1]; if (size > 2) sz += array[k + 2]; }
  return [sx, sy, sz];
}

export function arraySum(array) {
  let s = 0;
  for (let i = 0; i < array.length; i++) s += array[i];
  return s;
}

const milli =(v) => Math.round(v * 1e3) / 1e3 + 0;

// [count, sx, sy, sz] to 1e-3; an InstancedMesh adds the sum of its instance matrices as a fifth value
export function digestEntry(count, sums, instanceSum) {
  const entry = [count, ...sums.map(milli)];
  if (instanceSum !== undefined) entry.push(milli(instanceSum));
  return entry;
}

// folds a mesh's (count, sums, instanceSum) into a running total, raw -- before digestEntry's milli rounding; a stage-2
// role mesh adds into its stage-1 twin's total this way, so the two-mesh build digests the same as a one-mesh build (#2338)
export function digestAdd(acc, count, sums, instanceSum) {
  if (!acc) return { count, sums: [...sums], inst: instanceSum };
  return { count: acc.count + count, sums: acc.sums.map((s, i) => s + sums[i]), inst: acc.inst === undefined && instanceSum === undefined ? undefined : (acc.inst || 0) + (instanceSum || 0) };
}

export function digestOf(acc) {
  return digestEntry(acc.count, acc.sums, acc.inst);
}

export function digestLabel(object) {
  const m = object.material, mat = Array.isArray(m) ? m.map((x) => x.name).join('|') : m ? m.name : '';
  return `${object.type}:${object.name || mat || ''}`;
}

// The labels from below the scene down to the object, plus how many objects came before it on the same path. Not the
// traverse index: the glTF cars and landmarks join the scene whenever their download finishes, and a global index would
// renumber everything after them (#1836). #2200: a light tile group (userData.lightTile) only bundles objects for drawing and
// is left out of the path, so light keys them as before.
export function digestKey(seen, object) {
  const labels = [];
  for (let o = object; o && o.parent; o = o.parent) if (!(o.userData && o.userData.lightTile)) labels.unshift(digestLabel(o));
  const path = labels.join('/'), n = seen.get(path) || 0;
  seen.set(path, n + 1);
  return `${path}#${n}`;
}
