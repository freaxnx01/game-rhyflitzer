// #2358: the LANDI silo tower by Bahnhof Sisseln (#81) as box parts in its own frame. Proportions measured on
// swissSURFACE3D 2020 (tile 2641-1266, docs/superpowers/specs/2026-12-20-landi-tower-facade-design.md): a north block
// (~53 m) with a taller core, a narrow recessed middle clad in ribbed metal, a south block (~57 m); the loading canopy
// and the windows on the east (Bahnhofstrasse) face, after the Street View reference of July 2022.
// u runs along the long axis (+u south), v across (+v east), y up from the tower base. No lettering (docs/07).
// Fixed layout, no random calls: the same tower every load.
export const SILO_ROLES = ['silo', 'ribMetal', 'rail'];
const CONCRETE = '#f2f0ea', CORE = '#e8e5de', METAL = '#ffffff', DARK = '#2f2d2a', FRAME = '#3a3835';
const SINK = 3;   // m below the base, like the other models: the ground falls ~1 m across the footprint (#89)
const NORTH = 0.435, MIDDLE = 0.2, MIDDLE_DEPTH = 0.55, CORE_W = 6, CORE_FROM = 4, CANOPY_Y = 7, CANOPY_OUT = 7;

export function siloToWorld(X, Z, rot, u, v) {
  return { x: X + u * Math.cos(rot) + v * Math.sin(rot), z: Z + u * Math.sin(rot) - v * Math.cos(rot) };
}

const part = (name, u, v, y, lu, lv, h, role, c, dark = 0) => ({ name, u, v, y, lu, lv, h, role, c, dark });
const block = (name, u0, u1, lv, top, role, c) => part(name, (u0 + u1) / 2, 0, -SINK, u1 - u0, lv, top + SINK, role, c, 4.5);

export function siloTowerParts(w, d, h) {
  const n0 = -w / 2, n1 = n0 + NORTH * w, m1 = n1 + MIDDLE * w, s1 = w / 2, uN = (n0 + n1) / 2;
  const core = block('core', n0 + CORE_FROM, n1, CORE_W, h, 'silo', CORE);
  return [
    block('northBlock', n0, n1, d, h - 3, 'silo', CONCRETE),
    core,
    part('roofHouse', core.u, 0, h, 4, 3, 2, 'silo', CORE),
    block('middle', n1, m1, MIDDLE_DEPTH * d, h, 'ribMetal', METAL),
    block('southBlock', m1, s1, d, h + 1, 'silo', CONCRETE),
    part('canopyDeck', uN, d / 2 + CANOPY_OUT / 2, CANOPY_Y, n1 - n0, CANOPY_OUT, 0.4, 'ribMetal', METAL),
    part('canopyBeam', uN, d / 2 + CANOPY_OUT - 0.1, CANOPY_Y - 0.5, n1 - n0, 0.2, 0.5, 'rail', FRAME),
    part('platform', m1 + 3.5, d / 2 + 1.1, 4.5, 6, 2.2, 0.3, 'silo', CONCRETE),
    part('platformRail', m1 + 3.5, d / 2 + 2.15, 5.8, 6, 0.06, 0.06, 'rail', FRAME),
    ...roofRailing((m1 + s1) / 2, s1 - m1, d, h + 1),
    ...northWindows(uN, d),
  ];
}

function roofRailing(u, len, d, top) {
  const out = [
    part('railingN', u - len / 2 + 0.1, 0, top + 1.05, 0.06, d, 0.06, 'rail', FRAME),
    part('railingS', u + len / 2 - 0.1, 0, top + 1.05, 0.06, d, 0.06, 'rail', FRAME),
    part('railingE', u, d / 2 - 0.1, top + 1.05, len, 0.06, 0.06, 'rail', FRAME),
    part('railingW', u, -d / 2 + 0.1, top + 1.05, len, 0.06, 0.06, 'rail', FRAME),
  ];
  for (let i = 0; i <= 6; i++) {
    const at = u - len / 2 + 0.1 + i * (len - 0.2) / 6;
    out.push(part(`railingPostE${i}`, at, d / 2 - 0.1, top, 0.06, 0.06, 1.1, 'rail', FRAME));
    out.push(part(`railingPostW${i}`, at, -d / 2 + 0.1, top, 0.06, 0.06, 1.1, 'rail', FRAME));
  }
  return out;
}

// [face (+1 east, -1 west), sill height m, u offsets from the north block's centre, width, height]
const WINDOWS = [
  [1, 26, [-1.5, 0.5], 1.4, 0.7], [1, 34, [-3, -1, 1, 3], 1.4, 0.7], [1, 44, [-2, 0, 2], 1.4, 0.7],
  [-1, 30, [-2, 0], 1.4, 0.7], [-1, 40, [-1, 1, 3], 1.4, 0.7],
  [1, 1.0, [-5, -2, 2.5, 5], 2.0, 1.4], [1, 4.0, [-5, -2, 2.5, 5], 2.0, 1.4],   // under the canopy: two storeys
];

function northWindows(uN, d) {
  const out = [];
  for (const [s, y, us, ww, wh] of WINDOWS) for (const du of us) out.push(part(`window${out.length}`, uN + du, s * (d / 2 + 0.03), y, ww, 0.06, wh, 'rail', DARK));
  out.push(part('door', uN + 0.4, d / 2 + 0.03, 0, 1.2, 0.06, 2.4, 'rail', FRAME));
  return out;
}
