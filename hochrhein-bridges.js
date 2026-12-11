/* #1810: the Hochrhein's bridges (#1802): the registry of every deck the world can put a car on -- the OSM bridge and
   rail pieces with their broad-phase grid, or the hand-traced hero bridges where there is no layout -- plus the runtime
   pontoon decks and the planned future crossings, and the one hit test over all of them.
   Pure: no three.js, no DOM. game.js's world build fills the registries this returns (the deck, rail, abutment and
   Holzbrücke geometry is drawn from these objects); every "am I on a bridge" a game system asks comes out of here
   through WV. */
import { makeGrid, gridQuery, nearestOnPolyline, endFrame, pastEnd, bridgeAccepts, bridgeSurfaceAt } from './world.js';
import { pontoonHit } from './pontoon.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/**
 * The Hochrhein's bridges: the OSM decks, the hand-traced hero bridges, and the hit test over them.
 * @param {object} deps
 * @param {boolean} deps.hasLayout  the OSM layout is there, so the OSM decks decide and the hand bridges are empty
 * @param {Array<object>} deps.hand  the hand-traced bridges (`{ n, a, b, hw, deck, ramp, kind }`); len, ux, uz and rot
 *   are filled in here
 * @param {function(): boolean} deps.eraOn  1952 is on, so a modern deck is not there -- read on every query
 * @param {function(): boolean} deps.futureOn  the future state is on, so the planned crossings carry -- same
 * @param {function(): Array<object>} deps.futureDecks  the planned Rhine crossings, pontoon deck shaped
 * @param {function(): Array<object>} deps.pontoonDecks  the decks laid at runtime, one per player
 * @returns {object} the registries the world build fills and the queries over them
 */
export function createBridges({ hasLayout, hand, eraOn, futureOn, futureDecks, pontoonDecks }) {
  for (const b of hand) { b.len = Math.hypot(b.b[0] - b.a[0], b.b[1] - b.a[1]); b.ux = (b.b[0] - b.a[0]) / b.len; b.uz = (b.b[1] - b.a[1]) / b.len; b.rot = Math.atan2(b.uz, b.ux); }
  const OSM_BRIDGES = [], BRIDGE_GRID = makeGrid(32), RAIL_DECKS = [];
  function bridgeLocal(b, x, z) { const dx = x - b.a[0], dz = z - b.a[1]; return [dx * b.ux + dz * b.uz, -dx * b.uz + dz * b.ux]; }
  function bridgeProfile(b, t) { if (t < b.ramp) return b.deck * clamp(t / b.ramp, 0, 1); if (t > b.len - b.ramp) return b.deck * clamp((b.len - t) / b.ramp, 0, 1); return b.deck; }
  // #78: a chain piece does not reach past an end a neighbour continues (fade* === false), and an abutment stops at its bank top; without
  // this the endpoint clamp in nearestOnPolyline leaves a flat plateau hw past every end -- the step that threw the car off the Fridolinsbrücke.
  const ownsEnd = (b, x, z) => { const e = pastEnd(b.r.pts, x, z); return e === 0 || !(b.approach || b[e > 0 ? 'fade1' : 'fade0'] === false); };
  // #137: a hero span is drawn (deck, rails) on one straight chord, but its OSM pieces bend up to 1.55 m off it. A point between the
  // drawn rails is deck, measured against the chord, for the hero piece nearest to it (whose surface hAt draws there)
  function inHeroDeck(b, x, z, d) { const h = b.hero; if (!h) return false; const [t, s] = bridgeLocal(h, x, z); if (t < 0 || t > h.len || Math.abs(s) > h.hw) return false; return h.pcs.every(o => o === b || nearestOnPolyline(o.r.pts, x, z).d >= d); }
  // y: height of the asking object (car, camera target); OSM overpasses only count from 1.5 m below their deck upward, so a car on the
  // road underneath keeps its road. Placement code passes no y. Hand-traced bridges ignore y (nothing drives under them).
  function onBridge(x, z, y) {
    for (const d of pontoonDecks()) { const ph = pontoonHit(d, x, z, y); if (ph) return ph; }
    // #1686: the two planned Rhine crossings carry the pontoon deck shape, so the same hit test drives them -- but only
    // while the future state is on; today's world never sees them (the future decks are filled during the world build)
    if (futureOn()) for (const d of futureDecks()) { const h = pontoonHit(d, x, z, y); if (h) return { ...h, future: true }; }
    // an abutment (#78) is solid ground at any height: nothing drives under one, so a car or a J spot lands on it, not on the bank road it buries
    if (hasLayout) { let fill = null;
      for (const b of gridQuery(BRIDGE_GRID, x, z, 1)) {
        if (b.modern && eraOn()) continue;   // #530: this deck is not there in 1952
        // #227: past an open end of a generic deck the ground is fill (the bank road), not a flat deck plateau; a deck hit still wins
        if (b.kind === 'generic' && !b.approach) { const f = endFrame(b.r.pts, x, z); if (f.e !== 0) {
          const k = f.e > 0 ? 1 : 0, t = k ? b.len : 0;
          if (!fill && b['fade' + k] !== false && f.along <= Math.max(b.hw, b['reach' + k] || 0) && f.across <= b.hw && bridgeAccepts(bridgeSurfaceAt(b, t), y)) fill = { b, t, osm: true, fill: true };
          continue; } }
        const n = nearestOnPolyline(b.r.pts, x, z); if ((n.d <= b.hw || inHeroDeck(b, x, z, n.d)) && ownsEnd(b, x, z) && (b.approach || bridgeAccepts(bridgeSurfaceAt(b, n.t), y))) return { b, t: n.t, osm: true }; }
      return fill; }
    for (const b of hand) { const [t, s] = bridgeLocal(b, x, z); if (t >= -2 && t <= b.len + 2 && Math.abs(s) <= b.hw) return { b, t }; } return null; }
  return { hand, osm: OSM_BRIDGES, railDecks: RAIL_DECKS, grid: BRIDGE_GRID, bridgeLocal, bridgeProfile, onBridge };
}
