// #2200: a road disc's ring (THREE.RingGeometry(0, r, seg, 3), rotateX(-PI / 2), translate(x, 0, z)) written straight
// into typed arrays -- the same float32 values three.js stores after those three steps, without building a RingGeometry,
// two matrix passes and (in push) a clone per disc. Pure: no three.js, no DOM (node --test imports this).
// Exactness: RingGeometry stores radius * cos/sin as float32; rotateX(-PI / 2) maps (x, y, 0) to (x, cos(-PI / 2) * y, -y)
// (sin(-PI / 2) is exactly -1, the zero terms add nothing); translate then adds x / z in float64 before the float32 store.
// The ring's own float64 radius accumulates as RingGeometry's does (radius += step), not j * step.
const PHI = 3;
const COS_X = Math.cos(-Math.PI / 2);   // rotateX's c: 6.1e-17, not 0 -- y keeps this sliver until the caller sets the heights
const TRIG = new Map();   // seg -> [cos, sin] per theta step, as RingGeometry computes them (thetaStart 0, thetaLength 2 PI)
function trig(seg) {
  let t = TRIG.get(seg);
  if (!t) { t = [[], []]; for (let i = 0; i <= seg; i++) { const a = 0 + i / seg * (Math.PI * 2); t[0].push(Math.cos(a)); t[1].push(Math.sin(a)); } TRIG.set(seg, t); }
  return t;
}
const INDEX = new Map();   // seg -> the ring's index, the same for every disc of that seg
export function ringIndexArray(seg = 14) {
  let idx = INDEX.get(seg);
  if (idx) return idx;
  const out = [];
  for (let j = 0; j < PHI; j++) for (let i = 0; i < seg; i++) { const a = i + j * (seg + 1), b = a + seg + 1, c = a + seg + 2, d = a + 1; out.push(a, b, d, b, c, d); }
  INDEX.set(seg, idx = Uint16Array.from(out));
  return idx;
}
/** @returns {{ pos: Float32Array, uv: Float32Array, count: number }} the placed ring's positions and its RingGeometry uv */
export function ringArrays(x, z, r, seg = 14) {
  const [cos, sin] = trig(seg), count = (seg + 1) * (PHI + 1), pos = new Float32Array(count * 3), uv = new Float32Array(count * 2), step = (r - 0) / PHI, f32 = Math.fround;
  let radius = 0, k = 0;
  for (let j = 0; j <= PHI; j++) {
    for (let i = 0; i <= seg; i++, k++) {
      const vx = radius * cos[i], vy = radius * sin[i], px = f32(vx), py = f32(vy);
      pos[k * 3] = px + x; pos[k * 3 + 1] = COS_X * py; pos[k * 3 + 2] = -py + z;
      uv[k * 2] = (vx / r + 1) / 2; uv[k * 2 + 1] = (vy / r + 1) / 2;
    }
    radius += step;
  }
  return { pos, uv, count };
}
