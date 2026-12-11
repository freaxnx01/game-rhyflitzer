// settings.js (#842): the settings dialog's pure rules. No DOM, so node --test imports it.
export const SETTINGS_STORE = Object.freeze({ sound: 'mm.sound', soundVol: 'mm.soundVol', engineVol: 'mm.engineVol', fxVol: 'mm.fxVol', gfx: 'mm.gfx', mouse: 'mm.mouseSens' });
export const SOUND_VOLUME = Object.freeze({ min: 0, max: 10, start: 10 });   // 10 = today's fixed effects level
export const soundOnFrom = (stored) => stored !== '0';
export function soundVolFrom(stored) {
  const n = Number(stored);
  return stored !== null && stored !== '' && Number.isInteger(n) && n >= SOUND_VOLUME.min && n <= SOUND_VOLUME.max ? n : SOUND_VOLUME.start;
}
export const soundGain = (on, vol) => (on ? (vol / SOUND_VOLUME.max) ** 2 : 0);   // the radio's square law (radio.js trackGain)
// #546: Engine and Effects each have their own level. A profile from before the split has neither key, so both start at
// the one level the player had set (mm.soundVol) -- a lowered sound stays lowered, it is not reset to 10
export function levelFrom(stored, seed) {
  const n = Number(stored);
  return stored !== null && stored !== '' && Number.isInteger(n) && n >= SOUND_VOLUME.min && n <= SOUND_VOLUME.max ? n : soundVolFrom(seed);
}
// #546: the graphics quality -- a cap over the style for a weak device, not a third style. High is today's rendering
export const QUALITY_TIERS = Object.freeze(['high', 'medium', 'low']);
export const qualityFrom = (stored) => (QUALITY_TIERS.includes(stored) ? stored : QUALITY_TIERS[0]);
// pixel = the cheapest of the style's own ratio and the tier's cap (a cap never raises it); the Low shadow map stays 1024
// (unused while the shadows are off, and it saves a realloc when the player goes back up to Medium)
const TIERS = {
  high: { pixelCap: Infinity, shadows: true, shadowMap: 2048, far: 4200, trees: true, minDensity: 0 },
  medium: { pixelCap: 1, shadows: true, shadowMap: 1024, far: 2500, trees: true, minDensity: 0 },
  low: { pixelCap: 0.75, shadows: false, shadowMap: 1024, far: 1500, trees: false, minDensity: 0.0016 },   // the fog hides the 1500 m far-plane cut
};
export function qualityLook(style, tier) {
  const t = TIERS[qualityFrom(tier)];
  return { pixel: Math.min(style.pixel, t.pixelCap), shadows: style.shadows && t.shadows, shadowMap: t.shadowMap, far: t.far, trees: t.trees ? style.trees : 'none', minDensity: t.minDensity };
}
// #546: how fast looking around on foot is, 1-10; 5 is WALKER.mouse, today's speed
export const MOUSE_SENS = Object.freeze({ min: 1, max: 10, start: 5 });
export function mouseSensFrom(stored) {
  const n = Number(stored);
  return stored !== null && stored !== '' && Number.isInteger(n) && n >= MOUSE_SENS.min && n <= MOUSE_SENS.max ? n : MOUSE_SENS.start;
}
export const mouseFactor = (base, n) => base * n / MOUSE_SENS.start;
const PASS = new Set(['Tab', 'Enter', 'NumpadEnter', 'Space', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown']);
export function settingsKeyAction(e) { if (e.code === 'Escape') return 'back'; return PASS.has(e.code) ? 'pass' : 'ignore'; }
export const musicCaptionKey = (inRun) => (inRun ? 'setMusicRadio' : 'setMusicMenu');
export const musicShownOn = (r) => (r.inRun ? r.on : r.menuOn);   // #1118: the Music switch and #musicbtn both show what RADIO.cmd('power') flips
