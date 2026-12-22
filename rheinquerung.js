// #1686: the two planned Rhine crossings of the future mode „Sisslerfeld morgen" (phase 2 of #582) -- pure rules and
// geometry (no DOM, no three.js), unit-tested with `node --test tests/*.test.mjs`. Frame as the car: x east, z south, metres.
//
// Sources: Kanton Aargau / Metron, „Gesamtheitliche Betrachtung eines ÖV-Systems in Hochlage Sisslerfeld", 20.05.2026
// (the cable car's source) -- section 2.2 names both crossings, and Abbildung 4, the „Zielbild Mobilität" of the
// Regionaler Sachplan Sisslerfeld 2024, draws them. The GVK Raum Frick-Stein-Laufenburg went into the authority
// consultation (press release 09.11.2026) but its documents are not published, so no alignment is available from it.
// THE POSITIONS BELOW ARE THEREFORE APPROXIMATE, read off a schematic map -- the boards in the game and the About
// credits say so. Do not present them as a published alignment.
//
// A deck has the pontoon deck shape (a, b, len, ux, uz, hw, deckH, hNear, hFar, rampNear, rampFar, nBays, built),
// so pontoonHit / pontoonSurfaceAt (pontoon.js) drive it unchanged -- no second set of surface maths.

export const CROSSING_CFG = { maxGrade: 0.06, minRamp: 6, pierStep: 45, wallStep: 20, treeClear: 4, fieldClear: 1, bay: 6, endClear: 10,
  shellStep: 5, girderOver: 0.7, girderDepth: 1.3, parapetH: 1.0, parapetT: 0.4 };

export const CROSSINGS = [
  // A -- Rheinübergang Sisseln: the road bridge reserved in the cantonal Richtplan (Nr. 66, Vororientierung), drivable.
  // North from the Sisseln Hauptstrasse at the west edge of the village to the Schaffhauser Straße on the German bank.
  { id: 'sisseln', busOnly: false, hw: 4.5, clear: 8, board: 'crossingBoardA', boardAt: [25, 10],
    approaches: [[[1360, -152], [1352, -300]], [[1352, -700], [1356, -873]]],
    a: [1352, -300], b: [1352, -700] },
  // B -- Rheinquerung Stein–Bad Säckingen: „Kommunale Erschliessung ohne MIV" in the same Zielbild, signed for bus,
  // bikes and pedestrians only. The car can still take it as a forbidden shortcut, like the Holzbrücke.
  // #1740: signAt = [metres in from each end, metres out past the kerb] for the decorative no-car sign
  { id: 'stein', busOnly: true, hw: 3.5, clear: 6, board: 'crossingBoardB', boardAt: [20, 9], signAt: [4, 1.5],
    approaches: [[[-842, -312], [-858, -480]]],
    a: [-858, -480], b: [-904, -808] },
];

const segDist = (px, pz, ax, az, bx, bz) => {
  const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz;
  const t = L2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / L2)) : 0;
  return Math.hypot(px - ax - dx * t, pz - az - dz * t);
};

// the crossing as one chain in driving order: south approach, deck, north approach (where there is one)
export function crossingChain(c) { return [c.approaches[0], [c.a, c.b], ...c.approaches.slice(1)]; }

// the deck over the water: flat at deckH between the two ramps, which meet the terrain the ends read.
// env = { ground(x, z), water(x, z) -> level or null }. No water below (a bank-to-bank span): the lower bank carries the clearance.
export function crossingDeck(c, env, cfg = CROSSING_CFG) {
  const [ax, az] = c.a, [bx, bz] = c.b, len = Math.hypot(bx - ax, bz - az);
  const ux = (bx - ax) / len, uz = (bz - az) / len;
  const hNear = env.ground(ax, az), hFar = env.ground(bx, bz);
  const wl = env.water(ax + ux * len / 2, az + uz * len / 2) ?? Math.min(hNear, hFar);
  const deckH = Math.max(hNear, hFar, wl + c.clear);
  const ramp = (h) => Math.max(cfg.minRamp, (deckH - h) / cfg.maxGrade);
  let rampNear = ramp(hNear), rampFar = ramp(hFar);
  const sum = rampNear + rampFar;
  if (sum > len) { rampNear *= len / sum; rampFar *= len / sum; }   // a short span gets a steeper deck rather than a gap
  return { id: c.id, a: [ax, az], b: [bx, bz], len, ux, uz, hw: c.hw, deckH, hNear, hFar, rampNear, rampFar, nBays: Math.ceil(len / cfg.bay), built: 1, dir: 0 };
}

