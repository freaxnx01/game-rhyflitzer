// PoC Zürich (#2876): a street in the open beside a tunnel. Where a street runs along the open side of a gallery, on the tunnel's own level (the
// Wasserwerkstrasse between its two mouths), the 4 m height grid smears the wall over the gallery across the carriageway: the street lay up to 4 m
// over its own level, askew on that slope, and partly in the tube. TLM files the gallery as two lines 2.9 m apart, one per lane, each with the width
// of the whole carriageway, so the tube also reached over the street.
// - galleriesOf finds such a street: along a road tube TLM calls a gallery, its surveyed profile (`zp`, swissALTI3D 2 m) on the tube's floor;
// - layGalleries gives the lines of one carriageway a lane's width each and moves them aside until the tube's wall leaves the street room;
// - galleryStreetPoints sets the grid points under the street to the tube's floor, before anything else is baked.
// Baked by tools/galleries.mjs (the tubes) and tools/portals.mjs (the points, `street` of data/portals.json). Pure: no three.js, no DOM.
import { CUTTING } from './zuerich-cuttings.js';
import { WALL_THICK, axisGap, lineSamples, placeAlong, prepareTube } from './zuerich-tunnels.js';

export const GALLERY = Object.freeze({
  step: 2,          // m between the samples along a street
  parallel: 0.9,    // |cos| between the street and the tube from which they run side by side
  level: 1.5,       // m the street's surveyed profile may lie off the tube's floor
  share: 0.5,       // of the street's samples beside the tube that have to lie that close: the survey reads the wall's top at some
  run: 24,          // m such a street is long at least
  profile: 4,       // m between two stations of a road's `zp`
  mouth: 5,         // m from a gallery's mouth a street that leads into it ends at most
  joint: 0.5,       // m between the ends of two joined tunnels (pipeline/tunnels_tlm.py JOIN)
  ease: 30,         // m behind such a mouth over which the tube comes back from that street's line
  strip: 5.7        // m either side of the centre line the grid points are set at: a 4 m cell's diagonal, so the line itself reads them alone
});

const halfWidth = (road) => Math.max(road.w || 4, 2.5) / 2;
const round2 = (value) => Math.round(value * 100) / 100 + 0;

// The place on a tube's axis square beside (x, z): { gap, floor, ux, uz }, or null past its ends.
export function besideTube({ line, ys }, x, z) {
  let best = null;
  for (let i = 1; i < line.length; i++) {
    const [[ax, az], [bx, bz]] = [line[i - 1], line[i]];
    const length = Math.hypot(bx - ax, bz - az);
    if (length === 0) continue;
    const [ux, uz] = [(bx - ax) / length, (bz - az) / length];
    const along = (x - ax) * ux + (z - az) * uz;
    // in the wedge outside a bend the vertex itself is nearest: inner vertices count, the tube's ends do not
    const past = (along < 0 && i === 1) || (along > length && i === line.length - 1);
    const at = Math.max(0, Math.min(length, along));
    const [dx, dz] = [x - (ax + ux * at), z - (az + uz * at)];
    const gap = Math.hypot(dx, dz);
    if (best && gap >= best.gap) continue;
    best = { gap, past, floor: ys[i - 1] + ((ys[i] - ys[i - 1]) * at) / length, ux, uz };
  }
  return best === null || best.past ? null : best;
}

// The height of a road's surveyed profile `s` m along it, NaN without one.
function profileAt({ zp }, s) {
  if (!zp || zp.length < 2) return NaN;
  const k = Math.min(zp.length - 2, Math.floor(s / GALLERY.profile));
  return zp[k] + (zp[k + 1] - zp[k]) * Math.min(1, s / GALLERY.profile - k);
}

/**
 * The streets that run in the open along a gallery (a road tube TLM draws as one) on its level, as `{ tunnel, road }` ids. `tunnels` are the frame's (TLM's
 * own lines and widths), `roads` whole ways ({ id, pts, w, zp }). A street on the hill over a tube lies 4 to 40 m over its floor, one into a mouth ends there.
 */
