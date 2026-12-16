// roleseal.js (#2150): merge a role as soon as its last part is pushed, not every role at the end of the build --
// the part lists of all roles held at once were the world-build memory peak. Pure: build(role, list) comes in.
export const SEALED = Object.freeze([]);   // a sealed role's list: a late push throws instead of being lost
export function assertOpen(list, role) {
  if (list === SEALED) throw new Error(`push: the ${role} role was already merged (roleseal.js); move its seal point after this push`);
}
export function createRoleSeal(build) {
  const meshes = new Map();   // layer -> Map(role -> mesh)
  const of = (layer) => meshes.get(layer) || meshes.set(layer, new Map()).get(layer);
  return {
    seal(layers, roles = null) {
      for (const layer of layers) for (const role of roles || Object.keys(layer)) {
        const list = layer[role];
        if (!list || list === SEALED) continue;
        of(layer).set(role, build(role, list));
        layer[role] = SEALED;   // replaced, never deleted: for...in keeps the first-push order
      }
    },
    take(layer, role) {
      const list = layer[role], mesh = list === SEALED ? of(layer).get(role) : build(role, list);
      of(layer).delete(role); delete layer[role];
      return mesh;
    },
  };
}
