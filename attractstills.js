// attractstills.js (#2071): the pictures that run behind the load box while the Hochrhein world is built -- which
// pictures, where each one pans to, and which of them is on screen at a given moment.
// Pure: no DOM (node --test imports it); game.js swaps the <img> sources and the classes.
// The pictures are real screenshots from the game, taken on the GPU browser; re-take them by hand after big graphics changes.

export const STILL_SECONDS = 4;     // how long one still is on screen, crossfade included
export const STILL_FADE = 1;        // the crossfade into the next one, at the end of those seconds

// from -> to is the Ken Burns move: x/y in per cent of the picture, scale as a factor. Each picture drifts its own way,
// so the sequence never looks like one long zoom.
export const ATTRACT_STILLS = [
  { src: 'assets/attract/plane-rhine.webp', from: { x: -2, y: 0, scale: 1.08 }, to: { x: 2, y: -1, scale: 1.16 } },
  { src: 'assets/attract/heli-holzbruecke.webp', from: { x: 2, y: -1, scale: 1.16 }, to: { x: -2, y: 1, scale: 1.06 } },
  { src: 'assets/attract/train.webp', from: { x: 0, y: 1, scale: 1.06 }, to: { x: 0, y: -2, scale: 1.18 } },
  { src: 'assets/attract/postauto-sisseln.webp', from: { x: 3, y: 0, scale: 1.14 }, to: { x: -3, y: 0, scale: 1.08 } },
  { src: 'assets/attract/ente-1952.webp', from: { x: -1, y: -1, scale: 1.05 }, to: { x: 2, y: 2, scale: 1.17 } },
  { src: 'assets/attract/cablecar-future.webp', from: { x: 0, y: -2, scale: 1.18 }, to: { x: 1, y: 1, scale: 1.06 } },
];

// The stills are Hochrhein pictures, so they show only while the Hochrhein world is the one being built. The light
// profile (weak devices) skips them and the tour behind the menu: a 3 GB tablet loads with its heap nearly full, and the
// tour ran there at 8 fps (#2200).
export const stillsShown = (regionId, profile) => regionId === 'hochrhein' && profile !== 'light';

const clamp01 = (v) => Math.min(1, Math.max(0, v));

// the slideshow at second t: which picture is on screen, which one comes next and how far the crossfade between them is
export function stillAt(t, count, seconds = STILL_SECONDS) {
  const cycle = count * seconds;
  const inCycle = ((t % cycle) + cycle) % cycle;
  const index = Math.floor(inCycle / seconds);
  return { index, next: (index + 1) % count, fade: clamp01((inCycle - index * seconds - (seconds - STILL_FADE)) / STILL_FADE) };
}