export function galleriesOf(tunnels, roads) {
  const tubes = tunnels.filter((tunnel) => tunnel.kind === 'road' && tunnel.gallery === true).map(prepareTube);
  return tubes.flatMap((tube) => roads.filter((road) => road.zp).flatMap((road) => {
    const reach = tube.hw + halfWidth(road);
    const beside = lineSamples(road.pts, GALLERY.step).map((sample, k) => ({ ...sample, s: k * GALLERY.step, at: besideTube(tube, sample.x, sample.z) }))
      .filter(({ ux, uz, at }) => at && at.gap <= reach && Math.abs(ux * at.ux + uz * at.uz) >= GALLERY.parallel);
    const level = beside.filter(({ s, at }) => Math.abs(profileAt(road, s) - at.floor) <= GALLERY.level);
    return beside.length * GALLERY.step >= GALLERY.run && level.length >= GALLERY.share * beside.length ? [{ tunnel: tube.tunnel.id, road: road.id }] : [];
  }));
}

const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

// How far `tube`'s line runs beside `other`'s, where all of it lies in the other's carriageway; else null.
function laneGap(tube, other) {
  const gaps = tube.line.map(([x, z]) => axisGap(other.line, x, z));
  return gaps.every((gap) => gap <= other.hw) ? median(gaps) : null;
}

// The other lanes of a tube's carriageway: each line lies in the other's carriageway all along.
const lanesOf = (tube, tubes) => tubes.filter((other) => other !== tube && laneGap(other, tube) !== null && laneGap(tube, other) !== null);

// The width of each of the lines that are the lanes of one carriageway: together as wide as TLM's class.
const laneWidth = (tube, lanes) => round2(tube.tunnel.w - Math.max(0, ...lanes.map((other) => laneGap(tube, other))));

/** `tunnel` as TLM has it, whatever layGalleries made of it. */
export const asSurveyed = ({ tlm, streets, ...tunnel }) => (tlm ? { ...tunnel, ...tlm } : tunnel);

/**
 * `tunnels` with the tubes of every gallery laid beside its street: a lane's width each (laneWidth) and, where the wall of the lane nearest the street
 * would stand more than CUTTING.inner m inside the street's edge, all of them moved away from it by what is missing. A mouth moves on until the street
 * that leads into it ends in its middle (mouthOffset): the lanes' half widths left that street's line beside the wall. Such a tunnel names its `streets`
 * and keeps TLM's line and width in `tlm`, so the bake can be run again on its own result. Any other tunnel is returned as it is.
 */
export function layGalleries(tunnels, roads) {
  const surveyed = tunnels.map(asSurveyed);
  const found = galleriesOf(surveyed, roads);
  const byId = new Map(roads.map((road) => [road.id, road]));
  const tubes = surveyed.filter(({ kind }) => kind === 'road').map(prepareTube);
  return withJoints(surveyed, surveyed.map((tunnel) => {
    const own = tubes.find((tube) => tube.tunnel === tunnel);
    // the lanes of one gallery belong to one street and move together: by what the line nearest to it needs
    const others = own ? lanesOf(own, tubes) : [];
    const lanes = own ? [own, ...others] : [];
    const streets = [...new Set(found.filter((one) => lanes.some((lane) => lane.tunnel.id === one.tunnel)).map(({ road }) => road))];
    if (streets.length === 0) return tunnel;
    const w = laneWidth(own, others);
    const open = streets.map((id) => byId.get(id));
    const leading = roads.filter(({ id }) => !streets.includes(id));
    const more = [0, 1].map((end) => mouthOffset(own, end, lanes, open, leading, w / 2));
    const total = own.lengths[own.lengths.length - 1];
    const moved = own.line.map(([x, z], k) => movedAway(own, x, z, lanes, open, w / 2,
      Math.max(more[0] * easeOut(own.lengths[k]), more[1] * easeOut(total - own.lengths[k]))));
    return { ...tunnel, w, pts: tunnel.pts.map(([, , y], k) => [...moved[k], y]), streets, tlm: { w: tunnel.w, pts: tunnel.pts } };
  }));
}

