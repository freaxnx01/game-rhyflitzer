// #39: pure helpers for the debug overlay (Ctrl+D, F3 alias / ?debug) -- no three.js, no DOM. Unit-tested with `node --test tests/*.test.mjs`.
import { roofTop } from './world.js';

const OFF = new Set(['0', 'false', 'off', 'no']);
export function debugFromQuery(search) {
  const p = new URLSearchParams(search);
  return p.has('debug') && !OFF.has(p.get('debug').toLowerCase());
}
// whether the panel opens on load: ?debug / ?debug=0 decide for this load, otherwise the remembered choice ('1' / '0')
export function debugAtStart(search, stored) {
  return new URLSearchParams(search).has('debug') ? debugFromQuery(search) : stored === '1';
}

// the game frame is LV95 shifted to the world origin, x east, z south (pipeline/geo.py Frame.lv95_to_game)
export function gameToLv95(origin, x, z) {
  if (!origin || typeof origin.E !== 'number' || typeof origin.N !== 'number') return null;
  return { E: origin.E + x, N: origin.N - z };
}
// swisstopo's approximate formulas LV95 -> WGS84 (under 1 m off in Switzerland)
export function lv95ToWgs84(E, N) {
  const y = (E - 2600000) / 1e6, x = (N - 1200000) / 1e6;
  const lon = 2.6779094 + 4.728982 * y + 0.791484 * y * x + 0.1306 * y * x * x - 0.0436 * y * y * y;
  const lat = 16.9023892 + 3.238272 * x - 0.270978 * y * y - 0.002528 * x * x - 0.0447 * y * y * x - 0.0140 * x * x * x;
  return { lat: lat * 100 / 36, lon: lon * 100 / 36 };
}
export function debugPosition(origin, x, z) {
  const lv = gameToLv95(origin, x, z);
  if (!lv) return { x, z, E: null, N: null, lat: null, lon: null };
  return { x, z, ...lv, ...lv95ToWgs84(lv.E, lv.N) };
}

// #1970: the GWR build year of a Swiss building -- a year, an oldest-newest range, or the build period text
export function yearText(b) {
  if (typeof b.gy === 'number') return typeof b.gyMax === 'number' ? `${b.gy}-${b.gyMax}` : `${b.gy}`;
  return b.gp || '';
}
// data values, not the drawn height: eaves h, +ridge rh when measured, source ('osm' = OSM tag, levels or type
// default), then the GWR build year when the register knows one (#1970)
export function heightText(b) {
  const ridge = typeof b.rh === 'number' ? ` +${b.rh.toFixed(1)}` : '';
  const year = yearText(b);
  return `${b.h.toFixed(1)} m${ridge} ${b.hsrc || 'osm'}${year ? ` · ${year}` : ''}`;
}
export function heightLabels(buildings) {
  return buildings.map(b => ({ t: heightText(b), x: b.rect[0], z: b.rect[1], top: roofTop(b), id: b.id }));
}

// #1961: while the 1952 layer is on, a hidden building must not leave its height label floating in the air
export function eraLabels(items, modernIds, eraOn) {
  if (!eraOn) return items;
  return items.filter(it => !modernIds.has(it.id));
}

export function positionLines(pos, y, bearing) {
  const head = `x ${pos.x.toFixed(1)}  z ${pos.z.toFixed(1)}  y ${y.toFixed(1)}  ${Math.round(bearing)}°`;
  if (pos.E === null) return [head, 'LV95 —'];
  return [head, `LV95 ${Math.round(pos.E)} / ${Math.round(pos.N)}`, `WGS84 ${pos.lat.toFixed(6)}, ${pos.lon.toFixed(6)}`];
}
export function buildingLines(label) { return [label ? `bldg ${label.id} · ${label.t}` : 'bldg —']; }
export function copyText(lines) { return lines.join(' | '); }

