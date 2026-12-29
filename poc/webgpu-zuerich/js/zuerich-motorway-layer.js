// PoC Zürich (#2809): when the motorway's look is built. Its plan needs the lane network (data/lanes.json, 0.9 MB), which a
// page far from any motorway with the car traffic off never loads. So the network is asked for by the first tile that has
// a motorway; tiles built before it arrives get their motorway added afterwards, a few milliseconds a turn, and every tile
// built after it gets it inside its own build (zuerich-tile-mesh.js). Pure: no three.js, no DOM (the page passes the
// builders in), so node --test can drive it.
import { createMotorway } from './zuerich-motorway.js';
import { MOTORWAY_ROADS } from './zuerich-motorway-mesh.js';

/** swissTLM3D's classes of the road tubes (data/tunnels.json) whose lanes are the lane network's class 0. */
const MOTORWAY_TUBES = new Set(['Autobahn', 'Autostrasse', 'Einfahrt', 'Ausfahrt']);
const SLICE_MS = 3;

const meetsBox = (box, pts) => pts.some(([x, z]) => x >= box.x0 - 20 && x <= box.x1 + 20 && z >= box.z0 - 20 && z <= box.z1 + 20);

/** Whether a tile (its record) has a motorway to draw: a road of a motorway class, or a motorway tube running through it. */
export function tileHasMotorway(record, view) {
  if ((record.data?.roads ?? []).some((road) => MOTORWAY_ROADS.has(road.cls))) return true;
  return (view.tunnels?.tunnels ?? []).some((tunnel) => tunnel.kind === 'road' && MOTORWAY_TUBES.has(tunnel.cls) && meetsBox(record.box, tunnel.pts ?? []));
}

/**
 * `view` the WorldView (gets `view.motorway` once the network is there), `loadNet()` resolves with the parsed lane network,
 * `light` the light profile, `attach(record, group)` a generator that adds the motorway to a built tile (attachMotorway of
 * zuerich-tile-mesh.js bound to the page's materials), `alive(record, group)` whether that tile is still shown.
 * - `built(record, group)`: the page calls it for every finished tile.
 * - `use(net)`: the network has arrived (whoever loaded it); queued tiles are worked off.
 * - `show(on)` / `shown`: every tile's `motorway` group on or off (the frame-time comparison), `stats()` for the tests.
 */
export function createMotorwayLayer({ view, loadNet, light = false, attach, alive, schedule = (fn) => setTimeout(fn, 0), now = () => performance.now() }) {
  const waiting = [];
  const groups = new Set();
  let loading = null;
  let running = null;
  let shown = true;
  let pumping = false;

  const adopt = (group) => {
    const motorway = (group.children ?? []).find((child) => child.name === 'motorway');
    if (!motorway) return;
    motorway.visible = shown;
    groups.add(group);
  };

  function pump() {
    pumping = false;
    const until = now() + SLICE_MS;
    while (now() < until) {
      if (!running) {
        const next = waiting.shift();
        if (!next) return;
        if (!alive(next.record, next.group)) continue;
        running = { ...next, steps: attach(next.record, next.group) };
      }
      if (running.steps.next().done) {
        adopt(running.group);
        running = null;
      }
    }
    if (running || waiting.length > 0) {
      pumping = true;
      schedule(pump);
    }
  }

  function use(net) {
    if (view.motorway) return;
    view.motorway = createMotorway(net, { light });
    if (!pumping) pump();
  }

  return {
    built(record, group) {
      if (view.motorway) {
        adopt(group);   // built with its motorway
        return;
      }
      if (!tileHasMotorway(record, view)) return;
      waiting.push({ record, group });
      // without the network the tiles keep their plain road
      loading ??= loadNet().then(use).catch((error) => console.warn('Motorway look: the lane network could not be loaded', error));
    },
    use,
    forget(group) { groups.delete(group); },
    show(on) {
      shown = Boolean(on);
      for (const group of groups) adopt(group);
    },
    get shown() { return shown; },
    stats: () => ({ loaded: Boolean(view.motorway), waiting: waiting.length + (running ? 1 : 0), tiles: groups.size, shown })
  };
}
