// airfieldmap.js (#2267): the pure shapes that paint the Schupfart airfield on the map -- the runway strip, the
// airfield outline, and where the label sits. No DOM, no three.js; tested with `node --test tests/airfieldmap.test.mjs`.
// Units m, in the world frame of plane.js (x east, z south). The map (game.js paintScene) only paints these.

export const AIRFIELD_PAD = 40;   // the outline grows this many metres past the strip on every side

// airfieldShape(runway, stand, pad) -> { strip, outline, label }
//   strip   -- 4 corners [x, z] of the runway rectangle, from a to b, width wide, long sides parallel to a -> b
//   outline -- 4 corners [x, z] of the airfield polygon: the strip grown by pad m on every side, grown further
//              on the cross axis so the stand point lies inside it
//   label   -- [x, z] beside the outline on the side away from the stand, within 120 m of the strip centre
export function airfieldShape(runway, stand, pad) {
  const [ax, az] = runway.a, [bx, bz] = runway.b;
  const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz);
  if (!len) throw new Error('airfieldShape: runway a and b coincide');
  const ux = dx / len, uz = dz / len;   // along the a -> b axis
  const nx = uz, nz = -ux;              // cross to the right of the axis (z south)
  const halfW = runway.width / 2;

  const strip = [
    [ax + nx * halfW, az + nz * halfW],
    [bx + nx * halfW, bz + nz * halfW],
    [bx - nx * halfW, bz - nz * halfW],
    [ax - nx * halfW, az - nz * halfW],
  ];

  // along bounds: the strip spans 0..len; the outline grows pad past each end
  const along0 = -pad, along1 = len + pad;
  // cross bounds: the strip spans ±halfW; the outline grows pad on each side, then further on the stand's side
  let crossPos = halfW + pad, crossNeg = halfW + pad;
  const standCross = (stand.x - ax) * nx + (stand.z - az) * nz;
  if (standCross > crossPos) crossPos = standCross;
  if (standCross < -crossNeg) crossNeg = -standCross;

  const p = (along, cross) => [ax + ux * along + nx * cross, az + uz * along + nz * cross];
  const outline = [
    p(along0, crossPos),
    p(along1, crossPos),
    p(along1, -crossNeg),
    p(along0, -crossNeg),
  ];

  // the label sits on the side opposite the stand, just outside the outline, alongside the strip's middle
  const standSide = Math.sign(standCross) || 1;
  const oppositeExtent = standSide >= 0 ? crossNeg : crossPos;
  const cx = ax + ux * len / 2, cz = az + uz * len / 2;
  const labelOff = oppositeExtent + 25;
  const label = [cx - standSide * nx * labelOff, cz - standSide * nz * labelOff];

  return { strip, outline, label };
}
