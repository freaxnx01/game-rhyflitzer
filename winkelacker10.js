// #2359: Winkelackerstrasse 10, Sisseln (OSM way 1326045746, built 2021) as box parts in its own frame: two storeys of
// wood-look boards, a projecting white roof slab, a set-back top floor, a concrete east side, solar-panel railings and a
// covered loggia at the south-west corner, open to the road (not to the Hallenbad in the north). Read off the user's photos of 2026-12-20 (swissSURFACE3D 2020 predates the
// house); see docs/superpowers/specs/2026-12-20-winkelacker-wood-house-design.md.
// u runs along the rect's w, v along its d, y up from the base: the ground at the middle of the street (west) front,
// see winkelackerStreetPoint -- the lowest ring ground lies ~1.1 m lower at the back and left the street windows near the ground. Pure: no three.js, no DOM, no
// random calls -- the same house every load.
export const WINKELACKER10 = { id: 1326045746, floor0: 0.6, bodyTop: 6.6, slab: 0.35, overhang: 0.8, atticTop: 9.85, atticSlab: 0.3, top: 10.15 };
export const WINKELACKER_ROLES = ['woodFacade', 'exposedConcrete', 'solarRail', 'plasterWhite', 'blindWindow'];
// the ground floor stands on a 0.6 m plinth, so the 3 m storey grid of the façade tile starts at floor0: the boxes
// reach SINK below the base and SINK + floor0 = 3 m is exactly one tile
const TEXTURED = '#ffffff', WHITE = '#f4f2ee', SINK = 2.4, RAIL = 1.0;
const LOGGIA_S = 5, LOGGIA_E = 4, ATTIC_BACK = 4, ATTIC_SOUTH_END = 1, BALCONY_Y = 3.6;
// windows: separate panels (blinds + sill texture), evenly spread per face, never nearer than END_GAP to a face end
const WIN = { w: 1.8, h: 1.4, sill: 0.9, pitch: 4.5, endGap: 1.0, proud: 0.03 };

export function isWinkelacker10(b) { return !!b && b.id === WINKELACKER10.id; }

// the frame signs: the rect's u axis runs roughly north-south here (rot ~ -100 deg)
const signs = (rot) => ({ n: Math.sin(rot) < 0 ? 1 : -1, e: Math.sin(rot) > 0 ? 1 : -1 });

// the middle of the street (west) front in the frame: game.js stands the house on the ground there
export function winkelackerStreetPoint(rect) {
  const { e } = signs(rect[4]);
  return { u: 0, v: -e * rect[3] / 2 };
}

// window centres along a face of length len: about one per pitch, kept only where the whole window stays endGap clear
export function windowCentres(len) {
  const n = Math.round(len / WIN.pitch), out = [];
  for (let i = 0; i < n; i++) {
    const c = -len / 2 + len * (i + 0.5) / n;
    if (Math.abs(c) + WIN.w / 2 <= len / 2 - WIN.endGap + 1e-9) out.push(c);
  }
  return out;
}

export function winkelToWorld(X, Z, rot, u, v) {
  return { x: X + u * Math.cos(rot) + v * Math.sin(rot), z: Z + u * Math.sin(rot) - v * Math.cos(rot) };
}

