// PoC Zürich (#2858): what the inside of a road tube is made to look like -- the measures the mesh (zuerich-tunnel-mesh.js) and
// the lining's shader (zuerich-tunnel-lining.js) share, and the little geometry rules that follow from them. Pure: no three.js,
// no DOM, so node --test can load it.
// A Swiss motorway tunnel (the Uetlibergtunnel is the touchstone): a dark kerb, pale panels up to the springing line, bare
// concrete over them that rounds into a dark ceiling, one band of luminaires along the crown, marker lights on the kerb, a green
// exit sign and an SOS niche now and then, and brighter lamps behind the mouth than deep inside.
import { isFootpath } from './zuerich-tunnels.js';

/** How a tube is lined: `lined` the full motorway look, `plain` an underpass's bare concrete, `bare` the dark tube a footpath keeps. */
export const LOOK = Object.freeze({ lined: 0, plain: 1, bare: 2 });

/** What a vertex of the lining belongs to; the haunch runs from `haunch` (at the wall) to `ceiling` (where it meets the ceiling). */
export const SURFACE = Object.freeze({ wall: 0, haunch: 1, ceiling: 2, closing: 3, hood: 4 });

export const LINING = Object.freeze({
  kerb: 0.3,          // m of dark base under the panels
  panel: 3.4,         // m over the floor the panels end at
  panelWidth: 2.5,    // m from one panel joint to the next
  panelJoint: 1.85,   // m over the floor of the one level joint
  lampSpacing: 12,    // m between two lamps of a row (TUBE.light.spacing: the hanging strips stand at the same places)
  band: 0.22,         // m: half the width of the band of luminaires along the crown
  markerSpacing: 24,  // m between two marker lights on the kerb
  exitSpacing: 96,    // m between two exit signs on the right-hand wall
  sosSpacing: 192,    // m between two SOS niches on the left-hand wall
  entry: 70,          // m behind a mouth over which the lamps come down from their daytime entry level
  // the rounding between a side wall and the ceiling: a quarter circle of up to `radius`, as much smaller as the tube is lower than
  // `full`, none under `least` m of clear height; drawn in `steps` flat pieces
  haunch: Object.freeze({ radius: 1.6, full: 5.5, least: 3.6, steps: 4 }),
  // the frame standing out of a motorway tube's hill portal: `thick` m of concrete `gap` m around the opening, standing `reach` m
  // out of the face at its foot and `lean` of that at its crown (cut along the slope, as the real ones are), a squircle of `power`
  hood: Object.freeze({ gap: 0.45, rise: 0.4, thick: 0.45, reach: 6, least: 2, lean: 0.35, power: 3.5, steps: 20 }),
  // a lane signal: a plate `size` m square hanging `drop` m under the arch, `out` m before the plane it hangs in
  signal: Object.freeze({ size: 0.8, drop: 0.08, out: 0.25, lane: 3.6 })
});

const MOTORWAY = Object.freeze(['Autobahn', 'Autostrasse', 'Einfahrt', 'Ausfahrt']);

/** Whether TLM files a tunnel as part of the motorway network -- the tubes that get a portal frame and lane signals. */
export const isMotorway = (tunnel) => !tunnel.underpass && MOTORWAY.includes(tunnel.cls ?? '');

/** The look of a tube's lining (LOOK): an underpass stays plain concrete, a footpath's tube as dark as it was. */
export function lookOf(tunnel) {
  if (tunnel.underpass) return LOOK.plain;
  if (isFootpath(tunnel)) return LOOK.bare;
  return LOOK.lined;
}

/** The radius of the haunch of a tube of `look` with `clear` m between its floor and its ceiling; 0 where it gets none. */
export function haunchRadius(look, clear) {
  const { radius, full, least } = LINING.haunch;
  if (look !== LOOK.lined || clear <= least) return 0;
  return radius * Math.min(1, (clear - least) / (full - least));
}

/**
 * The haunch's outline from the wall to the ceiling: `steps + 1` points `{ inset, drop, turn }` -- m in from the wall, m under the
 * ceiling, and the share of the quarter turn done (0 at the wall, 1 at the ceiling).
 */
export function haunchOutline(radius, steps = LINING.haunch.steps) {
  return Array.from({ length: steps + 1 }, (_, k) => {
    const angle = (k / steps) * Math.PI / 2;
    return { inset: radius * (1 - Math.cos(angle)), drop: radius * (1 - Math.sin(angle)), turn: k / steps };
  });
}

/**
 * The outline of a portal frame over an opening `halfWidth` m to either side and `height` m high: `steps + 1` points `[lat, up]`
 * from the foot on one side over the crown to the foot on the other, a squircle -- upright legs, a flat crown, round shoulders.
 */
export function hoodOutline(halfWidth, height, steps = LINING.hood.steps) {
  const bend = 2 / LINING.hood.power;
  // one half worked out, the other mirrored: the two legs are the same to the last digit, and the feet stand at exactly 0
  const point = (k) => {
    const angle = (Math.PI * k) / steps;
    return [k * 2 === steps ? 0 : halfWidth * Math.cos(angle) ** bend, k === 0 ? 0 : height * Math.sin(angle) ** bend];
  };
  return Array.from({ length: steps + 1 }, (_, k) => {
    const [lat, up] = point(Math.min(k, steps - k));
    return [k * 2 < steps ? -lat : lat, up];
  });
}

/** How far the frame of a hill portal stands out of its face: LINING.hood.reach, less where the cutting is short, 0 for none. */
export function hoodReach(portal) {
  const room = (portal.face - portal.front) / 2;
  return room < LINING.hood.least ? 0 : Math.min(LINING.hood.reach, room);
}

/** The lateral offsets of the lane signals over an opening from `lo` to `hi`: one over the middle of every lane. */
export function signalLats(lo, hi) {
  const lanes = Math.max(1, Math.round((hi - lo) / LINING.signal.lane));
  return Array.from({ length: lanes }, (_, k) => lo + ((hi - lo) * (k + 0.5)) / lanes);
}
