// attractstills.js (#2071): the pictures that run behind the load box while the Hochrhein world is built -- which
// pictures, where each one pans to, and when the next one is due.
// Pure: no DOM (node --test imports it); game.js swaps the <img> sources and the classes.
// The pictures are real screenshots from the game, taken on the GPU browser; re-take them by hand after big graphics changes.

export const STILL_SECONDS = 4;     // how long one still is on screen, crossfade included
export const STILL_FADE = 1;        // the crossfade into the next one, at the end of those seconds
export const STILL_GRACE = 2;       // #2306: extra time to wait for a slow transitionend before moving on without it

// from -> to is the Ken Burns move: x/y in per cent of the picture, scale as a factor. All six zoom in and drift
// down (#2308, #2326): scaling about the centre pushes a lower-third subject away from the load box, and x moves at
// most 1 %, so a portrait phone's central slice keeps the subject.
export const ATTRACT_STILLS = [
  { src: 'assets/attract/plane-rhine.webp', from: { x: 0, y: 0, scale: 1.06 }, to: { x: 0, y: 1, scale: 1.14 } },
  { src: 'assets/attract/heli-holzbruecke.webp', from: { x: -1, y: 0, scale: 1.05 }, to: { x: 1, y: 1, scale: 1.13 } },
  { src: 'assets/attract/train.webp', from: { x: 1, y: 0, scale: 1.06 }, to: { x: -1, y: 1, scale: 1.15 } },
  { src: 'assets/attract/postauto-sisseln.webp', from: { x: 0, y: 0, scale: 1.05 }, to: { x: 0, y: 1, scale: 1.12 } },
  { src: 'assets/attract/ente-1952.webp', from: { x: 1, y: 0, scale: 1.04 }, to: { x: -1, y: 1, scale: 1.10 } },
  { src: 'assets/attract/cablecar-future.webp', from: { x: 0, y: 0, scale: 1.05 }, to: { x: 0, y: 1, scale: 1.10 } },
];

// The stills are Hochrhein pictures, so they show only while the Hochrhein world is the one being built. The light
// profile (weak devices) skips them and the tour behind the menu: a 3 GB tablet loads with its heap nearly full, and the
// tour ran there at 8 fps (#2200).
export const stillsShown = (regionId, profile) => regionId === 'hochrhein' && profile !== 'light';

// #2307: how the last still leaves. It holds until the tour's first scene has been playing for `frames` rendered
// frames (a count, not seconds: frames are 100-250 ms while the scene settles), then fades once. `maxHoldMs` is the
// way out when the tour never comes; `abandoned` is the player leaving the menu or a broken/held/failed tour.
export const STILL_HANDOVER = { frames: 4, maxHoldMs: 8000 };
export function stillsHandover({ heldMs, playFrames, abandoned }) {
  if (abandoned || playFrames >= STILL_HANDOVER.frames || heldMs >= STILL_HANDOVER.maxHoldMs) return 'fade';
  return 'hold';
}

// #2306: whether the current still's slot is over and it is time to step to the next one. A step is due once it has
// been held for `seconds`; it still waits for the outgoing picture's crossfade to be seen (outgoingDone) unless that
// takes longer than the grace period -- a block that froze the main thread past the fade's own duration already made
// the fade invisible, so there is nothing left to wait for.
export function stillAdvance({ changedAt, outgoingDone }, now, seconds = STILL_SECONDS) {
  const held = now - changedAt;
  if (held < seconds) return false;
  return outgoingDone || held >= seconds + STILL_FADE + STILL_GRACE;
}
