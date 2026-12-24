// #359: tree species. Pure: which of the species a tree is (a hash of its position, so a tree always looks the same),
// how each species is proportioned relative to its height h, and its crown colour. index.html turns this into geometry.
export const SPECIES = ['spruce', 'deciduous', 'birch', 'poplar', 'fruit'];   // #734: fruit = Hochstamm-Obstbaum (the Fricktal's Chriesibaum)
export const KINDS = ['single', 'edge', 'fill'];   // a scattered single tree, a tree on a forest edge, a tree inside a forest

export const SPECIES_WEIGHTS = {
  single: { spruce: 0.18, deciduous: 0.40, birch: 0.10, poplar: 0.12, fruit: 0.20 },
  edge:   { spruce: 0.32, deciduous: 0.36, birch: 0.22, poplar: 0.06, fruit: 0.04 },
  fill:   { spruce: 0.52, deciduous: 0.36, birch: 0.07, poplar: 0.05, fruit: 0 },
};

// crown/trunk as before, now scaled by h * heightFactor (a fruit tree is a small tree; the collider keeps h).
// bump: the crown's radial lumpiness (treegeo.js), 0 for the cone. colour: 2-3 HSL varieties, the first is the old colour;
// treeColour picks one by u3 and adds the per-tree jitter. #1062: autumn is the palette from September to November, the
// same lightness range as the green one, so the crowns sit in the scene's light as before; the spruce has none and stays green.
// #1302: winter (December to February) is the bare-twig palette of the same species; the spruce has none and stays green.
export const SPECIES_SHAPE = {
  spruce:    { crown: 'cone', crownY: 0.22, crownW: 0.33, crownH: 0.80, trunkH: 0.28, trunkW: 0.90, bump: 0,    heightFactor: 1,    colour: [[0.33, 0.45, 0.19], [0.41, 0.30, 0.22]] },
  deciduous: { crown: 'ball', crownY: 0.30, crownW: 0.46, crownH: 0.72, trunkH: 0.38, trunkW: 0.85, bump: 0.18, heightFactor: 1,    colour: [[0.27, 0.45, 0.30], [0.23, 0.40, 0.28], [0.21, 0.52, 0.37]],
               autumn: [[0.08, 0.65, 0.37], [0.13, 0.58, 0.38], [0.04, 0.56, 0.34], [0.17, 0.48, 0.33], [0.24, 0.42, 0.30]],   // orange, yellow, rusty red, yellow-green, still green
               winter: [[0.08, 0.14, 0.30], [0.07, 0.10, 0.27], [0.09, 0.18, 0.33]] },   // grey-brown, dark grey-brown, warm brown
  birch:     { crown: 'ball', crownY: 0.50, crownW: 0.27, crownH: 0.52, trunkH: 0.62, trunkW: 0.42, bump: 0.24, heightFactor: 1,    colour: [[0.21, 0.50, 0.40], [0.19, 0.46, 0.44]], trunk: 'birch',
               autumn: [[0.14, 0.62, 0.44], [0.13, 0.58, 0.42], [0.16, 0.50, 0.40]],   // bright yellow
               winter: [[0.10, 0.08, 0.40], [0.08, 0.06, 0.44]] },   // pale silvery twigs
  poplar:    { crown: 'ball', crownY: 0.14, crownW: 0.19, crownH: 0.90, trunkH: 0.26, trunkW: 0.70, bump: 0.10, heightFactor: 1,    colour: [[0.29, 0.42, 0.27], [0.26, 0.40, 0.30]],
               autumn: [[0.13, 0.55, 0.36], [0.12, 0.50, 0.34]],   // yellow
               winter: [[0.09, 0.12, 0.30], [0.08, 0.10, 0.27]] },   // grey-brown
  fruit:     { crown: 'ball', crownY: 0.26, crownW: 0.60, crownH: 0.56, trunkH: 0.34, trunkW: 1.15, bump: 0.22, heightFactor: 0.62, colour: [[0.25, 0.46, 0.33], [0.22, 0.42, 0.30]],
               autumn: [[0.10, 0.62, 0.36], [0.05, 0.58, 0.34], [0.13, 0.50, 0.35]],   // yellow-orange, red, yellow
               winter: [[0.07, 0.16, 0.28], [0.06, 0.12, 0.26]] },   // dark gnarled brown
};

// #1062: the months September to November (local time) are autumn; #1302: December to February are winter, the rest green
export function seasonFor(date) { const m = date.getMonth(); return m >= 8 && m <= 10 ? 'autumn' : m === 11 || m <= 1 ? 'winter' : 'green'; }

// #2581: the Settings choice, stored under SEASON_STORE -- a known value ('green' is "Summer", which also covers spring),
// else 'auto'. #2581 precedence: a valid ?season= wins, then this stored choice, then the date.
export const SEASONS = Object.freeze(['green', 'autumn', 'winter']);
export const SEASON_STORE = 'mm.season';
export function seasonChoiceFrom(stored) { return stored === 'auto' || SEASONS.includes(stored) ? stored : 'auto'; }
export function seasonFromQuery(search, date, stored = null) {
  const q = new URLSearchParams(search || '').get('season');
  if (SEASONS.includes(q)) return q;
  const choice = seasonChoiceFrom(stored);
  return choice === 'auto' ? seasonFor(date) : choice;
}

