// menugroups.js (#2492): the four-tile start menu's pure rules -- the button-to-tile map and the tile's
// hidden/disabled/NEW state derived from its sub-row buttons. No DOM, no three.js, so node --test imports it.

// which buttons sit in which group tile's sub-row; Cruise, Tutorial and the multiplayer tile lead no sub-row
export const MENU_GROUPS = { challenges: ['startbtn', 'blitzbtn', 'huntbtn', 'viewbtn', 'deliverybtn'], time: ['erabtn', 'futurebtn'] };

export function groupOf(id) {
  for (const [name, ids] of Object.entries(MENU_GROUPS)) if (ids.includes(id)) return name;
  return null;
}

// a tile is hidden with all its children hidden; disabled when all visible children are, showing the first
// visible child's tooltip; NEW while any visible child is (#2051)
export function tileState(children) {
  const visible = children.filter(c => !c.hidden);
  if (!visible.length) return { hidden: true, disabled: false, isNew: false, title: '' };
  const disabled = visible.every(c => c.disabled);
  return { hidden: false, disabled, isNew: visible.some(c => c.isNew), title: disabled ? visible[0].title : '' };
}

// the sub-row a start mode's button opens, or null when the button leads no sub-row
export function groupToOpen(buttonId) {
  return groupOf(buttonId);
}

// clicking a group tile: the open row's tile closes it, any other opens it alone
export function toggleGroup(open, name) {
  return open === name ? null : name;
}
