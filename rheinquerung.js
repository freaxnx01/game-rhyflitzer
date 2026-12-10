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

export const CROSSING_CFG = { maxGrade: 0.06, minRamp: 6, pierStep: 45, wallStep: 20, treeClear: 4, bay: 6, endClear: 10 };

export const CROSSINGS = [
  // A -- Rheinübergang Sisseln: the road bridge reserved in the cantonal Richtplan (Nr. 66, Vororientierung), drivable.
  // North from the Sisseln Hauptstrasse at the west edge of the village to the Schaffhauser Straße on the German bank.
  { id: 'sisseln', busOnly: false, hw: 4.5, clear: 8, board: 'crossingBoardA', boardAt: [25, 10],
    approaches: [[[1360, -152], [1352, -300]], [[1352, -700], [1356, -873]]],
    a: [1352, -300], b: [1352, -700] },
  // B -- Rheinquerung Stein–Bad Säckingen: „Kommunale Erschliessung ohne MIV" in the same Zielbild, signed for bus,
  // bikes and pedestrians only. The car can still take it as a forbidden shortcut, like the Holzbrücke.
  { id: 'stein', busOnly: true, hw: 3.5, clear: 6, board: 'crossingBoardB', boardAt: [20, 9],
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
export function crossingCorridor(c, x, z, pad = 0) {
  const reach = c.hw + pad;
  for (const line of crossingChain(c)) for (let i = 0; i < line.length - 1; i++) {
    if (segDist(x, z, ...line[i], ...line[i + 1]) <= reach) return true;
  }
  return false;
}

// the board beside the south approach, boardAt = [metres along the approach, metres out to its right]: rot is the
// heading its long side runs at, so the face (futureBoard turns it by PI/2 - rot) looks back across the approach
export function crossingBoard(c) {
  const [[ax, az], [bx, bz]] = c.approaches[0], [along, out] = c.boardAt;
  const len = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / len, uz = (bz - az) / len;
  return { x: ax + ux * along - uz * out, z: az + uz * along + ux * out, rot: Math.atan2(uz, ux) - Math.PI / 2 };
}

// where the piers stand: every pierStep along the deck, never within endClear of an end (the ramps sit on the banks there)
export function pierStations(d, cfg = CROSSING_CFG) {
  const out = [];
  for (let t = cfg.pierStep; t < d.len; t += cfg.pierStep) if (t >= cfg.endClear && t <= d.len - cfg.endClear) out.push(t);
  return out;
}
