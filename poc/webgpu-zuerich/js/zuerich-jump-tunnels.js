// #1974: one jump-directory row per named tunnel mouth (data/tunnels.json), car 15 m before it, heading into the tube. Pure: no
// three.js, no DOM, so node --test can load it. Reuses makeEntry (Kreis/Quartier lookup) from zuerich-jump.js, never the reverse.
import { makeEntry } from './zuerich-jump.js';

const CLUSTER_M = 60;   // single-link distance within which two true-portal ends count as the same mouth
const AXIS_MIN_M = 10;  // how far back along the tube an axis point must be to give a stable outward direction
const OUTSIDE = 15;     // m before the mouth the car is placed

const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);

/** The true-portal ends of one tunnel's pieces, clustered (single-link, CLUSTER_M) into mouths. */
function mouthsOf(pieces) {
  const ends = [];
  for (const piece of pieces) {
    const last = piece.pts.length - 1;
    if (last < 1) continue;
    if (piece.portals[0] === true) ends.push({ piece, endIndex: 0, point: piece.pts[0] });
    if (piece.portals[1] === true) ends.push({ piece, endIndex: 1, point: piece.pts[last] });
  }
  return clusterEnds(ends);
}

function closeEnough(a, b) {
  return a.some((ea) => b.some((eb) => dist(ea.point, eb.point) < CLUSTER_M));
}

function clusterEnds(ends) {
  const clusters = ends.map((end) => [end]);
  for (let merged = true; merged; ) {
    merged = false;
    for (let i = 0; i < clusters.length && !merged; i++) {
      for (let j = i + 1; j < clusters.length; j++) {
        if (!closeEnough(clusters[i], clusters[j])) continue;
        clusters[i] = clusters[i].concat(clusters[j]);
        clusters.splice(j, 1);
        merged = true;
        break;
      }
    }
  }
  return clusters;
}

const representativeOf = (cluster) => cluster.reduce((best, end) => (!best || end.piece.pts.length > best.piece.pts.length ? end : best), null);

const centroidOf = (points) => [points.reduce((sum, p) => sum + p[0], 0) / points.length, points.reduce((sum, p) => sum + p[1], 0) / points.length];

/** 15 m before the mouth, along the piece's own axis, heading into the tube. */
function poseBefore(end) {
  const { piece, endIndex, point } = end;
  const seq = endIndex === 0 ? piece.pts : piece.pts.slice().reverse();
  const axisPoint = seq.slice(1).find((p) => dist(p, point) >= AXIS_MIN_M) ?? seq.at(-1);
  const length = dist(point, axisPoint) || 1;
  const outward = [(point[0] - axisPoint[0]) / length, (point[1] - axisPoint[1]) / length];
  return { x: point[0] + OUTSIDE * outward[0], z: point[1] + OUTSIDE * outward[1], th: Math.atan2(-outward[1], -outward[0]), distance: 0 };
}

const compassOf = ([cx, cz], [tx, tz]) =>
  (Math.abs(cx - tx) >= Math.abs(cz - tz) ? (cx >= tx ? 'Ost' : 'West') : (cz >= tz ? 'Süd' : 'Nord'));

const hasTunnelWord = (name) => /tunnel/i.test(name);
const baseLabelOf = (name) => (hasTunnelWord(name) ? name : `${name} (Tunnel)`);
const subOf = (kind) => (kind === 'rail' ? 'Bahntunnel' : 'Strassentunnel');

/** One label per cluster: the base label alone for a single mouth, else with a compass suffix; repeats get ' 2', ' 3'. */
function labelsOf(name, clusters) {
  const base = baseLabelOf(name);
  if (clusters.length === 1) return [base];
  const tunnelCentroid = centroidOf(clusters.map((cluster) => centroidOf(cluster.map((end) => end.point))));
  const counts = new Map();
  return clusters.map((cluster) => {
    const label = `${base} (${compassOf(centroidOf(cluster.map((end) => end.point)), tunnelCentroid)})`;
    const count = (counts.get(label) ?? 0) + 1;
    counts.set(label, count);
    return count === 1 ? label : `${label} ${count}`;
  });
}

function entryOf(name, cluster, label, districts) {
  const rep = representativeOf(cluster);
  const pose = poseBefore(rep);
  const entry = makeEntry('Tunnels', label, { kind: 'tunnel', name }, { sub: subOf(rep.piece.kind), points: [[pose.x, pose.z]], districts });
  return { ...entry, pose };
}

const insideFrame = (pose, frame) => pose.x > frame.x0 && pose.x < frame.x1 && pose.z > frame.z0 && pose.z < frame.z1;

/** One jump-directory row per named tunnel mouth of `tunnels` (the frame's tunnels.json array). Unnamed pieces and tunnels without
 * a drawn mouth (no portals[i] === true) are left out. tunnels.json / jump.json stay unchanged -- these are computed at load.
 * With `frame` (the box { x0, x1, z0, z1 }) a mouth whose pose would lie outside it is left out too (#1775: the Weinbergtunnel's
 * mouth stands 10 m inside the north edge, the car 15 m before it would be put down off the map). With `districts` a mouth in no
 * Kreis is left out: the directory lists the city, and the frame now reaches the tunnels of Schlieren and Urdorf (#1775). */
export function tunnelEntries(tunnels, districts, frame = null) {
  const byName = new Map();
  for (const piece of tunnels ?? []) {
    if (!piece.name) continue;
    if (!byName.has(piece.name)) byName.set(piece.name, []);
    byName.get(piece.name).push(piece);
  }
  const entries = [];
  for (const [name, pieces] of byName) {
    const clusters = mouthsOf(pieces);
    if (!clusters.length) continue;
    const labels = labelsOf(name, clusters);
    clusters.forEach((cluster, i) => {
      const entry = entryOf(name, cluster, labels[i], districts);
      if (frame && !insideFrame(entry.pose, frame)) return;
      if (districts && !entry.kreise.length) return;
      entries.push(entry);
    });
  }
  return entries;
}
