// #1511: how the debug window marks the building it describes -- an outline (ground loop, eaves loop, corner lines) and the
// text of a label over it. Pure: no three.js, no DOM, so node --test can load it.

/**
 * Line-segment positions (x, y, z pairs, six floats per segment) outlining a footprint: a loop along the ground, a loop at
 * the eaves height and a line up every corner. `groundAt(x, z)` is the terrain, `eavesY` the walls' top.
 */
export function outlineSegments(ring, groundAt, eavesY) {
  if (ring.length < 3) return new Float32Array(0);
  const out = [];
  const grounds = ring.map(([x, z]) => groundAt(x, z));
  for (let i = 0; i < ring.length; i++) {
    const j = (i + 1) % ring.length;
    out.push(ring[i][0], grounds[i], ring[i][1], ring[j][0], grounds[j], ring[j][1]);
    out.push(ring[i][0], eavesY, ring[i][1], ring[j][0], eavesY, ring[j][1]);
    out.push(ring[i][0], grounds[i], ring[i][1], ring[i][0], eavesY, ring[i][1]);
  }
  return Float32Array.from(out);
}

/** The label over the marked building: `1924 · bldg 285940485`, or `Baujahr ? · bldg 7` without a register year. */
export function markLabel({ id, year }) {
  return `${year ?? 'Baujahr ?'} · bldg ${id}`;
}
