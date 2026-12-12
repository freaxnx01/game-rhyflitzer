// #609: the info plaque at every hideout object room's portal -- pure numbers, no three.js, no DOM: where the plaque stands
// (mirrored to the left of the lane, as the Enterprise dedication and the Ferris sign stand on the right), whether the player
// is close enough for E, and the object's Wikipedia URL in the game's language. game.js builds the panel like the dedication
// plaque and wires E to the link. Unit-tested with `node --test tests/roominfo.test.mjs`.
//
// a / b are portal-relative metres (a into the room, b to the right driving in -- negative, so the plaque stands left of the
// lane and the lane stays drivable), w x h the panel, its lower edge `lift` over the floor, `depth` its thickness. reach: how
// close the walker (foot) or a slow car (car, below speed m/s) must come for the 'wiki' context action.
export const INFO = { a: 45, b: -14, w: 8, h: 4.5, lift: 1.2, depth: 0.4, reach: { foot: 5, car: 9, speed: 2 } };

// the same maths as enterprise.js's dedicationPlacement, mirrored to the other side of the lane: one box collider, its front
// to the way in
export function infoPlacement(room, cfg = INFO) {
  const [px, pz] = room.portal.c, { f, v } = room.frame;
  const x = px + f[0] * cfg.a + v[0] * cfg.b, z = pz + f[1] * cfg.a + v[1] * cfg.b;
  const colliders = [{ x, z, hw: cfg.depth / 2 + 0.2, hd: cfg.w / 2, c: f[0], s: f[1], h: room.y + cfg.lift + cfg.h }];
  return { x, z, y: room.y, face: Math.atan2(-f[1], -f[0]), colliders };
}

// is the player within `reach` metres of the plaque's centre?
export const infoInReach = (info, x, z, reach) => Math.hypot(x - info.x, z - info.z) <= reach;

// the object's Wikipedia article in the game's language, falling back to English; ( ) stay readable, %3A becomes : again
// (Star_Trek:_Deep_Space_Nine)
export function wikiUrl(wiki, lang) {
  const de = lang === 'de' && wiki.de;
  return `https://${de ? 'de' : 'en'}.wikipedia.org/wiki/${encodeURIComponent(de ? wiki.de : wiki.en).replace(/%3A/g, ':')}`;
}
