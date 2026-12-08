// #1572: the layout of a ground storey along a wall -- shops of whole bays, each with one door and panes between mullions, and
// the door of a ground storey without shops. Pure: no three.js, no DOM. Unit-tested with `node --test tests/*.test.mjs`.
// zuerich-buildings.js puts groundLayout() into the wall's `shop` vertex attribute and zuerich-facades.js draws from it with
// the same SHOP measures. Units m.
export const SHOP = {
  pier: 0.3,       // masonry at each end of a shop: two shops share a pier of twice this
  door: 1.05,      // the door leaf
  post: 0.09,      // the frame between door and glazing, and a mullion between two panes
  pane: 1.3,       // what a pane of the shop window aims for (so one pane is never two metres wide)
  target: 5.5,     // what a shop's width aims for
  minUnit: 2.6     // under this a shop has no room for a door and a pane
};
const MIN_GLAZING = 0.5;      // m: less than this beside the door stays frame
const PLAIN_DOOR_EVERY = 4;   // bays between two house doors on a long wall

const divisors = (count) => Array.from({ length: count }, (_, i) => i + 1).filter((d) => count % d === 0);

/**
 * How `bays` bays of `bayWidth` are shared among shops: { unitBays, units, unitWidth }. A shop is a whole number of bays, every
 * shop of a wall the same, as near SHOP.target wide as the bays allow and not under SHOP.minUnit unless the wall itself is.
 */
export function shopUnits(bays, bayWidth) {
  if (!(bays >= 1) || !(bayWidth > 0)) return { unitBays: 0, units: 0, unitWidth: 0 };
  const wide = divisors(bays).filter((d) => d * bayWidth >= SHOP.minUnit);
  const choices = wide.length ? wide : [bays];
  const unitBays = choices.reduce((best, d) => (Math.abs(d * bayWidth - SHOP.target) < Math.abs(best * bayWidth - SHOP.target) ? d : best));
  return { unitBays, units: bays / unitBays, unitWidth: unitBays * bayWidth };
}

/**
 * One shop `unitWidth` wide, measured from its left edge: { door: [x0, x1], glazing: [x0, x1], panes, paneWidth }. The door stands
 * beside the left pier, the glazing fills the rest up to the right pier in `panes` equal panes. A unit with no room for a door is
 * all pier (door and glazing null).
 */
export function shopFront(unitWidth) {
  if (!(unitWidth >= 2 * SHOP.pier + SHOP.door)) return { door: null, glazing: null, panes: 0, paneWidth: 0 };
  const door = [SHOP.pier, SHOP.pier + SHOP.door];
  const glazing = [door[1] + SHOP.post, unitWidth - SHOP.pier];
  const width = glazing[1] - glazing[0];
  const panes = width < MIN_GLAZING ? 0 : Math.max(1, Math.round(width / SHOP.pane));
  return { door, glazing, panes, paneWidth: panes ? width / panes : 0 };
}

/**
 * The doors of a ground storey without shops: { unitBays, doorBay } -- every group of `unitBays` bays has its door in bay
 * `doorBay` (from 0) and windows in the others. A wall of one bay keeps its window (doorBay -1).
 */
export function plainGround(bays) {
  if (!(bays >= 1)) return { unitBays: 0, doorBay: -1 };
  if (bays === 1) return { unitBays: 1, doorBay: -1 };
  const groups = divisors(bays).filter((d) => d >= 2);
  const unitBays = bays <= PLAIN_DOOR_EVERY + 1 ? bays : groups.reduce((best, d) => (Math.abs(d - PLAIN_DOOR_EVERY) < Math.abs(best - PLAIN_DOOR_EVERY) ? d : best));
  return { unitBays, doorBay: Math.floor((unitBays - 1) / 2) };
}

/**
 * What a wall of `bays` bays carries for its ground storey of kind `ground` ('shop' | 'plain' | 'arcade'): [unit width, panes]
 * for shops, [unit width, door bay] for a plain ground storey, [0, 0] where there is nothing to lay out.
 */
export function groundLayout(ground, bays, bayWidth) {
  if (ground === 'shop') {
    const { unitWidth } = shopUnits(bays, bayWidth);
    return unitWidth > 0 ? [unitWidth, shopFront(unitWidth).panes] : [0, 0];
  }
  if (ground === 'plain') {
    const { unitBays, doorBay } = plainGround(bays);
    return unitBays > 0 ? [unitBays * bayWidth, doorBay] : [0, 0];
  }
  return [0, 0];
}