// n is the sign of u that points north (-z), e the sign of v that points east (+x). Parts are written in (north, east)
// metres from the centre.
export function winkelackerParts(rect) {
  const [, , w, d, rot] = rect, { n, e } = signs(rot);
  const H = w / 2, Q = d / 2, W = WINKELACKER10;
  const part = (name, a, b, y, la, lb, h, role, c = TEXTURED, dark = 0) => ({ name, u: n * a, v: e * b, y, lu: la, lv: lb, h, role, c, dark });
  const atticN = (H - ATTIC_SOUTH_END) / 2, atticLen = H + ATTIC_SOUTH_END, atticE = ATTIC_BACK / 2, atticW = d - ATTIC_BACK;
  const slabTop = W.bodyTop + W.slab, edge = W.overhang - 0.1, loggiaN = -H + LOGGIA_S / 2;
  return [
    part('bodyMain', LOGGIA_S / 2, 0, -SINK, w - LOGGIA_S, d, W.bodyTop + SINK, 'woodFacade', TEXTURED, 3.1),
    part('bodyCorner', loggiaN, LOGGIA_E / 2, -SINK, LOGGIA_S, d - LOGGIA_E, W.bodyTop + SINK, 'woodFacade', TEXTURED, 3.1),
    part('concreteBody', 0, Q + 0.05, -SINK, w, 0.1, W.bodyTop + SINK, 'exposedConcrete', TEXTURED, 3.1),
    part('roofSlab', 0, 0, W.bodyTop, w + 2 * W.overhang, d + 2 * W.overhang, W.slab, 'plasterWhite', WHITE),
    part('attic', atticN, atticE, slabTop, atticLen, atticW, W.atticTop - slabTop, 'woodFacade'),
    part('concreteAttic', atticN, Q + 0.05, slabTop, atticLen, 0.1, W.atticTop - slabTop, 'exposedConcrete'),
    part('atticRoof', atticN, atticE, W.atticTop, atticLen + 0.6, atticW + 0.6, W.atticSlab, 'plasterWhite', WHITE),
    part('roofRailWest', 0, -Q - edge, slabTop, w + 2 * W.overhang, 0.05, RAIL, 'solarRail'),
    part('roofRailSouth', -H - edge, 0, slabTop, 0.05, d + 2 * W.overhang, RAIL, 'solarRail'),
    part('balcony', loggiaN, -Q + LOGGIA_E / 2, BALCONY_Y, LOGGIA_S, LOGGIA_E, 0.25, 'plasterWhite', WHITE),
    part('balconyRailWest', loggiaN, -Q + 0.05, BALCONY_Y + 0.25, LOGGIA_S, 0.05, RAIL, 'solarRail'),
    part('balconyRailSouth', -H + 0.05, -Q + LOGGIA_E / 2, BALCONY_Y + 0.25, 0.05, LOGGIA_E, RAIL, 'solarRail'),
    part('cornerPost', -H + 0.3, -Q + 0.3, -SINK, 0.25, 0.25, W.bodyTop + SINK, 'plasterWhite', WHITE),   // 15 cm behind the rails' outer faces: flush, the two z-fought
    ...windows(part, H, Q, w, d, slabTop),
  ];
}

// [face, the face line (north for 'N'/'S' faces, east for 'W'), centre along it, length, sill heights]
function windows(part, H, Q, w, d, slabTop) {
  const f0 = WINKELACKER10.floor0 + WIN.sill, f1 = f0 + 3, fa = slabTop + WIN.sill, p = WIN.proud;
  const faces = [
    ['W', -Q - p, LOGGIA_S / 2, w - LOGGIA_S, [f0, f1]],                     // street front, north of the loggia
    ['N', H + p, 0, d, [f0, f1]],
    ['S', -H - p, LOGGIA_E / 2, d - LOGGIA_E, [f0, f1]],                     // behind the loggia's south side
    ['W', -Q + ATTIC_BACK - p, (H - ATTIC_SOUTH_END) / 2, H + ATTIC_SOUTH_END, [fa]],
    ['N', H + p, ATTIC_BACK / 2, d - ATTIC_BACK, [fa]],
    ['S', -ATTIC_SOUTH_END - p, ATTIC_BACK / 2, d - ATTIC_BACK, [fa]],
  ];
  const out = [];
  for (const [face, line, mid, len, sills] of faces) for (const y of sills) for (const c of windowCentres(len)) {
    const name = `window${out.length}`;
    out.push(face === 'W'
      ? part(name, mid + c, line, y, WIN.w, 0.06, WIN.h, 'blindWindow')
      : part(name, line, mid + c, y, 0.06, WIN.w, WIN.h, 'blindWindow'));
  }
  return out;
}
