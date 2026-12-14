// #1788: a building under a rail-bridge deck (the Im Viadukt arches) was drawn as a gable house the rails ran through --
// swissSURFACE3D measures the deck there, not the arch roofs beneath it. A building with enough bridge-track samples inside its
// footprint is drawn flat up to the deck's underside instead. Pure: no three.js, no DOM, so node --test can load it.
import { TRACK } from './zuerich-rail.js';
import { MIN_HEIGHT, ringCentre } from './zuerich-building-facts.js';
import { pointInRing } from './zuerich-geom.js';

export const MIN_DECK_SAMPLES = 2;

/** The seat heights (`ys[i]`) of every `kind: 'bridge'` track's samples (`pts[i]`) in `tracks` that lie inside `ring`. */
export function deckSamplesIn(ring, tracks) {
  const ys = [];
  for (const track of tracks) {
    if (track.kind !== 'bridge') continue;
    track.pts.forEach(([x, z], i) => { if (pointInRing(x, z, ring)) ys.push(track.ys[i]); });
  }
  return ys;
}

/**
 * `building` unchanged when fewer than MIN_DECK_SAMPLES of `tracks`' bridge samples lie inside its footprint; `null` when the
 * deck's underside leaves less than MIN_HEIGHT of clearance over the ground (`groundAt`, at the footprint's centre); else a copy
 * drawn flat up to the deck's underside (the lowest of those samples, minus TRACK.slab).
 */
export function underDeck(building, tracks, groundAt) {
  const samples = deckSamplesIn(building.ring, tracks);
  if (samples.length < MIN_DECK_SAMPLES) return building;
  const ground = groundAt(...ringCentre(building.ring));
  const clearance = Math.min(...samples) - TRACK.slab - ground;
  if (clearance < MIN_HEIGHT) return null;
  return { ...building, roof: 'flat', h: Math.round(clearance * 10) / 10, rh: 0, deck: true };
}

/** underDeck over every building: { buildings (dropped ones left out, the rest in order), changed: ids, dropped: ids }. */
export function underDeckAll(buildings, tracks, groundAt) {
  const changed = [];
  const dropped = [];
  const out = [];
  for (const building of buildings) {
    const result = underDeck(building, tracks, groundAt);
    if (result === null) { dropped.push(building.id); continue; }
    if (result !== building) changed.push(building.id);
    out.push(result);
  }
  return { buildings: out, changed, dropped };
}
