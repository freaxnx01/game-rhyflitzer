// #1551 Task 17: the facade mode (Shift+F: photo, derived, procedural) of every loaded buildings layer. Pure: it only toggles the
// `visible` of the three wall sets a layer names in userData.facadeSets (zuerich-buildings.js), so node can load it.

export const FACADE_MODES = ['photo', 'derived', 'procedural'];

/**
 * #1572: shows the wall sets of facade `mode` ('photo' | 'derived' | 'procedural'). The photo band fades out near the camera and
 * the derived walls show under it (shownWallSet).
 */
export function applyFacadeMode(facadeSets, mode) {
  if (!FACADE_MODES.includes(mode)) throw new Error(`unknown facade mode: ${mode}`);
  facadeSets.photo.visible = mode === 'photo';
  if (facadeSets.derived) facadeSets.derived.visible = mode !== 'procedural';
  for (const mesh of facadeSets.proceduralOfDerived) mesh.visible = mode === 'procedural';
}

/**
 * #1551: the facade mode across every loaded buildings layer (Shift+F). `register(group)` (a buildTileBuildings group) gives it the
 * current mode at once, `unregister(id)` lets it go, `set(mode)` switches every registered group.
 */
export function createFacadeSwitch(initial = 'derived') {
  const groups = new Map();
  let mode = initial;
  return {
    get mode() { return mode; },
    register(group) {
      groups.set(group.userData.id, group);
      applyFacadeMode(group.userData.facadeSets, mode);
    },
    unregister(id) {
      groups.delete(id);
    },
    set(next) {
      if (!FACADE_MODES.includes(next)) throw new Error(`unknown facade mode: ${next}`);
      mode = next;
      for (const group of groups.values()) applyFacadeMode(group.userData.facadeSets, mode);
    }
  };
}
