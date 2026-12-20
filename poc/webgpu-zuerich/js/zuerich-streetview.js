// #2162: the Street View link of the Zürich PoC. Pure: no three.js, no DOM. The target composes the existing conversion
// (debug.js: world to LV95 to WGS84) and URL builder -- no second implementation; the wiring lives in main.js.
import { debugPosition, streetViewUrl } from '../../../debug.js';
import { bearingDeg } from './zuerich-map-math.js';

export const STREETVIEW_KEY = 'KeyG';
/** Whether `event` is the plain G that opens Street View: no Ctrl/Alt/Meta, not a held key. */
export function isStreetViewKey(event) {
  return event.code === STREETVIEW_KEY && !event.ctrlKey && !event.metaKey && !event.altKey && !event.repeat;
}

/**
 * The Street View target at `car`'s position and heading (as the debug window sees it: `flight.viewpoint`, the car or the
 * flying camera), or null without an LV95 origin. The URL is keyless (Google Maps URLs API).
 */
export function streetViewTarget(origin, car) {
  const spot = debugPosition(origin, car.root.position.x, car.root.position.z);
  if (spot.lat === null || spot.lon === null) return null;
  return { url: streetViewUrl(spot.lat, spot.lon, bearingDeg(car.heading)) };
}