// The tunnels that are joined to a gallery's end (`portals` false at both) carried along with it: the Milchbucktunnel's entry starts at the gallery's west end.
function withJoints(surveyed, laid) {
  const ends = (tunnel) => [0, 1].filter((end) => tunnel.portals[end] === false).map((end) => (end === 0 ? 0 : tunnel.pts.length - 1));
  const joints = laid.flatMap((tunnel, k) => (tunnel.streets ? ends(tunnel).map((i) => ({ from: surveyed[k].pts[i], to: tunnel.pts[i] })) : []));
  return laid.map((tunnel) => {
    if (tunnel.streets || tunnel.kind !== 'road') return tunnel;
    const pts = [...tunnel.pts];
    for (const i of ends(tunnel)) {
      const joint = joints.find(({ from }) => Math.hypot(from[0] - pts[i][0], from[1] - pts[i][1]) <= GALLERY.joint);
      if (joint) pts[i] = [joint.to[0], joint.to[1], pts[i][2]];
    }
    return pts.some((point, i) => point !== tunnel.pts[i]) ? { ...tunnel, pts, tlm: { pts: tunnel.pts } } : tunnel;
  });
}

const easeOut = (along) => Math.max(0, 1 - along / GALLERY.ease);

// At (x, z) on the axis of the gallery `tube`: the unit direction `away` square to it from the nearest of `streets`, and the m `short` the lane line nearest to
// that street lacks for its wall.
function roomAt(tube, x, z, lanes, streets, hw) {
  const best = streets.map((road) => ({ ...nearestOnStreet(road.pts, x, z), road })).sort((a, b) => a.gap - b.gap)[0];
  const { ux, uz } = placeAlong(tube, tube.lengths[tube.line.findIndex((point) => point[0] === x && point[1] === z)]);
  const sign = (best.point[0] - x) * -uz + (best.point[1] - z) * ux > 0 ? -1 : 1;
  const gaps = lanes.map((lane) => besideTube(lane, ...best.point)?.gap).filter((gap) => gap !== undefined);
  return { away: [-uz * sign, ux * sign], short: Math.max(0, halfWidth(best.road) - CUTTING.inner + WALL_THICK + hw - Math.min(best.gap, ...gaps)) };
}

function movedAway(tube, x, z, lanes, streets, hw, more) {
  const { away, short } = roomAt(tube, x, z, lanes, streets, hw);
  return [round2(x + away[0] * (short + more)), round2(z + away[1] * (short + more))];
}

// How much further the end `end` of a gallery has to move for the street of `leading` that ends in its mouth to come to the middle of its lanes.
function mouthOffset(tube, end, lanes, streets, leading, hw) {
  const tip = tube.line[end === 0 ? 0 : tube.line.length - 1];
  const tips = lanes.map(({ line }) => [line[0], line[line.length - 1]].sort((a, b) => Math.hypot(a[0] - tip[0], a[1] - tip[1]) - Math.hypot(b[0] - tip[0], b[1] - tip[1]))[0]);
  const { away, short } = roomAt(tube, ...tip, lanes, streets, hw);
  const middle = [0, 1].map((axis) => tips.reduce((sum, point) => sum + point[axis] / tips.length, 0) + away[axis] * short);
  const ends = leading.flatMap(({ pts }) => [pts[0], pts[pts.length - 1]])
    .map(([x, z]) => ({ gap: Math.hypot(x - middle[0], z - middle[1]), off: (x - middle[0]) * away[0] + (z - middle[1]) * away[1] }))
    .filter(({ gap }) => gap <= GALLERY.mouth).sort((a, b) => a.gap - b.gap);
  return Math.max(0, ends[0]?.off ?? 0);
}

