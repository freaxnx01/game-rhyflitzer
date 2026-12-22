// PoC: pure helpers for the T (time of day), R (reset the car) and Shift+R (wet roads) keys; no three/tsl imports so node --test
// can load it. #1547: the Zürich copy moved wet roads to Shift+R (as Shift+F for the facades); plain R resets the car.
// #1983: "trocken" (Shift+R off) caps the preset's wetness at Mittag's own value, so the HUD's claim of a dry road is true at
// every time of day, not only at Mittag -- the other three presets kept standing water even with the wet look off.
export const TIME_ORDER = ['golden', 'midday', 'twilight', 'midnight'];
export const WET_ROAD_WETNESS = 0.9;
export const DRY_ROAD_WETNESS = 0.08;

export function nextTimePreset(id) {
  const index = TIME_ORDER.indexOf(id);
  if (index === -1) return TIME_ORDER[0];
  return TIME_ORDER[(index + 1) % TIME_ORDER.length];
}

export function roadWetness(presetWetness, wet) {
  return wet ? Math.max(presetWetness, WET_ROAD_WETNESS) : Math.min(presetWetness, DRY_ROAD_WETNESS);
}

export function isLookKey(event) {
  if (event.ctrlKey || event.metaKey || event.altKey || event.repeat) return null;
  if (event.code === 'KeyT') return 'time';
  if (event.code === 'KeyR') return event.shiftKey ? 'wet' : 'reset';
  return null;
}
