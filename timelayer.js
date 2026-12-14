// #530: the 1952 time layer, pure helpers. Ctrl+Y toggles it; matched by letter like the plain-Y borders toggle (QWERTZ puts Y on KeyZ).
export function isEraKey(e) { return !!e.ctrlKey && (e.key || '').toLowerCase() === 'y'; }
export function eraAvailable(world) { return !!(world && world.era); }
export function clearExempt(buildings, keep) {
  let n = 0;
  for (const b of buildings) if (b.modern && keep(b)) { delete b.modern; n++; }
  return n;
}
// #1969: the one village whose 1952 houses are traced (world.era.houses). Outside it the GWR flag is not accurate, so
// 1952 shows nothing built there at all: every building outside becomes modern and takes the existing hidden path
// (mesh in ERA.group, collider off, no plate, off the minimap). eraOut marks that the flag came from the boundary and
// not from the register, so nothing that reads the building's age (facadeType) mistakes it for a post-1952 house.
export const ERA_VILLAGE = 'Sisseln';
export function hideOutsideVillage(buildings, outside) {
  let n = 0;
  for (const b of buildings) if (!b.modern && outside(b.rect[0], b.rect[1])) { b.modern = b.eraOut = true; n++; }
  return n;
}
export function eraShown(entry, on) { return !(on && entry.modern); }
// #1241: the interior of a modern building is gone in 1952, with its shell -- Bodenackerstrasse 6c's stair hall
export function hallGoneIn(on, building) { return !!(on && building && building.modern); }
// #530: a point is on a road gone in 1952 when a modern road covers it and no old one does (d = distance from the centre line, hw = half width).
export function roadGoneAt(hits) {
  const on = hits.filter(h => h.d <= h.hw);
  return on.length > 0 && on.every(h => h.modern);
}
export function eraRoads(roads, on) { return roads.filter(r => eraShown(r, on)); }
// #1149: the tutorial runs in today's layer only; 'armed' and 'racing' are the live states (not 'finished')
export function eraLockedBy(mode, state) {
  if (mode !== 'tutorial') return null;
  return state === 'armed' || state === 'racing' ? 'tutorial' : null;
}
// #1968: the 1952 mode drives a period car. Entering remembers the car in use and picks the Ente; leaving gives that car
// back, but only while the player is still in the Ente -- a car they picked in 1952 themselves stays.
export const ERA_CAR = 'duck';
export function eraCarIn(current) { return current.id === ERA_CAR ? null : { pick: ERA_CAR, remember: { ...current } }; }
export function eraCarOut(currentId, remembered) { return remembered && currentId === ERA_CAR ? { ...remembered } : null; }
// the Ente's file not arriving (a flaky fetch) must not cost the player their car: the generic fallback would leave 1952
// holding a car eraCarOut no longer recognises, so leaving gives nothing back. Their own remembered car comes back instead.
export function eraCarLost(failedId, remembered) { return remembered && failedId === ERA_CAR ? { ...remembered } : null; }
