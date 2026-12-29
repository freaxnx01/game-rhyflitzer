// #1493: the PoC's debug window, after the game's (game.js, #39): position with LV95 and WGS84, the building next to
// the car with the numbers the PoC draws it from, fps, map links, click to copy. The pure parts are debug.js (the game's)
// and zuerich-building-facts.js. Toggled by F3 or Ctrl+D (isDebugKey) and `?debug=1`.
import { debugFromQuery, debugPosition, positionLines, fpsLine, gpuLine, mapUrls, copyText } from '../../../debug.js';
import { bearingDeg } from './zuerich-map-math.js';
import { buildingFacts, buildingLines, nearestBuilding, ringCentre, directionWord } from './zuerich-building-facts.js';
import { createBuildingMark } from './zuerich-building-mark.js';
import { STREET_REACH, streetAt, placeLines, frameAreaLine, nearbyLandmarks } from './zuerich-debug-place.js';
import { roadGapLine } from './zuerich-road-gap.js';
import { groundGapLine } from './zuerich-ground-grid.js';
import { createLandmarkLabels } from './zuerich-landmark-labels.js';

const REFRESH_MS = 250;
const NOTE_MS = 1500;
const BUILDING_REACH = 80;   // m: the nearest building is looked for this far round the car (the tiles' own ring index answers)

const PHASE_WORDS = { red: 'rot', redAmber: 'rot-gelb', amber: 'gelb', green: 'grün' };

/** The traffic-light line: the nearest set within reach with its phase, the main axis / the cross axis / the pedestrians. */
export function signalLine({ id, distance, phase }) {
  return `Ampel ${id} · ${distance.toFixed(0)} m · ${PHASE_WORDS[phase.axis0]} / ${PHASE_WORDS[phase.axis1]} / Fussgänger ${PHASE_WORDS[phase.ped]}`;
}

/** The tile line: the tile the car is on, what is loaded and queued, how long the last build step took, the vertices drawn. */
export function tileLine(info) {
  const vertices = info.vertices >= 1e6 ? `${(info.vertices / 1e6).toFixed(1)} Mio.` : `${Math.round(info.vertices / 1000)} k`;
  return `Kachel ${info.id ?? '-'} · ${info.loaded} geladen, ${info.queued} wartend · Bau ${info.buildMs.toFixed(0)} ms · ${vertices} Eckpunkte`;
}

/**
 * `car` gives root.position and heading; `renderer` is read for its info counts; `scene` and `camera` carry the building mark.
 * `view` is the tiled world (heightAt, buildingsNear), `gwrFor(building)` the GWR rows of the tile the building is homed in,
 * `tileInfo()` { id, loaded, queued, buildMs, vertices } what the streamer holds. #1783: `districts()` gives the prepared Kreise and
 * Quartiere (null until loaded), `loadDistricts()` starts loading them, `landmarks` is [{ name, x, y, z }] the labels hang on.
 * #2472: `roadGap()` gives the metre grid's road-edge stats ({ n, mean, max, near }, or null with the grid off) -- a line
 * after the tile line when it is non-null.
 * #2735: `groundGap()` is the Bodengitter's nearest-edge stats (null while it is off), `onGroundGrid(on)` its checkbox's change.
 * Meldedienst block: `report` is { url(), hasToken(), save(url, token) -> { error? }, check() -> Promise<{ text }> } (main.js owns the
 * storage and the validation); null leaves the block out.
 * #1578: `signalAt(x, z)` is the nearest traffic-light set within 60 m ({ id, distance, phase }, or null): a line with its id and phase.
 */
