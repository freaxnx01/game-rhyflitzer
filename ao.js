// #1366: baked ambient occlusion -- pure math, no three.js. wallShade/wallRows/wallColumns drive the wall vertex
// colours (game.js), concaveCorners/stripOuter the contact strip. The constants are the look; AO_ROLES is the gate:
// only roles Smooth draws without vertex colours may carry a shade below 1, so Smooth cannot see the AO.
export const AO = Object.freeze({ foot: 0.28, footH: 1.0, eave: 0.15, eaveH: 0.6, corner: 0.15, cornerW: 1.0,
  ground: 0.35, stripW: 1.5, stripStep: 4, stripLift: 0.03 });
export const AO_ROLES = new Set(['wall', 'wallDoor', 'plaster', 'hall', 'hallBand', 'rowHouse', 'bodenacker', 'bodenackerLoggia']);

// the product of the three zones: 1-foot at/below the ground, linear back to 1 at ground+footH; 1-eave at the eave,
// linear from eave-eaveH (eave null: no eave term); x (1-corner) on a concave corner column. Else exactly 1.
export function wallShade(y, ground, eave, corner) {
  const foot = y <= ground ? 1 - AO.foot : y >= ground + AO.footH ? 1 : 1 - AO.foot * (1 - (y - ground) / AO.footH);
  const ev = eave == null || y <= eave - AO.eaveH ? 1 : y >= eave ? 1 - AO.eave : 1 - AO.eave * (1 - (eave - y) / AO.eaveH);
  return foot * ev * (corner ? 1 - AO.corner : 1);
}

// the band cuts of one wall column: [bottom, ground, ground+footH, eave-eaveH, top] clamped into the wall and made
// non-decreasing. Fixed length, so a storey far from ground and eave collapses to [y0, y0, y0, y1, y1]: one band.
// The cuts round to the nanometre, so the emitted geometry carries no 6.4-0.6 floating-point dust.
export function wallRows(y0, y1, ground, eave) {
  const cut = (v) => clamp(Math.round(clamp(v, y0, y1) * 1e9) / 1e9, y0, y1);
  const r = [y0, cut(ground), cut(ground + AO.footH), cut(eave == null ? y1 : eave - AO.eaveH), y1];
  for (let i = 1; i < r.length; i++) r[i] = Math.max(r[i], r[i - 1]);
  return r;
}

// the column cuts of one wall: a column AO.cornerW in from each concave end, so the corner shade fades within 1 m
// instead of stretching to mid-wall. No inner column where the two would meet.
export function wallColumns(len, concaveA, concaveB) {
  if (len <= 2 * AO.cornerW) return [0, len];
  const out = [0];
  if (concaveA) out.push(AO.cornerW);
  if (concaveB) out.push(len - AO.cornerW);
  out.push(len);
  return out;
}

// concave vertices of a footprint ring, any winding: the turn against the ring's own direction. extrudeFootprint
// feeds the ring after its winding fix, so the flags line up with its edges (flag i = the start vertex of edge i).
export function concaveCorners(ring) {
  const n = ring.length, out = new Array(n).fill(false);
  let area = 0;
  for (let i = 0; i < n; i++) { const [x0, z0] = ring[i], [x1, z1] = ring[(i + 1) % n]; area += x0 * z1 - x1 * z0; }
  for (let i = 0; i < n; i++) {
    const [px, pz] = ring[(i + n - 1) % n], [x, z] = ring[i], [qx, qz] = ring[(i + 1) % n];
    const cross = (x - px) * (qz - z) - (z - pz) * (qx - x);
    out[i] = area > 0 ? cross < 0 : cross > 0;
  }
  return out;
}

// the ring offset width outward, mitered at the corners and clamped to 2*width so an acute spike cannot shoot off.
export function stripOuter(ring, width) {
  const n = ring.length, out = [];
  let area = 0;
  for (let i = 0; i < n; i++) { const [x0, z0] = ring[i], [x1, z1] = ring[(i + 1) % n]; area += x0 * z1 - x1 * z0; }
  const sgn = area > 0 ? 1 : -1;
  const outNormal = (a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1; return [sgn * dz / L, -sgn * dx / L]; };
  for (let i = 0; i < n; i++) {
    const p = ring[(i + n - 1) % n], v = ring[i], q = ring[(i + 1) % n];
    const n1 = outNormal(p, v), n2 = outNormal(v, q);
    const d = 1 + n1[0] * n2[0] + n1[1] * n2[1];
    const m = d < 1e-6 ? n1 : [(n1[0] + n2[0]) / d, (n1[1] + n2[1]) / d];
    let ox = m[0] * width, oz = m[1] * width;
    const L = Math.hypot(ox, oz), cap = 2 * width;
    if (L > cap) { ox *= cap / L; oz *= cap / L; }
    out.push([v[0] + ox, v[1] + oz]);
  }
  return out;
}

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
