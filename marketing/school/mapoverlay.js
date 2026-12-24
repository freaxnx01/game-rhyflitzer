// mapoverlay.js (#2554): the OpenStreetMap-style map of video 3, drawn from the game's own world data through the
// same camera as the game's first frame, so the crossfade from the map to the game lands without a jump.
// Pure where it can be: projectPoint and mapSvg need no DOM (node --test imports this file); showMap touches the page
// and is called by scripts/school_videos.py through import() in the browser. No map tiles are fetched.
// World metres, x east / z south / y up; yaw and pitch in radians (as campath.js sampleTrack returns them).

const DEG = Math.PI / 180;
const NEAR_M = 450;          // features with no vertex this close to the camera in x/z are left out
const OSM_CREDIT = '© OpenStreetMap-Mitwirkende';

const escapeXml = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;');

// the camera basis: forward, right on the horizon, up = right x forward
function cameraBasis(cam) {
  const p = cam.pitch, y = cam.yaw, cp = Math.cos(p), sp = Math.sin(p), cy = Math.cos(y), sy = Math.sin(y);
  const fwd = [cp * cy, sp, cp * sy];
  const right = [-sy, 0, cy];
  const up = [right[1] * fwd[2] - right[2] * fwd[1], right[2] * fwd[0] - right[0] * fwd[2], right[0] * fwd[1] - right[1] * fwd[0]];
  return { fwd, right, up };
}

// a world point in pixels on the canvas, null when it lies behind the camera
export function projectPoint(cam, x, y, z) {
  const { fwd, right, up } = cameraBasis(cam);
  const vx = x - cam.x, vy = y - cam.y, vz = z - cam.z;
  const depth = vx * fwd[0] + vy * fwd[1] + vz * fwd[2];
  if (depth <= 0) return null;
  const scale = (cam.height / 2) / Math.tan(cam.fov * DEG / 2);
  const rx = vx * right[0] + vy * right[1] + vz * right[2];
  const uy = vx * up[0] + vy * up[1] + vz * up[2];
  return { x: cam.width / 2 + scale * rx / depth, y: cam.height / 2 - scale * uy / depth };
}

// a ring or polyline [x, z] -> SVG "x1,y1 x2,y2 ..." at groundY, null when a vertex is behind the camera
function projectFlat(cam, pts, groundY) {
  const out = [];
  for (const [x, z] of pts) {
    const at = projectPoint(cam, x, groundY, z);
    if (!at) return null;
    out.push(`${at.x.toFixed(1)},${at.y.toFixed(1)}`);
  }
  return out.join(' ');
}

const nearCamera = (cam) => {
  const r2 = NEAR_M * NEAR_M;
  return (pts) => pts.some(([x, z]) => {
    const dx = x - cam.x, dz = z - cam.z;
    return dx * dx + dz * dz <= r2;
  });
};

// the whole map as one SVG string, laid out and coloured like the standard OSM cartography
export function mapSvg(world, cam, groundY) {
  const near = nearCamera(cam);
  const { fwd } = cameraBasis(cam);
  const scale = (cam.height / 2) / Math.tan(cam.fov * DEG / 2);
  const centreDepth = fwd[1] < 0 ? (groundY - cam.y) / fwd[1] : 1;   // the view axis meets the ground at this depth
  const mToPx = scale / centreDepth;
  const parts = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${cam.width} ${cam.height}" ` +
    `preserveAspectRatio="none" width="100%" height="100%">`,
    `<rect width="${cam.width}" height="${cam.height}" fill="#f2efe9"/>`];

  const polygons = (features, fill, stroke = null) => {
    for (const f of features) {
      if (!near(f.ring)) continue;
      const pts = projectFlat(cam, f.ring, groundY);
      if (!pts) continue;
      parts.push(`<polygon points="${pts}" fill="${fill}"${stroke ? ` stroke="${stroke}" stroke-width="1"` : ''}/>`);
    }
  };
  polygons(world.fields, '#eef0d5');
  polygons(world.forests, '#add19e');
  for (const w of world.water) {
    for (const ring of w.rings) {
      if (!near(ring)) continue;
      const pts = projectFlat(cam, ring, groundY);
      if (pts) parts.push(`<polygon points="${pts}" fill="#aad3df"/>`);
    }
  }
  for (const pts of world.rail) {
    if (!near(pts)) continue;
    const flat = projectFlat(cam, pts, groundY);
    if (flat) parts.push(`<polyline points="${flat}" fill="none" stroke="#777" stroke-width="2" stroke-dasharray="8 6"/>`);
  }
  const roads = world.roads.filter((r) => !r.bridge && near(r.pts));
  const casing = [], lines = [];
  for (const r of roads) {
    const flat = projectFlat(cam, r.pts, groundY);
    if (!flat) continue;
    const w = Math.max(1, r.w * mToPx).toFixed(1);
    casing.push(`<polyline points="${flat}" fill="none" stroke="#bbb" stroke-width="${(+w + 3).toFixed(1)}" stroke-linecap="round" stroke-linejoin="round"/>`);
    lines.push(`<polyline points="${flat}" fill="none" stroke="#fff" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`);
  }
  parts.push(...casing, ...lines);
  for (const b of world.buildings) {
    if (!near(b.ring)) continue;
    const pts = projectFlat(cam, b.ring, groundY);
    if (pts) parts.push(`<polygon points="${pts}" fill="#d9d0c9" stroke="#b8a99a" stroke-width="1"/>`);
  }
  // one label per road name, at the middle of that name's longest segment in view
  const longest = new Map();
  for (const r of roads) {
    if (!r.n || !r.pts) continue;
    for (let i = 0; i < r.pts.length - 1; i++) {
      const [ax, az] = r.pts[i], [bx, bz] = r.pts[i + 1];
      const len = Math.hypot(bx - ax, bz - az);
      if (!longest.has(r.n) || len > longest.get(r.n).len) longest.set(r.n, { len, x: (ax + bx) / 2, z: (az + bz) / 2 });
    }
  }
  for (const [name, at] of longest) {
    const p = projectPoint(cam, at.x, groundY, at.z);
    if (!p) continue;
    parts.push(`<text x="${p.x.toFixed(1)}" y="${p.y.toFixed(1)}" font-size="18" fill="#333" stroke="#fff" stroke-width="4" ` +
      `paint-order="stroke" text-anchor="middle" dominant-baseline="middle">${escapeXml(name)}</text>`);
  }
  const w = cam.width, h = cam.height, box = 260;
  parts.push(`<rect x="${w - box - 10}" y="${h - 34}" width="${box}" height="28" fill="#fff"/>`,
    `<text x="${w - 10}" y="${h - 14}" text-anchor="end" font-size="20" fill="#333">${OSM_CREDIT}</text>`,
    '</svg>');
  return parts.join('\n');
}

// the map over the page: fixed, the whole viewport, never in the way of a pointer
export function showMap(world, cam, groundY) {
  const div = document.createElement('div');
  div.id = 'schoolmap';
  div.style.cssText = 'position:fixed;inset:0;z-index:9999;pointer-events:none';
  div.innerHTML = mapSvg(world, cam, groundY);
  document.body.appendChild(div);
  return div;
}