export function createDebugPanel({ origin, view, gwrFor, tileInfo, car, renderer, scene, camera, districts = () => null, loadDistricts = () => {}, landmarks = [], onGrid = () => {}, roadGap = () => null, onGroundGrid = () => {}, groundGap = () => null, signalAt = () => null, report = null }) {
  const panel = document.getElementById('debug');
  const text = document.getElementById('debugtext');
  const links = document.getElementById('debuglinks');
  const note = document.getElementById('debugnote');
  const fps = { frames: 0, since: 0, value: 0, ms: 0 };
  let on = false;
  let lastRefresh = 0;
  let lines = [];

  const here = () => ({ x: car.root.position.x, z: car.root.position.z });
  const ground = (x, z) => view.heightAt(x, z);
  const landmarkLabels = createLandmarkLabels({ container: document.getElementById('debug-landmark-labels'), camera });
  const mark = createBuildingMark({ scene, camera, labelElement: document.getElementById('debug-mark-label'), panelElement: panel, ground });

  function buildingSection({ x, z }) {
    const found = nearestBuilding(view.buildingsNear(x, z, BUILDING_REACH), x, z);
    if (!found) {
      mark.hide();
      return buildingLines(null, null);
    }
    const [cx, cz] = ringCentre(found.building.ring);
    const facts = buildingFacts(found.building, ground(cx, cz), { gwr: gwrFor(found.building), ground });
    mark.show(found.building, facts);
    const direction = directionWord({ x, z }, car.heading, [cx, cz]);
    return buildingLines({ ...found, direction }, facts);
  }

  function renderSection() {
    const info = renderer.info;
    // with the post-processing pipeline the counts can be empty; show them only when the renderer reports triangles
    const gpu = info && info.render && info.memory && info.render.triangles > 0 ? [gpuLine(info)] : [];
    return [fpsLine(fps.value, fps.ms), ...gpu];
  }

  // #1578: the nearest set's id, how far, and its phase now (Achse 0 / Achse 1 / Fussgänger)
  function signalSection(spot) {
    const near = signalAt(spot.x, spot.z);
    return near ? [signalLine(near)] : [];
  }

  function refresh(now) {
    lastRefresh = now;
    const spot = here();
    const position = debugPosition(origin, spot.x, spot.z);
    landmarkLabels.set(nearbyLandmarks(landmarks, spot.x, spot.z));
    const gap = roadGap();   // #2472: null with the grid off -- no line at all
    const groundStats = groundGap();   // #2735: null with the Bodengitter off
    lines = [
      ...positionLines(position, car.root.position.y, bearingDeg(car.heading)),
      ...placeLines({ street: streetAt(view.roadsNear(spot.x, spot.z, STREET_REACH), spot.x, spot.z), x: spot.x, z: spot.z, districts: districts() }),
      frameAreaLine(view.box),
      ...buildingSection(spot),
      tileLine(tileInfo()),
      ...(gap ? [roadGapLine(gap)] : []),
      ...(groundStats ? [groundGapLine(groundStats)] : []),
      ...signalSection(spot),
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
  // #2418: the metre grid's switch follows the panel's lead: a click on the row (label or checkbox) must not copy the
  // lines above -- the listener sits on the LABEL, the checkbox's clicks bubble through it -- and the checkbox state is
  // main.js's to own: onGrid carries it there (and back via setGrid when K toggles the grid)
  const gridRow = panel.querySelector('.debug-grid');
  const gridBox = document.getElementById('debug-grid');
  gridRow.addEventListener('click', (event) => event.stopPropagation());
  gridBox.addEventListener('change', () => onGrid(gridBox.checked));
  // #2735: the Bodengitter's switch, the same way: its row does not copy the lines, main.js owns the state
  const groundGridBox = document.getElementById('debug-ground-grid');
  groundGridBox.closest('label').addEventListener('click', (event) => event.stopPropagation());
  groundGridBox.addEventListener('change', () => onGroundGrid(groundGridBox.checked));

  // Meldedienst: the form must not copy the lines, and what is typed into it is not a drive key (nor X, F, P, ...):
  // keydown / keyup stop at the form, as the jump search's input does
  const reportForm = document.getElementById('debug-report');
  const reportUrl = document.getElementById('debug-report-url');
  const reportToken = document.getElementById('debug-report-token');
  const reportStatusLine = document.getElementById('debug-report-status');
  let reportCheck = 0;   // the newest check wins when two overlap
  async function showReportStatus(text) {
    const mine = ++reportCheck;
    reportStatusLine.textContent = text ?? '…';
    if (text) return;
    const result = await report.check();
    if (mine === reportCheck) reportStatusLine.textContent = result.text;
  }
  function loadReport() {
    reportUrl.value = report.url() ?? '';
    reportToken.value = '';   // never pre-filled with the stored token
    reportToken.placeholder = report.hasToken() ? 'Token gespeichert (leer lassen = behalten)' : 'Token';
    showReportStatus();
  }
  if (report) {
    reportForm.addEventListener('click', (event) => event.stopPropagation());
    for (const type of ['keydown', 'keyup']) reportForm.addEventListener(type, (event) => event.stopPropagation());
    reportForm.addEventListener('submit', (event) => {
      event.preventDefault();
      const { error } = report.save(reportUrl.value, reportToken.value);
      if (error) return void showReportStatus(error);
      loadReport();
    });
  } else reportForm.hidden = true;

  function set(value) {
    on = value;
    panel.hidden = !on;
    if (on && report) loadReport();
    fps.frames = 0;
    lastRefresh = 0;
    if (!on) {
      mark.hide();
      landmarkLabels.hide();
    } else loadDistricts();
  }
  if (debugFromQuery(location.search)) set(true);

  return {
    get on() {
      return on;
    },
    toggle: () => set(!on),
    /** #2418: the metre grid's checkbox -- K's toggles arrive here, so the switch follows the key. */
    setGrid: (on) => { if (gridBox) gridBox.checked = Boolean(on); },
    /** #2735: the Bodengitter's checkbox, so a state set from outside (__poc.groundGrid, storage) shows. */
    setGroundGrid: (on) => { groundGridBox.checked = Boolean(on); },
    /** The building the window describes and marks: its id, whether the outline is drawn, and the label's text. */
    get building() {
      return { id: mark.id, outline: mark.visible, label: mark.label };
    },
    /** Once per frame: counts frames and refreshes the lines every 250 ms while open. */
    tick(now) {
      if (!on) return;
      countFrame(now);
      if (now - lastRefresh >= REFRESH_MS) refresh(now);
      mark.update();
      landmarkLabels.update();
    },
    /** #1783: the landmarks labelled now and the ones of them on screen. */
    get landmarkLabels() {
      return { near: landmarkLabels.names, visible: landmarkLabels.visibleNames };
    }
  };
}
