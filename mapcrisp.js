// mapcrisp.js (#1063): pure sizing and cache rules for the sharp map. No DOM; index.html applies them.
export function backingScale(cssW, cssH, dpr, lw, lh, maxPx) {
  const d = Math.max(1, Math.min(dpr, 2)), area = cssW * d * cssH * d;
  const fit = area > maxPx ? Math.sqrt(maxPx / area) : 1, k = Math.max(1, cssW * d * fit / lw);
  return { k, w: Math.round(lw * k), h: Math.round(lh * k) };
}
export function needsRebuild(c, v, k, flags, ver, w, h) {
  if (!c || c.z !== v.z || c.k !== k || c.flags !== flags || c.ver !== ver) return true;
  return Math.abs(v.ox - c.cx) + w / 2 / v.z > c.over * w / 2 / v.z + 1e-6
      || Math.abs(v.oy - c.cy) + h / 2 / v.z > c.over * h / 2 / v.z + 1e-6;
}
export function blitSrc(v, c, w, h, k) {
  return { sx: Math.round(k * (c.over * w / 2 + (v.ox - c.cx) * v.z - w / 2)), sy: Math.round(k * (c.over * h / 2 + (v.oy - c.cy) * v.z - h / 2)), sw: Math.round(w * k), sh: Math.round(h * k) };
}
export const bboxOverlap = (a, b) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];
