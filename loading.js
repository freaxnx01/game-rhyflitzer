// loading.js — the stages of the loading screen while the world is built, in the order index.html reaches them. Pure module: no
// DOM, so node --test can import it. Each stage has a (slightly tongue-in-cheek) line in strings.js under load_<stage>; index.html
// shows it with a progress bar and yields a frame so the browser can draw it before the next chunk of synchronous building.
export const LOAD_STAGES = ['map', 'terrain', 'ground', 'roads', 'markings', 'bridges', 'houses', 'props', 'trees', 'signs', 'river', 'cars', 'paint', 'gpu'];
// each stage's share of the bar, roughly its measured time on the Hochrhein world (SwiftShader, 2026-11-03: 33 s in all, ground and
// markings about 7 s each, the river 3 s). #238, re-weighed 2026-12-15 (load ~29 s, gpu 0.5 s warm / 1.7 s cold, paint unchanged):
// gpu 8 was the first guess, 3 is the measured share -- see docs/ai-notes/2026-12-06-first-frame-measurements.md
const LOAD_WEIGHTS = { map: 2, terrain: 11, ground: 21, roads: 7, markings: 21, bridges: 3, houses: 1, props: 3, trees: 5, signs: 1, river: 10, cars: 5, paint: 3, gpu: 3 };
const LOAD_TOTAL = LOAD_STAGES.reduce((sum, s) => sum + LOAD_WEIGHTS[s], 0);

// step counts from 1; fraction is the share of the bar already done when the stage begins
export function loadProgress(stage) {
  const i = LOAD_STAGES.indexOf(stage);
  if (i < 0) throw new Error(`unknown load stage ${stage}`);
  const before = LOAD_STAGES.slice(0, i).reduce((sum, s) => sum + LOAD_WEIGHTS[s], 0);
  return { step: i + 1, of: LOAD_STAGES.length, fraction: before / LOAD_TOTAL };
}

// numbers follow the OS region, not the UI language; German without a region counts the Swiss way
export function numberLocale(lang, navLang) {
  if (navLang && navLang.includes('-')) return navLang;
  return lang === 'de' ? 'de-CH' : navLang || 'en';
}

// #695: every stage's line as the loading screen showed it, for About; counts[stage] = the formatted counts loadStage used
export function loadLines(t, counts) {
  return LOAD_STAGES.map((s) => t(`load_${s}`, counts[s] || {}));
}

// #238: ordered boot marks [name, t] -> each mark's ms since the previous one (the first mark is the baseline and yields nothing).
// Empty or one-mark input gives {}; a t that goes back means the caller marked out of order.
export function bootTimings(marks) {
  const times = {};
  for (let i = 1; i < marks.length; i++) {
    const [name, t] = marks[i], [, prev] = marks[i - 1];
    if (t < prev) throw new Error(`boot marks out of order at ${name}`);
    times[name] = Math.round(t - prev);
  }
  return times;
}