function nearestOnStreet(pts, x, z) {
  let best = { gap: Infinity, point: pts[0] };
  for (let i = 1; i < pts.length; i++) {
    const [[ax, az], [bx, bz]] = [pts[i - 1], pts[i]];
    const [ex, ez] = [bx - ax, bz - az];
    const u = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1)));
    const point = [ax + ex * u, az + ez * u];
    const gap = Math.hypot(x - point[0], z - point[1]);
    if (gap < best.gap) best = { gap, point };
  }
  return best;
}

/** The grid points of `lattice` within `reach` m of the samples ({ x, z, y }), each at the height of the nearest sample: [[x, z, y], ...]. */
export function pointsAlong(samples, reach, lattice) {
  const nearest = new Map();
  for (const { x, z, y } of samples) {
    const [i0, j0] = [Math.ceil((x - reach - lattice.x0) / lattice.step), Math.ceil((z - reach - lattice.z0) / lattice.step)];
    for (let j = j0; lattice.z0 + j * lattice.step <= z + reach; j++) {
      for (let i = i0; lattice.x0 + i * lattice.step <= x + reach; i++) {
        const [px, pz] = [lattice.x0 + i * lattice.step, lattice.z0 + j * lattice.step];
        const gap = Math.hypot(px - x, pz - z);
        const seen = nearest.get(`${i} ${j}`);
        if (gap <= reach && (!seen || gap < seen.gap)) nearest.set(`${i} ${j}`, { gap, point: [px, pz, round2(y)] });
      }
    }
  }
  return [...nearest.values()].map(({ point }) => point).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
}

const endsOf = ({ pts }) => [pts[0], pts[pts.length - 1]];
const touch = (one, other) => endsOf(one).some(([x, z]) => endsOf(other).some(([u, w]) => Math.hypot(x - u, z - w) < 0.1));

// The m of a gallery's street as samples: its own way, and the next one where the street goes on under another id as long as it runs beside the tube (the
// Wasserwerkstrasse's first way ends 12 m before the gallery's east mouth: the hill beside that mouth stood in the rest of it).
function streetSamples(id, own, roads) {
  const ways = roads.filter((road) => road.id === id);
  const next = roads.filter((road) => road.id !== id && ways.some((way) => touch(way, road)));
  const beside = (road, reach) => lineSamples(road.pts, GALLERY.step / 2).flatMap(({ x, z, ux, uz }) => {
    const near = own.map((tube) => ({ tube, at: besideTube(tube, x, z) })).filter(({ at }) => at !== null).sort((a, b) => a.at.gap - b.at.gap)[0];
    return near && Math.abs(ux * near.at.ux + uz * near.at.uz) >= GALLERY.parallel && near.at.gap <= near.tube.hw + reach ? [{ x, z, y: near.at.floor }] : [];
  });
  return [...ways.flatMap((road) => beside(road, Infinity)), ...next.flatMap((road) => beside(road, 2 * halfWidth(road)))];
}

/** Per tunnel id of a gallery, the grid points under its streets at the tube's floor; of two tubes beside one street the nearer one has it. */
export function galleryStreetPoints(tunnels, roads, lattice) {
  const laid = tunnels.filter((tunnel) => tunnel.streets?.length > 0);
  const tubes = laid.map(prepareTube);
  const out = new Map();
  for (const id of new Set(laid.flatMap(({ streets }) => streets))) {
    const own = tubes.filter(({ tunnel }) => tunnel.streets.includes(id));
    out.set(own[0].tunnel.id, [...(out.get(own[0].tunnel.id) ?? []), ...pointsAlong(streetSamples(id, own, roads), GALLERY.strip, lattice)]);
  }
  return out;
}