// within hw + pad of the deck line or of any approach: where the crossing's own trees and forest-edge walls give way
// #2200: the chain's points and box are kept per crossing; a point further than reach (+1e-6) off the box is off every
// segment, so the trees and houses that ask ~40 000 times mostly stop there
const CHAIN_BOX = new WeakMap();
function chainBox(c) {
  let e = CHAIN_BOX.get(c); if (e) return e;
  const lines = crossingChain(c); let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const line of lines) for (const [px, pz] of line) { if (px < x0) x0 = px; if (px > x1) x1 = px; if (pz < z0) z0 = pz; if (pz > z1) z1 = pz; }
  e = { lines, box: [x0, z0, x1, z1] }; CHAIN_BOX.set(c, e); return e;
}
export function crossingCorridor(c, x, z, pad = 0) {
  const reach = c.hw + pad, { lines, box } = chainBox(c), m = reach + 1e-6;
  if (x < box[0] - m || x > box[2] + m || z < box[1] - m || z > box[3] + m) return false;
  for (const line of lines) for (let i = 0; i < line.length - 1; i++) {
    const a = line[i], b = line[i + 1];
    if (segDist(x, z, a[0], a[1], b[0], b[1]) <= reach) return true;
  }
  return false;
}

// #2111: where the field parcels give way to a crossing in the future: every approach segment and endClear m of the
// deck at each end (further out the deck is >= 0.6 m up, over any parcel), hw + fieldClear wide -- the pipeline keeps
// parcels 1 m off every real road, and these roads are not in the world file. Each band runs fieldClear past both of
// its ends, so a slight bend between two of them leaves no wedge.
export function crossingFieldBands(c, cfg = CROSSING_CFG) {
  const len = Math.hypot(c.b[0] - c.a[0], c.b[1] - c.a[1]), ux = (c.b[0] - c.a[0]) / len, uz = (c.b[1] - c.a[1]) / len;
  const at = (t) => [c.a[0] + ux * t, c.a[1] + uz * t];
  const lines = [...c.approaches, [c.a, at(Math.min(len, cfg.endClear))], [at(Math.max(0, len - cfg.endClear)), c.b]];
  const out = [];
  for (const line of lines) for (let i = 0; i < line.length - 1; i++) {
    const [ax, az] = line[i], [bx, bz] = line[i + 1], l = Math.hypot(bx - ax, bz - az), vx = (bx - ax) / l, vz = (bz - az) / l, e = cfg.fieldClear;
    out.push({ a: [ax - vx * e, az - vz * e], b: [bx + vx * e, bz + vz * e], hw: c.hw + cfg.fieldClear });
  }
  return out;
}

// #1754: a building whose footprint the lane touches is cleared for the crossing, exactly as a tree is. #1738 put every
// building of Stein and the Bad Säckingen Kernstadt into the world, a row of them straight across crossing B's approach,
// which walled the new road off: the car could not reach the deck. rect = [x, z, w, d, rot], as a world building's.
// Sampled at the footprint's centre, corners and edge midpoints, so a long building reaching the lane with one end goes too.
const RECT_SAMPLES = [[0, 0], [-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5], [0, -0.5], [0, 0.5], [-0.5, 0], [0.5, 0]];
export function crossingClearsRect(c, rect, pad = CROSSING_CFG.treeClear) {
  const [x, z, w, d, rot] = rect, { box } = chainBox(c), m = c.hw + pad + Math.hypot(w, d) / 2 + 1e-6;
  if (x < box[0] - m || x > box[2] + m || z < box[1] - m || z > box[3] + m) return false;   // #2200: every sample is within the half diagonal of the centre
  const cs = Math.cos(rot), sn = Math.sin(rot);
  return RECT_SAMPLES.some(([u, v]) => {
    const ox = u * w, oz = v * d;
    return crossingCorridor(c, x + ox * cs - oz * sn, z + ox * sn + oz * cs, pad);
  });
}

// the board beside the south approach, boardAt = [metres along the approach, metres out to its right]: rot is the
// heading its long side runs at, so the face (futureBoard turns it by PI/2 - rot) looks back across the approach
export function crossingBoard(c) {
  const [[ax, az], [bx, bz]] = c.approaches[0], [along, out] = c.boardAt;
  const len = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / len, uz = (bz - az) / len;
  return { x: ax + ux * along - uz * out, z: az + uz * along + ux * out, rot: Math.atan2(uz, ux) - Math.PI / 2 };
}

// #1740: the decorative no-car sign at each end of a bus/bike-only crossing, signAt = [metres in from the end along the
// line, metres out past the kerb]. It stands on the driver's right and its face looks back at the traffic driving onto
// the crossing, so rot is that face's direction (cos rot, sin rot) -- roadSign's convention. Right of (vx, vz) is (-vz, vx).
export function crossingSigns(c) {
  if (!c.busOnly || !c.signAt) return [];
  const [inset, out] = c.signAt, side = c.hw + out;
  const [[sx, sz], [tx, tz]] = c.approaches[0], sl = Math.hypot(tx - sx, tz - sz);
  const u0x = (tx - sx) / sl, u0z = (tz - sz) / sl;                // the south approach's heading, towards the deck
  const len = Math.hypot(c.b[0] - c.a[0], c.b[1] - c.a[1]), ux = (c.b[0] - c.a[0]) / len, uz = (c.b[1] - c.a[1]) / len;
  return [
    { x: sx + u0x * inset - u0z * side, z: sz + u0z * inset + u0x * side, rot: Math.atan2(-u0z, -u0x) },
    { x: c.b[0] + ux * inset + uz * side, z: c.b[1] + uz * inset - ux * side, rot: Math.atan2(uz, ux) },
  ];
}