// #63: key-free map URLs at a WGS84 spot (OSM, Google Maps URLs API); 6 decimals is about 0.1 m
const MAP_ZOOM = 18;
const deg = (v) => v.toFixed(6);
const compass = (h) => ((Math.round(h) % 360) + 360) % 360;
export function osmUrl(lat, lon) { return `https://www.openstreetmap.org/?mlat=${deg(lat)}&mlon=${deg(lon)}#map=${MAP_ZOOM}/${deg(lat)}/${deg(lon)}`; }
export function googleMapsUrl(lat, lon) { return `https://www.google.com/maps/@?api=1&map_action=map&center=${deg(lat)},${deg(lon)}&zoom=${MAP_ZOOM}`; }
export function streetViewUrl(lat, lon, heading) { return `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${deg(lat)},${deg(lon)}&heading=${compass(heading)}&pitch=0&fov=90`; }
export function mapUrls(pos, heading) {
  if (pos.lat === null || pos.lon === null) return null;
  return { osm: osmUrl(pos.lat, pos.lon), maps: googleMapsUrl(pos.lat, pos.lon), street: streetViewUrl(pos.lat, pos.lon, heading) };
}

// #124: car body box (metres) and the drawn map extent (metres in, km / km2 out)
export function sizeLine(s) { return `size ${s.l.toFixed(2)} × ${s.w.toFixed(2)} × ${s.h.toFixed(2)} m`; }
export function mapLines(widthM, depthM) {
  const km = m => (m / 1000).toFixed(2);
  return [`map ${km(widthM)} × ${km(depthM)} km · ${(widthM * depthM / 1e6).toFixed(1)} km²`];
}

// #1069: frame rate, renderer.info counts and JS heap, for debugging on phones
export function fpsLine(fps, ms) { return `fps ${Math.round(fps)} · ${ms.toFixed(1)} ms`; }
// #2200: where a frame's time goes -- the game's steps (sim), the render call (draw), and what is left of the frame (rest:
// waiting on the GPU, the browser, garbage collection); mean ms over the last frames, appended to the frame line
export function frameSplitLine(sim, draw, frame) { return `= ${Math.round(sim)} + ${Math.round(draw)} + ${Math.max(0, Math.round(frame - sim - draw))}`; }   // short: a longer frame line wraps and pushes the panel's buttons down
const count = n => n >= 1e6 ? `${(n / 1e6).toFixed(2)} M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)} k` : `${n}`;
export function gpuLine(info) { return `gpu ${info.render.calls} calls · ${count(info.render.triangles)} tris · ${info.memory.geometries} geo · ${info.memory.textures} tex`; }
export function memLine(mem) {
  if (!mem) return ['mem n/a'];   // #655: the line stays and says n/a where the browser reports no heap
  const mb = b => Math.round(b / 2 ** 20);
  return [`mem ${mb(mem.usedJSHeapSize)} / ${mb(mem.jsHeapSizeLimit)} MB`];
}

// #2146: the active graphics profile, its reason, the device's RAM (null where the browser does not report one, e.g.
// Safari) and the render pixel ratio
export function gfxLine(profile, reason, deviceMemory, pixelRatio) {
  const ram = typeof deviceMemory === 'number' ? `≈ ${deviceMemory} GB` : 'unknown';
  return `gfx: ${profile} (${reason}) · RAM ${ram} · px ${pixelRatio}`;
}

// the world's load time since the page was opened (null while it still loads), so a tablet run needs no stopwatch; the four
// slowest stages (ms by name) follow, so a weak device shows where its time went. farMs (#2200 B3): when the far houses
// built after the menu were done (null while they still build, undefined when there is no such stage), shown after the menu
const secs = ms => (ms / 1000).toFixed(1);
export function loadLine(ms, stages = {}, farMs) {
  if (ms == null) return 'load –';
  const slowest = Object.entries(stages).sort((a, b) => b[1] - a[1]).slice(0, 4);
  const far = farMs === undefined ? [] : [`far ${farMs === null ? '…' : `+${secs(farMs - ms)}`}`];
  return [`load ${secs(ms)} s`, ...far, ...slowest.map(([name, t]) => `${name} ${secs(t)}`)].join(' · ');
}

