// #1493: the PoC's debug window, after the game's (game.js, #39): position with LV95 and WGS84, the building next to
// the car with the numbers the PoC draws it from, fps, map links, click to copy. The pure parts are debug.js (the game's)
// and zuerich-building-facts.js. Toggled by F3 or Ctrl+D (isDebugKey) and `?debug=1`.
import { debugFromQuery, debugPosition, positionLines, fpsLine, gpuLine, mapUrls, copyText } from '../../../debug.js';
import { heightAt } from './zuerich-geom.js';
import { bearingDeg } from './zuerich-map-math.js';
import { buildingFacts, buildingLines, nearestBuilding, ringCentre } from './zuerich-building-facts.js';

const REFRESH_MS = 250;
const NOTE_MS = 1500;

/** `car` gives root.position and heading; `renderer` is read for its info counts. */
export function createDebugPanel({ origin, slice, terrain, gwr, car, renderer }) {
  const panel = document.getElementById('debug');
  const text = document.getElementById('debugtext');
  const links = document.getElementById('debuglinks');
  const note = document.getElementById('debugnote');
  const fps = { frames: 0, since: 0, value: 0, ms: 0 };
  let on = false;
  let lastRefresh = 0;
  let lines = [];

  const here = () => ({ x: car.root.position.x, z: car.root.position.z });
  const ground = (x, z) => heightAt(terrain, x, z);

  function buildingSection({ x, z }) {
    const found = nearestBuilding(slice.buildings, x, z);
    if (!found) return buildingLines(null, null);
    const [cx, cz] = ringCentre(found.building.ring);
    return buildingLines(found, buildingFacts(found.building, ground(cx, cz), { gwr, ground }));
  }

  function renderSection() {
    const info = renderer.info;
    // with the post-processing pipeline the counts can be empty; show them only when the renderer reports triangles
    const gpu = info && info.render && info.memory && info.render.triangles > 0 ? [gpuLine(info)] : [];
    return [fpsLine(fps.value, fps.ms), ...gpu];
  }

  function refresh(now) {
    lastRefresh = now;
    const spot = here();
    const position = debugPosition(origin, spot.x, spot.z);
    lines = [
      ...positionLines(position, car.root.position.y, bearingDeg(car.heading)),
      ...buildingSection(spot),
      ...renderSection()
    ];
    text.replaceChildren(...lines.map((line) => {
      const el = document.createElement('div');
      el.textContent = line;
      return el;
    }));
  }

  function countFrame(now) {
    if (fps.frames === 0) fps.since = now;
    fps.frames++;
    const span = now - fps.since;
    if (span < 1000) return;
    fps.value = (fps.frames * 1000) / span;
    fps.ms = span / fps.frames;
    fps.frames = 0;
  }

  function flash(message) {
    note.textContent = message;
    setTimeout(() => { note.textContent = ''; }, NOTE_MS);
  }

  function copy() {
    if (!navigator.clipboard) return flash('Kopieren nicht möglich');
    navigator.clipboard.writeText(copyText(lines)).then(() => flash('kopiert'), () => flash('Kopieren nicht möglich'));
  }

  function openMap(kind) {
    const spot = here();
    const urls = mapUrls(debugPosition(origin, spot.x, spot.z), bearingDeg(car.heading));
    if (urls) window.open(urls[kind], '_blank', 'noopener');
  }

  links.hidden = !origin;
  panel.addEventListener('click', copy);
  // the buttons open a map instead of copying, and drop focus so Enter / Space can't click them again
  links.addEventListener('click', (event) => {
    event.stopPropagation();
    const button = event.target.closest('button[data-map]');
    if (!button) return;
    openMap(button.dataset.map);
    button.blur();
  });

  function set(value) {
    on = value;
    panel.hidden = !on;
    fps.frames = 0;
    lastRefresh = 0;
  }
  if (debugFromQuery(location.search)) set(true);

  return {
    get on() {
      return on;
    },
    toggle: () => set(!on),
    /** Once per frame: counts frames and refreshes the lines every 250 ms while open. */
    tick(now) {
      if (!on) return;
      countFrame(now);
      if (now - lastRefresh >= REFRESH_MS) refresh(now);
    }
  };
}