// where the piers stand: every pierStep along the deck, never within endClear of an end (the ramps sit on the banks there)
export function pierStations(d, cfg = CROSSING_CFG) {
  const out = [];
  for (let t = cfg.pierStep; t < d.len; t += cfg.pierStep) if (t >= cfg.endClear && t <= d.len - cfg.endClear) out.push(t);
  return out;
}

// #1754: the solid deck shell. The deck used to be flat, up-facing strips (game.js `strip`), so from the bank below only
// culled back faces were in view and from the side the strips were edge-on: the bridge showed as a row of piers in the
// river. These three closed prisms -- a box girder under the carriageway and the two parapets as upright walls -- give it
// side faces, an underside and end caps. Pure geometry: the deck surface comes in as hAt(t), nothing here knows pontoon.js.
const sub3 = (p, q) => [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
const cross3 = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
const dot3 = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];

// one flat quad A-B-C-D as two triangles, wound CCW seen from outside. The normal comes from the quad's own edges and is
// turned away from `inside`, the prism's centre line, so a face on a 6 % ramp tilts with it instead of being hard-coded.
function shellQuad(out, A, B, C, D, inside) {
  const n = cross3(sub3(B, A), sub3(D, A)), len = Math.hypot(...n);
  if (len < 1e-12) return;                                        // a collapsed face has nothing to draw
  const k = dot3(n, sub3(A, inside)) >= 0 ? 1 / len : -1 / len, u = [n[0] * k, n[1] * k, n[2] * k];
  for (const p of (k > 0 ? [A, B, C, A, C, D] : [A, D, C, A, C, B])) { out.pos.push(...p); out.nrm.push(...u); }
}

// a closed prism of rectangular cross-section swept along the deck: the four quads between every pair of stations, plus an
// end cap at each end. `corners` runs round the cross-section as [lateral, height above the deck surface].
function shellPrism(d, hAt, stations, corners, out) {
  const at = (t, [l, v]) => [d.a[0] + d.ux * t - d.uz * l, hAt(t) + v, d.a[1] + d.uz * t + d.ux * l];
  const mid = [corners.reduce((s, c) => s + c[0], 0) / corners.length, corners.reduce((s, c) => s + c[1], 0) / corners.length];
  for (let i = 1; i < stations.length; i++) {
    const t0 = stations[i - 1], t1 = stations[i], inside = at((t0 + t1) / 2, mid);
    for (let k = 0; k < corners.length; k++) {
      const c0 = corners[k], c1 = corners[(k + 1) % corners.length];
      shellQuad(out, at(t0, c0), at(t1, c0), at(t1, c1), at(t0, c1), inside);
    }
  }
  // the cap's own plane holds the centre at its station, so the reference point is the centre one station further in
  for (const [t, inner] of [[stations[0], stations[1]], [stations.at(-1), stations.at(-2)]]) {
    shellQuad(out, ...corners.map((c) => at(t, c)), at(inner, mid));
  }
}

// where the shell is sampled: every shellStep plus both ramp ends, so the sampled profile bends exactly where hAt does
export function shellStations(d, cfg = CROSSING_CFG) {
  const raw = [0, d.rampNear, d.len - d.rampFar, d.len];
  for (let t = cfg.shellStep; t < d.len; t += cfg.shellStep) raw.push(t);
  const out = [];
  for (const t of raw.map((u) => Math.max(0, Math.min(d.len, u))).sort((p, q) => p - q)) {
    if (!out.length || t - out.at(-1) > 1e-6) out.push(t);        // a short deck repeats stations; a repeat would be a degenerate face
  }
  return out;
}

// the deck's solid geometry: non-indexed triangles with outward unit normals, for rawGeo in game.js.
// The girder top sits on the deck surface, under the carriageway strip (which game.js lifts by 6 cm, so no z-fighting);
// its underside reaches girderDepth down, which is exactly where the pier tops are. The parapets stand on the collider
// line of crossingParapets (lateral hw + 0.4), parapetT thick and parapetH high.
export function deckShell(d, hAt, cfg = CROSSING_CFG) {
  const stations = shellStations(d, cfg), girder = { pos: [], nrm: [] }, parapets = { pos: [], nrm: [] };
  const gw = d.hw + cfg.girderOver, ht = cfg.parapetT / 2;
  shellPrism(d, hAt, stations, [[-gw, 0], [gw, 0], [gw, -cfg.girderDepth], [-gw, -cfg.girderDepth]], girder);
  for (const s of [-1, 1]) {
    const c = s * (d.hw + 0.4);                                   // the same line as crossingParapets' `out`
    shellPrism(d, hAt, stations, [[c - ht, 0], [c + ht, 0], [c + ht, cfg.parapetH], [c - ht, cfg.parapetH]], parapets);
  }
  return { girder, parapets };
}