// which deploy is running: the version and the deploy time (version.js's Last-Modified, which Pages sets on every deploy)
const pad2 = n => String(n).padStart(2, '0');
export function buildLine(version, lastModified) {
  const at = lastModified ? new Date(lastModified) : null;
  const when = at && !isNaN(at) ? `${at.getFullYear()}-${pad2(at.getMonth() + 1)}-${pad2(at.getDate())} ${pad2(at.getHours())}:${pad2(at.getMinutes())}` : '–';
  return `build v${version} · ${when}`;
}

// #655: window, pixel ratios, CPU cores and GPU name; the GPU name is read once from the WebGL context, never per tick
const ratio = r => String(+r.toFixed(2));
export function screenLine(width, height, dpr, renderRatio) { return `screen ${width} × ${height} · ratio ${ratio(dpr)} · render ${ratio(renderRatio)}`; }
export function deviceLine(cores, gpuName) { return `device ${cores > 0 ? `${cores} cores` : 'n/a cores'} · ${gpuName ? (gpuName.length > 60 ? `${gpuName.slice(0, 59)}…` : gpuName) : 'n/a'}`; }
export function glRendererName(gl) {
  try {
    const ext = gl && gl.getExtension && gl.getExtension('WEBGL_debug_renderer_info');
    const unmasked = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : '';
    return unmasked || gl.getParameter(gl.RENDERER) || null;
  } catch { return null; }
}

// #70: keep debug height labels on screen. view = camera.matrixWorldInverse.elements (column-major), tanHalf = tan(fov / 2).
export const DEBUG_LABEL_NDC_MAX = 0.8;
export function labelNdcY(view, tanHalf, x, y, z) {
  const e = view, yc = e[1] * x + e[5] * y + e[9] * z + e[13], zc = e[2] * x + e[6] * y + e[10] * z + e[14];
  return zc < 0 ? yc / (-zc * tanHalf) : NaN;
}
// lower y along the vertical axis until the point projects to ndcMax (closed form: yc(y) = -ndcMax * tanHalf * zc(y)); never raise, never below floor
export function clampLabelY(view, tanHalf, x, y, z, ndcMax, floor) {
  if (!(labelNdcY(view, tanHalf, x, y, z) > ndcMax)) return y;
  const e = view, k = ndcMax * tanHalf, den = e[5] + k * e[6];
  if (den <= 0) return y;
  const a = e[1] * x + e[9] * z + e[13], c = e[2] * x + e[10] * z + e[14];
  return Math.max(floor, Math.min(y, -(a + k * c) / den));
}

// #74: the short label drawn left of each panel line (a strings.js key); the line text itself stays language-neutral
const LINE_LABELS = [['x ', 'dbgLabCar'], ['LV95 ', 'dbgLabLv95'], ['WGS84 ', 'dbgLabWgs84'], ['bldg ', 'dbgLabBldg'], ['size ', 'dbgLabSize'], ['map ', 'dbgLabMap'], ['fps ', 'dbgLabFps'], ['gpu ', 'dbgLabGpu'], ['mem ', 'dbgLabMem'], ['screen ', 'dbgLabScreen'], ['device ', 'dbgLabDevice'], ['gfx: ', 'dbgLabGfx'], ['load ', 'dbgLabLoad'], ['build ', 'dbgLabBuild'], ['gap ', 'dbgLabGap']];
export function lineLabelKey(line) {
  const hit = LINE_LABELS.find(([prefix]) => line.startsWith(prefix));
  return hit ? hit[1] : null;
}

// Ctrl+D opens the panel (F3 is awkward on a Chromebook); F3 stays as a silent alias. Takes a KeyboardEvent-like { code, ctrlKey }.
export function isDebugKey(key) { return key.code === 'F3' || (key.code === 'KeyD' && !!key.ctrlKey); }
// #305: Ctrl+H hides every HUD element and shows them again; no F key, a Chromebook has none. A bare H stays the horn.
export function isHudKey(key) { return key.code === 'KeyH' && !!key.ctrlKey; }
