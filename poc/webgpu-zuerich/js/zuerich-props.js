// PoC Zürich (#2780): the solid props of the street -- lamp posts and masts, tree trunks, signal masts, bridge piers -- as car
// obstacles. Pure: no three.js, no DOM. Each drawing module (zuerich-roads.js, zuerich-trees.js, zuerich-signal-mesh.js,
// zuerich-bridge-mesh.js) lists the props it just drew, from the very data and ground it drew them from; this module indexes
// them per tile and answers the car's `propRingsNear` (zuerich-worldview.js) with the rings of those on its level.
//
// A prop is `{ x, z, r, y0, y1 }`: the drawn trunk's or post's foot radius, and its foot and top height in world metres (a
// tree's crown and a lamp's arm hang above the car and are not part of it). A pier gives its drawn `corners` (a ring) instead
// of a radius, and may stand any depth below a car on the deck above (`below: Infinity`: the deck over it is not its top).
import { makeGrid, gridAdd, gridItems } from '../../../world.js';
import { lampDepth, LAMP_ON_ROAD } from './zuerich-geom.js';

export const PROP_CELL = 16;   // m: the cells of a tile's prop grid
export const BODY_TOP = 1.5;   // m over the car's ground: a prop whose foot is higher hangs over it (a tree on the hill over a tunnel)
export const BODY_STEP = 0.3;  // m over the car's ground a prop's top must reach to be in the way
export const FOOT_BELOW = 3;   // m: a prop whose foot stands deeper than this under the car is on a street below it (a lamp under a deck)
const SIDES = 6;               // the drawn lamp posts, signal masts and park trunks are six-sided tubes (the forest's five: close enough)
const ON_ROAD_REACH = 12;      // m: the roads whose ribbons are asked whether a prop stands on a carriageway

/** The ring of a prop as pushOutOfRings reads it: its drawn corners, else a regular polygon of its radius. Made once, kept on the prop. */
export function propRing(prop) {
  if (prop.ring) return prop.ring;
  const ring = prop.corners
    ? prop.corners.map(([x, z]) => [x, z])
    : Array.from({ length: SIDES }, (_, k) => [prop.x + prop.r * Math.cos((2 * Math.PI * k) / SIDES), prop.z + prop.r * Math.sin((2 * Math.PI * k) / SIDES)]);
  ring.prop = prop;
  prop.ring = ring;
  return ring;
}

/** Whether a car whose ground is `y` meets the prop: its top above the car's step height, its foot under the car's roof and not far under its ground. */
export function onCarLevel(prop, y) {
  return prop.y1 > y + BODY_STEP && prop.y0 < y + BODY_TOP && prop.y0 > y - (prop.below ?? FOOT_BELOW);
}

/**
 * Whether the prop stands on a carriageway: its foot deeper than LAMP_ON_ROAD inside the ribbon of a drivable ground road of
 * `roads` (the rule the lamps are placed by, lampDepth). Such a prop is no car obstacle: a car cannot drive round it, so it would be
 * an unfair wall in a street. A prop on a deck (y0 over its ground) is never on the ground's road.
 */
export function propOnRoad(prop, roads) {
  const ground = roads.filter((road) => (road.layer ?? 0) >= 0);
  return (lampDepth(prop, ground)?.depth ?? -Infinity) > LAMP_ON_ROAD;
}

const reachOf = (props) => {
  const box = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity };
  for (const prop of props) {
    const r = prop.corners ? Math.max(...prop.corners.map(([x, z]) => Math.hypot(x - prop.x, z - prop.z))) : prop.r;
    box.x0 = Math.min(box.x0, prop.x - r); box.x1 = Math.max(box.x1, prop.x + r);
    box.z0 = Math.min(box.z0, prop.z - r); box.z1 = Math.max(box.z1, prop.z + r);
  }
  return box;
};

/**
 * The index of one tile's props: `{ count, box (the extent of the props, for the tile's own test), near(x, z, r, y, roadsNear),
 * props }`. `near` gives the rings of the props within `r` of (x, z) (their own size counted) on the car's level `y`, each
 * ring with `ring.prop`. A prop is asked once whether it stands on a carriageway (propOnRoad against `roadsNear(x, z, r)`, the
 * roads the world has by then), and the answer is kept: it costs nothing for the props the car never comes near, and the tile's
 * neighbours are loaded by the time the car is close. Without `roadsNear` every prop is solid.
 */
export function createPropIndex(props) {
  const grid = makeGrid(PROP_CELL);
  for (const prop of props) {
    const r = prop.corners ? Math.max(...prop.corners.map(([x, z]) => Math.hypot(x - prop.x, z - prop.z))) : prop.r;
    prop.reach = r;
    gridAdd(grid, prop.x - r, prop.z - r, prop.x + r, prop.z + r, prop);
  }
  return {
    count: props.length,
    box: reachOf(props),
    props,
    near(x, z, r, y, roadsNear = null) {
      const rings = [];
      for (const prop of gridItems(grid, x, z, r)) {
        if (Math.hypot(prop.x - x, prop.z - z) > r + prop.reach || !onCarLevel(prop, y)) continue;
        if (prop.onRoad === undefined) prop.onRoad = roadsNear ? propOnRoad(prop, roadsNear(prop.x, prop.z, ON_ROAD_REACH)) : false;
        if (!prop.onRoad) rings.push(propRing(prop));
      }
      return rings;
    }
  };
}
