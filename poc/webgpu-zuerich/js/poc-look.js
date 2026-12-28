// PoC: pure helpers for the T (time of day), R (reset the car) and Shift+R (wet roads) keys; no three/tsl imports so node --test
// can load it. #1547: the Zürich copy moved wet roads to Shift+R (as Shift+F for the facades); plain R resets the car.
// #1983: "trocken" (Shift+R off) caps the preset's wetness at Mittag's own value, so the HUD's claim of a dry road is true at
// every time of day, not only at Mittag -- the other three presets kept standing water even with the wet look off.
// #2769: Shift+R has three steps now -- trocken, nass, Regen -- and rain implies wet roads; `look.wet` and `look.rain` stay the two
// flags the page, the repro link and the reports carry, the weather id is derived from them.
export const TIME_ORDER = ['golden', 'midday', 'twilight', 'midnight'];
export const WET_ROAD_WETNESS = 0.9;
export const DRY_ROAD_WETNESS = 0.08;

export const WEATHER_ORDER = ['dry', 'wet', 'rain'];
export const WEATHER_LABELS = Object.freeze({ dry: 'trocken', wet: 'nass', rain: 'Regen' });

export function nextWeather(id) {
  return WEATHER_ORDER[(WEATHER_ORDER.indexOf(id) + 1) % WEATHER_ORDER.length];
}

export function weatherOf(look) {
  if (look.rain) return 'rain';
  return look.wet ? 'wet' : 'dry';
}

export function lookOfWeather(id) {
  return { wet: id === 'wet' || id === 'rain', rain: id === 'rain' };
}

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
