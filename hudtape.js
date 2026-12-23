// hudtape.js — #2133: the pure math under the Venom's green cockpit HUD (jethud.js draws it): the visible
// ticks of a moving tape around its current value, the heading tape's 0/360 wrap, and the rectangles the
// HUD's pieces occupy on a screen. No DOM, no three.js, so `node --test tests/hudtape.test.mjs` runs it.
// Spec: docs/superpowers/specs/2026-12-19-venom-flight-hud-design.md
//
// The layout keeps everything between the windscreen's arch and the glareshield: the arch crowns at NDC 0.56
// (#2594: the slim arch over the windscreen, where #2132's canopy bow stood at 0.5 = 25 % of the height), the
// glareshield sits at NDC -0.32 = 66 % (docs/superpowers/specs/2026-12-19-venom-cockpit-design.md), so the
// band is y 27 %..64 %, with the flight-path symbol over the gunsight and the tapes at its sides, clear of the
// cockpit's own dials (#2132 keeps those).

// every multiple of `step` inside `value ± span/2`, as { value, pos, major } with pos -1..1 interpolated
// between the edges of the span; a tick is major when its value is a multiple of `major`
export function tapeTicks(value, { span, step, major }) {
  const half = span / 2;
  const from = Math.ceil((value - half) / step), to = Math.floor((value + half) / step);
  const ticks = [];
  for (let k = from; k <= to; k++) {
    const v = k * step;
    ticks.push({ value: v, pos: (v - value) / half, major: major !== undefined && v % major === 0 });
  }
  return ticks;
}

// the heading tape: the same ticks on a circle, so the multiples just under 360 continue as 0, 5, 10 ...
// (the returned value is the label, 0..359; pos still measures the plain way round)
export function headingTicks(deg, opts) {
  return tapeTicks(deg, opts).map(t => ({ ...t, value: ((t.value % 360) + 360) % 360 }));
}

// the HUD's rectangles for a screen size, as { x, y, w, h } in CSS pixels: the speed tape left, the
// altitude tape right, the heading tape top, the flight-path symbol centre, G under the speed tape,
// VS under the altitude tape, THR under the symbol — all inside y 27 %..64 %, none overlapping
export function hudLayout(w, h) {
  const rect = (x0, x1, y0, y1) => ({ x: x0 * w, y: y0 * h, w: (x1 - x0) * w, h: (y1 - y0) * h });
  return {
    speed: rect(0.05, 0.22, 0.30, 0.58),
    alt: rect(0.78, 0.95, 0.30, 0.58),
    heading: rect(0.30, 0.70, 0.27, 0.365),
    symbol: rect(0.47, 0.53, 0.42, 0.51),
    g: rect(0.05, 0.22, 0.585, 0.64),
    vs: rect(0.78, 0.95, 0.585, 0.64),
    thr: rect(0.42, 0.58, 0.545, 0.60),
  };
}