// #1302: in winter the species with a winter palette stand bare; the spruce (and every other season) never
export function isBare(species, season) { return season === 'winter' && !!SPECIES_SHAPE[species].winter; }

// the billboard style: a width factor on the one tree texture and a vertex tint, deciduous being today's billboard
const BILL = {
  spruce:    { w: 0.72, tint: [0.72, 0.86, 0.78] },
  deciduous: { w: 1,    tint: [1, 1, 1] },
  birch:     { w: 0.66, tint: [1, 1, 0.82] },
  poplar:    { w: 0.48, tint: [0.88, 1, 0.86] },
  fruit:     { w: 0.78, tint: [1, 0.96, 0.86] },
};
// #1062: the autumn billboard tints, one picked per tree. They multiply the green texture (linear, so the red goes well
// above 1 to reach the texture's green level and the tree keeps its brightness); the spruce has none and stays green.
const BILL_AUTUMN = {
  deciduous: [[4.5, 0.5, 0.3], [4.5, 1.0, 0.3], [4.6, 0.45, 0.3], [2.2, 1.0, 0.35], [1, 1, 1]],   // orange, yellow, rusty red, yellow-green, still green
  birch:     [[4.5, 1.05, 0.3], [4.0, 1.0, 0.35]],
  poplar:    [[4.0, 0.95, 0.3], [3.6, 1.0, 0.35]],
  fruit:     [[4.5, 0.6, 0.3], [4.6, 0.45, 0.3], [4.5, 0.9, 0.3]],
};

// a 2-D integer hash of the position at 0.1 m, so float noise never flips a species
export function treeHash(x, z) {
  let h = Math.imul(Math.round(x * 10) | 0, 0x27d4eb2d) ^ Math.imul(Math.round(z * 10) | 0, 0x165667b1);
  h = Math.imul(h ^ h >>> 15, 0x85ebca6b); h = Math.imul(h ^ h >>> 13, 0xc2b2ae35);
  return ((h ^ h >>> 16) >>> 0) / 4294967296;
}

export function treeSpecies(x, z, kind) {
  const w = SPECIES_WEIGHTS[kind];
  if (!w) throw new Error(`Unknown tree kind '${kind}'`);
  let u = treeHash(x, z);
  for (const s of SPECIES) { u -= w[s]; if (u < 0) return s; }
  return SPECIES[SPECIES.length - 1];
}

export function treeParts(species, h) {
  const S = SPECIES_SHAPE[species], e = h * S.heightFactor;
  return { crown: { kind: S.crown, y: S.crownY * e, sx: S.crownW * e, sy: S.crownH * e }, trunk: { kind: S.trunk || 'bark', sx: S.trunkW * e, sy: S.trunkH * e } };
}

// u1, u2, u3 in [0, 1): u3 picks the variety and nudges the saturation +-0.06; hue +-0.04 and lightness +0..0.12 as before.
// #1062: season 'autumn' picks from the species' autumn palette where it has one; #1302: 'winter' the same with the twig palette
export function treeColour(species, u1, u2, u3 = 0, season = 'green') {
  const S = SPECIES_SHAPE[species], pal = (season === 'autumn' || season === 'winter') && S[season] ? S[season] : S.colour, i = Math.min(pal.length - 1, Math.floor(u3 * pal.length)), f = u3 * pal.length - i;
  const [h, s, l] = pal[i];
  return [h + (u1 - 0.5) * 0.08, Math.min(1, Math.max(0, s + (f - 0.5) * 0.12)), l + u2 * 0.12];
}

// #734: a forest tile draws its fine crowns within fineIn m of the camera and its coarse ones beyond coarseOut; in between it keeps its tier
export const LOD = { fineIn: 700, coarseOut: 800 };
// #2203: cull (the light profile's treeCull, Infinity in full) hides a tile past it ('gone'), with a 50 m hysteresis
// band so a tile right at the cull distance never flickers in and out as the camera jitters.
export function lodTier(dist, tier, cull = Infinity) {
  if (dist > cull) return 'gone';
  if (tier === 'gone' && dist > cull - 50) return 'gone';
  if (dist < LOD.fineIn) return 'fine';
  if (dist > LOD.coarseOut) return 'coarse';
  if (tier === 'gone') return 'coarse';   // a jump (e.g. jumpTo) can land here directly; 'gone' is not a real tier to keep
  return tier;
}

// #1062: in autumn u in [0, 1) picks one of the species' autumn tints; otherwise the species' one billboard style as before
export function billShape(species, season = 'green', u = 0) {
  const b = BILL[species], tints = season === 'autumn' && BILL_AUTUMN[species];
  if (!tints) return b;
  return { w: b.w, tint: tints[Math.min(tints.length - 1, Math.floor(u * tints.length))] };
}

// #1062: the billboard's two tints: the crown texels take the season's tint, the trunk texels keep the species' green-season
// tint, so an autumn tree keeps its brown trunk (index.html's billboard shader tells the texels apart)
// #1302: in winter a bare species' whole billboard is bare-tree texture, so its trunk tint goes white and the twigs stay brown
export function billTints(species, season, u) { return { crown: billShape(species, season, u).tint, trunk: isBare(species, season) ? [1, 1, 1] : billShape(species).tint }; }
