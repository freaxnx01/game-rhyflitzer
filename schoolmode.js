// schoolmode.js (#2618): the school-mode block of the debug panel -- where the sun stands behind its two sliders, which
// material wears which flat colour while the textures are off, and the two big coordinate lines. Pure bookkeeping and
// angles: no three.js, no DOM, so node --test runs it on fakes (like wireframe.js). game.js wires it to the scene.
import { SUN_OFFSET } from './sunlight.js';

const rad = (deg) => deg * Math.PI / 180;
const deg = (r) => ((r * 180 / Math.PI) % 360 + 360) % 360;
// micrometres: the round trip angles -> offset must land on the original (-300, 400, -200) again, not on -299.99999999999994.
// The + 0 turns a -0 (an overhead sun) into a plain 0.
const metres = (v) => Math.round(v * 1e6) / 1e6 + 0;

// the sun's own place in the sky, read off the offset camTail has always used: azimuth around the car, elevation above the ground
export function defaultSunAngles(offset = SUN_OFFSET) {
  const [x, y, z] = offset, dist = Math.hypot(x, y, z);
  return { az: deg(Math.atan2(z, x)), el: deg(Math.asin(y / dist)), dist };
}

const DEFAULT_DIST = defaultSunAngles().dist;

// where the sun stands relative to the car: x east, y up, z south, the game frame camTail adds the car's spot to
export function sunOffset(azimuthDeg, elevationDeg, distance = DEFAULT_DIST) {
  const az = rad(azimuthDeg), el = rad(elevationDeg), ground = distance * Math.cos(el);
  return [metres(ground * Math.cos(az)), metres(distance * Math.sin(el)), metres(ground * Math.sin(az))];
}

// Textures off: every material's map goes and its colour takes the texture's average, so the world keeps its shapes and
// loses its pictures. averageOf(map) is injected -- the sampler needs a canvas, this module does not.
export function createFlatColours({ averageOf }) {
  const saved = new Map();   // material -> the map and colour it had before
  return {
    get count() { return saved.size; },
    apply(materials) {
      for (const m of materials) {
        if (!m || !m.map || saved.has(m)) continue;   // no picture to lose, or already flat (a re-sweep)
        const avg = averageOf(m.map), c = m.color;
        saved.set(m, { map: m.map, r: c.r, g: c.g, b: c.b });
        m.map = null; c.r *= avg.r; c.g *= avg.g; c.b *= avg.b; m.needsUpdate = true;
      }
    },
    restore() {
      for (const [m, was] of saved) { m.map = was.map; m.color.r = was.r; m.color.g = was.g; m.color.b = was.b; m.needsUpdate = true; }
      saved.clear();
    },
  };
}

// the two big lines of the coordinate overlay, from a debugPosition() reading (debug.js)
export function coordsText(pos) {
  const car = `x ${Math.round(pos.x)}  z ${Math.round(pos.z)}`;
  return [car, pos.E === null ? 'LV95 —' : `LV95 ${Math.round(pos.E)} / ${Math.round(pos.N)}`];
}
