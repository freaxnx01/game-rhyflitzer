// #2015: the HUD speedometer's scales -- the road dial every car and the Cub read, and the jet's. The face, bands and
// label positions are static SVG (index.html #speedo); only the label texts and the needle's full scale swap.
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const DIALS = { road: { max: 240, step: 40 }, jet: { max: 1200, step: 200 }, fast: { max: 1500, step: 250 } };   // #2695: fast = the Mirage's
export const dialLabels = (dial) => Array.from({ length: 7 }, (_, i) => String(i * dial.step));
export const needleAngle = (kmh, dial) => -135 + clamp(kmh / dial.max, 0, 1) * 270;   // degrees, as the SVG rotate()
