// #1493: the PoC's maps, drawn with 2D canvases. #1551: they cover the whole frame. The minimap blits a window of a rolling
// layer (1200 m of roads, buildings and water around the car, painted from the loaded tiles and painted again once the car is
// 300 m off its centre); the big map is one layer of the whole frame, painted once from map.json (fetched when first needed),
// the global water and the far boxes. North is up (see zuerich-map-math.js).
import { worldToMap, miniView, blitRect, arrowPoints, mapLayout, canvasToWorld, rollingLayer, zoomBoxAt, wheelZoomFactor, isDrag, panBox, beamAllowed, sharpCover, needsSharpRepaint } from './zuerich-map-math.js';
import { GREEN_TONES, unpackGreen } from './zuerich-map-green.js';

const ROLLING_SPAN = 1200;      // m the minimap's rolling layer covers, at 1 px per metre
const ROLLING_RECENTRE = 300;   // m the car may drift from the layer's centre before it is painted again
const REPAINT_MS = 1500;        // the layer follows streaming tiles at most this often
const PAINT_CHUNK = 120;        // roads or buildings drawn per paint step
const PAINT_STEPS_PER_FRAME = 2;        // the layer follows streaming tiles at most this often
const BIG_PX_PER_M = 0.25;      // the big map's layer: 2875 x 1875 px for the 11500 x 7500 m frame
const MINI_SPAN = 400;          // m the minimap shows
const MINI_CSS = 200;           // px
const COLORS = {
  ground: '#1f2529', water: '#3f78b8', building: '#8a9099', far: '#5d646c', road: '#d9d3c3', roadMinor: '#b9b3a4',
  green: { meadow: '#34503a', forest: '#2b5233', park: '#3f7a43' },
  tunnel: { road: '#b9b3a4', rail: '#565c66' },   // #1590: a road tube in the roads' grey, a rail tube dark
  car: '#ff5a3c', carEdge: '#ffffff', spot: '#ffd34d', ink: '#e9eef4'
};
const TUNNEL_DASH = [6, 4];     // px on, px off at 1 px per metre (the minimap's rolling layer); scaled with the layer

/** #1590: how a tunnel of `kind` is drawn on the maps: the dash pattern at 1 px per metre and the line's colour. */
export const tunnelDash = (kind) => ({ dash: TUNNEL_DASH, colour: COLORS.tunnel[kind] ?? COLORS.tunnel.road });

/** The tunnels of the frame as dashed lines over the roads, each as wide as its tube. */
function paintTunnels(ctx, tunnels, layout, pxPerMetre) {
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'round';
  for (const tunnel of tunnels) {
    if (!tunnel.pts || tunnel.pts.length < 2) continue;
    const { dash, colour } = tunnelDash(tunnel.kind);
    ctx.setLineDash(dash.map((length) => Math.max(1, length * pxPerMetre)));
    ctx.strokeStyle = colour;
    ctx.lineWidth = Math.max(1, (tunnel.w || 7) * pxPerMetre);
    ctx.beginPath();
    addPath(ctx, tunnel.pts, layout, false);
    ctx.stroke();
  }
  ctx.setLineDash([]);
}

function addPath(ctx, pts, layout, close) {
  pts.forEach(([x, z], i) => {
    const p = worldToMap(x, z, layout);
    if (i === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  });
  if (close) ctx.closePath();
}

function paintWater(ctx, rings, layout) {
  ctx.fillStyle = COLORS.water;
  ctx.beginPath();
  for (const ring of rings) addPath(ctx, ring, layout, true);
  ctx.fill('evenodd');
}

function strokeRoad(ctx, width, wide) {
  ctx.lineWidth = width;
  ctx.strokeStyle = wide ? COLORS.road : COLORS.roadMinor;
  ctx.stroke();
}

function paintRoads(ctx, roads, layout, pxPerMetre) {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const road of roads) {
    const width = road.w || 4;
    ctx.beginPath();
    addPath(ctx, road.pts, layout, false);
    strokeRoad(ctx, Math.max(2, width * pxPerMetre), width >= 6);
  }
}

/** #1778: parks, woods and meadows (see zuerich-map-green.js), each area its own fill so its holes cut it and nothing else; one step per `chunk` areas. */
function* paintGreenSteps(ctx, green, layout, chunk = Infinity) {
  for (const tone of GREEN_TONES) {
    const areas = green?.[tone] ?? [];
    for (let k = 0; k < areas.length; k += chunk) {
      ctx.fillStyle = COLORS.green[tone];
      const part = areas.slice(k, k + chunk);
      for (const area of part) {
        ctx.beginPath();
        for (const ring of area.rings) addPath(ctx, ring, layout, true);
        ctx.fill('evenodd');
      }
      yield part.length;
    }
  }
}

function paintBuildings(ctx, buildings, layout) {
  ctx.fillStyle = COLORS.building;
  ctx.beginPath();
  for (const building of buildings) addPath(ctx, building.ring, layout, true);
  ctx.fill();
}

function clearLayer(ctx, width, height) {
  ctx.fillStyle = COLORS.ground;
  ctx.fillRect(0, 0, width, height);
}

function newLayer(width, height) {
  const layer = document.createElement('canvas');
  layer.width = width;
  layer.height = height;
  const ctx = layer.getContext('2d');
  clearLayer(ctx, width, height);
  return { layer, ctx };
}

/**
 * The minimap's rolling layer around `centre` as a job: water, roads, the `tunnels` of the frame (#1590) and the buildings of
 * the loaded tiles painted into `ctx` (a canvas of ROLLING_SPAN px, cleared first). Each `next()` does one bounded step and
 * yields the number of items it drew (at most `chunk`), so the caller can spend a counted amount of work per frame; the job is
 * done when `next().done`.
 */
export function* rollingPaintSteps({ ctx, view, centre, chunk = PAINT_CHUNK, tunnels = [] }) {
  const layout = { box: miniView(centre, ROLLING_SPAN), w: ROLLING_SPAN, h: ROLLING_SPAN };
  const reach = ROLLING_SPAN * Math.SQRT1_2;
  clearLayer(ctx, ROLLING_SPAN, ROLLING_SPAN);
  const green = view.greenNear?.(centre.x, centre.z, reach) ?? {};
  yield* paintGreenSteps(ctx, green, layout, chunk);
  const rings = view.waterRingsNear(centre.x, centre.z, reach);
  paintWater(ctx, rings, layout);
  yield rings.length;
  const roads = view.roadsNear(centre.x, centre.z, reach);
  yield 0;
  for (let k = 0; k < roads.length; k += chunk) {
    const part = roads.slice(k, k + chunk);
    paintRoads(ctx, part, layout, 1);
    yield part.length;
  }
  if (tunnels.length > 0) {
    paintTunnels(ctx, tunnels, layout, 1);
    yield tunnels.length;
  }
  const buildings = view.buildingsNear(centre.x, centre.z, reach);
  yield 0;
  for (let k = 0; k < buildings.length; k += chunk) {
    const part = buildings.slice(k, k + chunk);
    paintBuildings(ctx, part, layout);
    yield part.length;
  }
  return layout;
}

function paintFarBoxes(ctx, far, layout) {
  ctx.fillStyle = COLORS.far;
  for (const boxes of Object.values(far)) {
    for (const [cx, cz, w, d, angle] of boxes) {
      const p = worldToMap(cx, cz, layout);
      const scale = layout.w / (layout.box.x1 - layout.box.x0);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(angle);
      ctx.fillRect(-w * scale / 2, -d * scale / 2, Math.max(1, w * scale), Math.max(1, d * scale));
      ctx.restore();
    }
  }
}

function paintMapRoads(ctx, roads, layout, pxPerMetre = BIG_PX_PER_M) {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const road of roads) {
    ctx.beginPath();
    for (let i = 0; i < road.p.length; i += 2) {
      const p = worldToMap(road.p[i], road.p[i + 1], layout);
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    }
    strokeRoad(ctx, Math.max(1, (road.w || 4) * pxPerMetre * 1.6), (road.w || 4) >= 6);
  }
}

// #2686: the Brunnen-Sammler minimap dots -- grey while undiscovered (any kind), coloured by kind once found, a
// figure drawn larger as a gold star. Grey first, then found circles, then found stars, so a find always stands
// out on top of the undiscovered dots around it.
const FOUNTAIN_GREY = '#c3c8cf';
const FOUNTAIN_UNDISCOVERED_EDGE = '#0b0d12';
const FOUNTAIN_FOUND_EDGE = '#ffffff';
const FOUNTAIN_FOUND_COLOURS = { 0: '#4da3ff', 1: '#35d0c0', 3: '#7ed957' };
const FOUNTAIN_FIGURE_COLOUR = '#ffd34d';

function paintFountainCircle(ctx, dot, radius, fillStyle, edge) {
  ctx.beginPath();
  ctx.arc(dot.x, dot.y, radius, 0, Math.PI * 2);
  ctx.fillStyle = fillStyle;
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = edge;
  ctx.stroke();
}

function paintFountainStar(ctx, dot, outerRadius, fillStyle) {
  const innerRadius = outerRadius * 0.5;
  ctx.beginPath();
  for (let k = 0; k < 10; k++) {
    const r = k % 2 === 0 ? outerRadius : innerRadius;
    const angle = -Math.PI / 2 + (k * Math.PI) / 5;
    const x = dot.x + r * Math.cos(angle);
    const y = dot.y + r * Math.sin(angle);
    if (k === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fillStyle = fillStyle;
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = FOUNTAIN_FOUND_EDGE;
  ctx.stroke();
}

/** `dots` (zuerich-fountain-hunt.js's `miniDots`) painted into `ctx`, a `pixels` x `pixels` canvas. */
export function paintFountainDots(ctx, dots, pixels) {
  const radius = pixels * 0.018;
  const starRadius = pixels * 0.04;
  for (const dot of dots) if (!dot.found) paintFountainCircle(ctx, dot, radius, FOUNTAIN_GREY, FOUNTAIN_UNDISCOVERED_EDGE);
  for (const dot of dots) if (dot.found && dot.kind !== 2) paintFountainCircle(ctx, dot, radius, FOUNTAIN_FOUND_COLOURS[dot.kind], FOUNTAIN_FOUND_EDGE);
  for (const dot of dots) if (dot.found && dot.kind === 2) paintFountainStar(ctx, dot, starRadius, FOUNTAIN_FIGURE_COLOUR);
}

// #2763: churches are crosses -- grey while undiscovered, violet once found
const CHURCH_GREY = '#c3c8cf';
const CHURCH_FOUND = '#a56bff';
const CHURCH_EDGE = '#0b0d12';

function paintCross(ctx, dot, arm, colour) {
  const thick = Math.max(2, arm * 0.45);
  ctx.beginPath();
  ctx.moveTo(dot.x - arm, dot.y);
  ctx.lineTo(dot.x + arm, dot.y);
  ctx.moveTo(dot.x, dot.y - arm);
  ctx.lineTo(dot.x, dot.y + arm);
  ctx.lineCap = 'round';
  ctx.lineWidth = thick + 2;
  ctx.strokeStyle = CHURCH_EDGE;
  ctx.stroke();
  ctx.lineWidth = thick;
  ctx.strokeStyle = colour;
  ctx.stroke();
}

/** `dots` (zuerich-fountain-hunt.js's `churchDots`) painted into `ctx` as crosses: grey, then the found violet ones on top. */
export function paintChurchCrosses(ctx, dots, pixels) {
  const arm = pixels * 0.03;
  for (const dot of dots) if (!dot.found) paintCross(ctx, dot, arm, CHURCH_GREY);
  for (const dot of dots) if (dot.found) paintCross(ctx, dot, arm, CHURCH_FOUND);
}

// #1578: the traffic lights' car heads as dots in their colour now -- red, amber (red-amber too) or green -- on both maps.
const SIGNAL_COLOURS = { red: '#ff3b2f', amber: '#ffb020', green: '#33e07a' };
const SIGNAL_EDGE = '#0b0d12';
/** m: the big map draws the dots only when it shows this much or less across: zoomed out they would be a mist. */
export const SIGNAL_DOT_SPAN = 3000;

/** `dots` ([{ x, z, colour }], world metres) painted into `ctx`; `at(x, z)` gives canvas pixels, `radius` the dot's size in pixels. */
export function paintSignalDots(ctx, dots, at, radius) {
  ctx.lineWidth = Math.max(1, radius * 0.4);
  ctx.strokeStyle = SIGNAL_EDGE;
  for (const dot of dots) {
    const p = at(dot.x, dot.z);
    ctx.beginPath();
    ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
    ctx.fillStyle = SIGNAL_COLOURS[dot.colour] ?? SIGNAL_COLOURS.red;
    ctx.fill();
    ctx.stroke();
  }
}

function drawArrow(ctx, px, py, th, size) {
  const [tip, left, right] = arrowPoints(px, py, th, size);
  ctx.beginPath();
  ctx.moveTo(tip.x, tip.y);
  ctx.lineTo(left.x, left.y);
  ctx.lineTo(px - (tip.x - px) * 0.25, py - (tip.y - py) * 0.25);
  ctx.lineTo(right.x, right.y);
  ctx.closePath();
  ctx.fillStyle = COLORS.car;
  ctx.fill();
  ctx.lineWidth = Math.max(1, size / 7);
  ctx.strokeStyle = COLORS.carEdge;
  ctx.stroke();
}

function fitCanvas(canvas, cssWidth, cssHeight = cssWidth) {
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  const width = Math.round(cssWidth * ratio);
  const height = Math.round(cssHeight * ratio);
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  canvas.style.width = `${cssWidth}px`;
  canvas.style.height = `${cssHeight}px`;
  return ratio;
}

/**
 * The big map's layer: the whole frame at 0.25 px/m. `paintStatic()` draws global water and the far boxes once, `addRoads(map)`
 * draws map.json's roads and the `tunnels` of the frame on top when they arrive (nothing is painted twice). `paints` counts the
 * passes, for the tests.
 */
export function createBigMapLayer({ frame, view, far, tunnels = [], makeLayer = newLayer }) {
  const w = Math.round((frame.x1 - frame.x0) * BIG_PX_PER_M);
  const h = Math.round((frame.z1 - frame.z0) * BIG_PX_PER_M);
  const { layer, ctx } = makeLayer(w, h);
  const layout = { box: frame, w, h };
  const paints = { static: 0, roads: 0 };
  return {
    layer, layout, paints,
    paintStatic() {
      paints.static++;
      paintWater(ctx, view.water.flatMap((body) => body.rings), layout);
      paintFarBoxes(ctx, far, layout);
    },
    addRoads(map) {
      paints.roads++;
      [...paintGreenSteps(ctx, unpackGreen(map.green), layout)];   // #1778: under the water again and the roads
      paintWater(ctx, view.water.flatMap((body) => body.rings), layout);
      paintMapRoads(ctx, map.roads, layout);
      paintTunnels(ctx, tunnels, layout, BIG_PX_PER_M);
    }
  };
}

const SHARP_MARGIN = 100;   // m: roads and far boxes this close to the sharp layer's box are still drawn

const grownBox = (box, by) => ({ x0: box.x0 - by, x1: box.x1 + by, z0: box.z0 - by, z1: box.z1 + by });
const holds = (box, x, z) => x >= box.x0 && x <= box.x1 && z >= box.z0 && z <= box.z1;

/** Whether any point of map.json's `road` (flat [x0, z0, x1, z1, ...]) lies in `box`, or its run crosses it. */
function roadTouches(road, box) {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < road.p.length; i += 2) {
    x0 = Math.min(x0, road.p[i]); x1 = Math.max(x1, road.p[i]);
    z0 = Math.min(z0, road.p[i + 1]); z1 = Math.max(z1, road.p[i + 1]);
  }
  return x0 <= box.x1 && x1 >= box.x0 && z0 <= box.z1 && z1 >= box.z0;
}

const farIn = (far, box) => ({ near: Object.values(far).flat().filter(([cx, cz]) => holds(box, cx, cz)) });

/**
 * #1987: the big map's sharp layer: the world `box` painted into `ctx` at w x h px, in the coarse layer's order (water, far
 * boxes, green, water again, roads, tunnels), with only the roads and far boxes near the box. `green` is map.json's green,
 * unpacked once by the caller. Returns the layout.
 */
export function paintSharpView({ ctx, box, w, h, view, far, map, green, tunnels = [] }) {
  const layout = { box, w, h };
  const pxPerMetre = w / (box.x1 - box.x0);
  const near = grownBox(box, SHARP_MARGIN);
  const water = view.water.flatMap((body) => body.rings);
  clearLayer(ctx, w, h);
  paintWater(ctx, water, layout);
  paintFarBoxes(ctx, farIn(far, near), layout);
  [...paintGreenSteps(ctx, green, layout)];
  paintWater(ctx, water, layout);
  paintMapRoads(ctx, map.roads.filter((road) => roadTouches(road, near)), layout, pxPerMetre);
  paintTunnels(ctx, tunnels, layout, pxPerMetre);
  return layout;
}

/**
 * `view` is the tiled world's query API (roadsNear, buildingsNear, waterRingsNear, water), `world` the tiles (onChange), `frame`
 * the frame's box, `far` far.json, `fetchMap()` resolves with map.json, `spots` [{ name, x, z }] the named places, `tunnels`
 * data/tunnels.json's list (#1590), drawn dashed over the roads on both maps. The canvases `mini` and `big` are in the page;
 * `onBeam({ x, z })` is called on a double-click. #2686: `dots(box, pixels)` gives the minimap's fountain dots for the shown
 * world box, #2763 `churchDots(box, pixels)` its church crosses, #1578 `signalDots(box)` the traffic lights' heads
 * ([{ x, z, colour }], world metres) drawn as dots on both maps.
 */
export function createMaps({ view, world, frame, far, fetchMap, spots, mini, big, tunnels = [], onBeam = () => {}, dots = () => [], churchDots = () => [], signalDots = () => [] }) {
  const aspect = (frame.x1 - frame.x0) / (frame.z1 - frame.z0);
  const rolling = rollingLayer({ span: ROLLING_SPAN, recentre: ROLLING_RECENTRE });
  let rollingPaint = null;   // the finished layer being shown: { layer, layout }
  const backCanvases = [newLayer(ROLLING_SPAN, ROLLING_SPAN), newLayer(ROLLING_SPAN, ROLLING_SPAN)];
  let job = null;            // the layer being painted into the other canvas: { steps, centre, target }
  let rollingDirty = false;
  let lastPaint = -Infinity;
  world.onChange(() => { rollingDirty = true; });
  let bigPaint = null;
  let mapData = null;       // #1987: map.json once it arrived, with its green unpacked once
  let sharp = null;         // #1987: the sharp layer: { layer, ctx, layout, box, pxPerMetre }
  let sharpTimer = 0;
  const SHARP_SETTLE_MS = 120;   // the sharp layer is painted this long after the last wheel or drag move
  const miniCtx = mini.getContext('2d');
  const bigCtx = big.getContext('2d');
  let mode = 'mini';
  let lastCar = { x: 0, z: 0, th: 0 };
  let shown = frame;  // #1797: the part of the frame the big map shows (the whole frame until the wheel zooms in)
  let full = false;   // Tab held: the map fills the screen, whatever `mode` is

  const idleCanvas = () => backCanvases.find((canvas) => canvas.layer !== rollingPaint?.layer);

  function startRepaint(car, now) {
    const target = idleCanvas();
    job = { steps: rollingPaintSteps({ ctx: target.ctx, view, centre: { x: car.x, z: car.z }, tunnels }), centre: { x: car.x, z: car.z }, target };
    rollingDirty = false;
    lastPaint = now;
  }

  // a bounded amount of the running job per frame; the old layer stays on screen until the new one is complete, then they swap
  function stepRepaint() {
    for (let n = 0; job && n < PAINT_STEPS_PER_FRAME; n++) {
      const step = job.steps.next();
      if (!step.done) continue;
      rolling.recentre(job.centre);
      rollingPaint = { layer: job.target.layer, layout: step.value };
      job = null;
    }
  }

  function refreshRolling(car) {
    const now = performance.now();
    if (!job && (rollingPaint === null || rolling.needsRecentre(car) || (rollingDirty && now - lastPaint >= REPAINT_MS))) startRepaint(car, now);
    stepRepaint();
  }

  // the big map's layer is painted when first needed (water and far boxes, once); map.json's roads are added on arrival
  function ensureBigLayer() {
    if (bigPaint) return;
    bigPaint = createBigMapLayer({ frame, view, far, tunnels });
    bigPaint.paintStatic();
    fetchMap().then((map) => {
      bigPaint.addRoads(map);
      mapData = { map, green: unpackGreen(map.green) };
      if (mode === 'big' || full) drawBig(lastCar);
    }, (error) => console.warn('map.json did not load, the big map has no roads', error));
  }

  // #1987: the big map's sharp layer, painted for the shown part (plus a margin) at the map's own pixels per metre
  function paintSharp(pxPerMetre) {
    const box = sharpCover(shown, frame, pxPerMetre);
    const w = Math.max(1, Math.round((box.x1 - box.x0) * pxPerMetre));
    const h = Math.max(1, Math.round((box.z1 - box.z0) * pxPerMetre));
    const target = sharp ?? newLayer(w, h);
    target.layer.width = w;
    target.layer.height = h;
    const layout = paintSharpView({ ctx: target.ctx, box, w, h, view, far, map: mapData.map, green: mapData.green, tunnels });
    sharp = { layer: target.layer, ctx: target.ctx, layout, box, pxPerMetre: w / (box.x1 - box.x0) };
  }

  const bigOpen = () => mode === 'big' || full;
  const bigPxPerMetre = () => {
    const placed = currentLayout();
    return Math.round(placed.mapW * Math.min(window.devicePixelRatio || 1, 2)) / (shown.x1 - shown.x0);
  };

  function paintSharpNow() {
    sharpTimer = 0;
    if (!mapData || !bigOpen()) return;
    paintSharp(bigPxPerMetre());
    drawBig(lastCar);
  }

  // a wheel or drag move: the sharp layer waits until the map has been still for SHARP_SETTLE_MS
  function restartSharpTimer() {
    clearTimeout(sharpTimer);
    sharpTimer = setTimeout(paintSharpNow, SHARP_SETTLE_MS);
  }

  // drawBig fell back to the coarse layer: a repaint is coming, unless one is already pending
  function ensureSharpTimer() {
    if (!sharpTimer) sharpTimer = setTimeout(paintSharpNow, SHARP_SETTLE_MS);
  }

  function drawMini(car) {
    refreshRolling(car);
    const pixels = Math.round(MINI_CSS * fitCanvas(mini, MINI_CSS));
    miniCtx.fillStyle = COLORS.ground;
    miniCtx.fillRect(0, 0, pixels, pixels);
    if (rollingPaint) {   // until the first layer is complete the minimap shows the ground
      const src = blitRect(miniView(car, MINI_SPAN), rollingPaint.layout);
      miniCtx.drawImage(rollingPaint.layer, src.sx, src.sy, src.sw, src.sh, 0, 0, pixels, pixels);
    }
    const shown = miniView(car, MINI_SPAN);
    paintFountainDots(miniCtx, dots(shown, pixels), pixels);
    paintChurchCrosses(miniCtx, churchDots(shown, pixels), pixels);
    paintSignalDots(miniCtx, signalDots(shown), (x, z) => worldToMap(x, z, { box: shown, w: pixels, h: pixels }), Math.max(1.5, pixels * 0.012));
    drawArrow(miniCtx, pixels / 2, pixels / 2, car.th, pixels * 0.07);
    miniCtx.fillStyle = COLORS.ink;
    miniCtx.font = `bold ${Math.round(pixels * 0.08)}px system-ui, sans-serif`;
    miniCtx.textAlign = 'center';
    miniCtx.fillText('N', pixels / 2, pixels * 0.1);
  }

  // `at(x, z)` maps a world point to canvas pixels; `pixels` is the map's height in canvas pixels (the labels scale with it)
  function drawSpot(spot, at, pixels) {
    const p = at(spot.x, spot.z);
    const dot = pixels * 0.008;
    bigCtx.beginPath();
    bigCtx.arc(p.x, p.y, dot * 1.6, 0, Math.PI * 2);
    bigCtx.fillStyle = COLORS.spot;
    bigCtx.fill();
    bigCtx.lineWidth = dot * 0.6;
    bigCtx.strokeStyle = '#000';
    bigCtx.stroke();
    bigCtx.font = `bold ${Math.round(pixels * 0.022)}px system-ui, sans-serif`;
    bigCtx.textAlign = 'left';
    bigCtx.lineWidth = pixels * 0.005;
    bigCtx.strokeStyle = '#0b0d12';
    bigCtx.strokeText(spot.name, p.x + dot * 3, p.y + dot);
    bigCtx.fillStyle = COLORS.spot;
    bigCtx.fillText(spot.name, p.x + dot * 3, p.y + dot);
  }

  const currentLayout = () => mapLayout(full ? 'full' : 'big', window.innerWidth, window.innerHeight, aspect);

  function drawBig(car) {
    const placed = currentLayout();
    const ratio = fitCanvas(big, placed.width, placed.height);   // first: the canvas has its size even while the layer is painted
    ensureBigLayer();
    const mapW = Math.round(placed.mapW * ratio);
    const mapH = Math.round(placed.mapH * ratio);
    const ox = Math.round(placed.ox * ratio);
    const oy = Math.round(placed.oy * ratio);
    big.classList.toggle('full', full);
    bigCtx.fillStyle = COLORS.ground;
    bigCtx.fillRect(0, 0, big.width, big.height);
    const sharpFits = mapData && !needsSharpRepaint(sharp, shown, mapW / (shown.x1 - shown.x0));
    const source = sharpFits ? sharp : bigPaint;   // #1987: the coarse layer only until the sharp one is painted
    const src = blitRect(shown, source.layout);
    bigCtx.drawImage(source.layer, src.sx, src.sy, src.sw, src.sh, ox, oy, mapW, mapH);
    if (mapData && !sharpFits) ensureSharpTimer();
    const mapped = { box: shown, w: mapW, h: mapH };
    bigCtx.save();   // zoomed in, spots and the arrow outside the shown part stay out of the margin
    bigCtx.beginPath();
    bigCtx.rect(ox, oy, mapW, mapH);
    bigCtx.clip();
    const at = (x, z) => {
      const p = worldToMap(x, z, mapped);
      return { x: p.x + ox, y: p.y + oy };
    };
    if (shown.x1 - shown.x0 <= SIGNAL_DOT_SPAN) paintSignalDots(bigCtx, signalDots(shown), at, Math.max(1.5, mapH * 0.004));
    for (const spot of spots) drawSpot(spot, at, mapH);
    const p = at(car.x, car.z);
    drawArrow(bigCtx, p.x, p.y, car.th, mapH * 0.014);
    bigCtx.restore();
    bigCtx.fillStyle = COLORS.ink;
    bigCtx.font = `bold ${Math.round(mapH * 0.03)}px system-ui, sans-serif`;
    bigCtx.textAlign = 'center';
    bigCtx.fillText('N', ox + mapW / 2, oy + mapH * 0.04);
    bigCtx.font = `${Math.round(mapH * 0.02)}px system-ui, sans-serif`;
    bigCtx.fillText('Mausrad: zoomen · Ziehen: verschieben · Doppelklick: hinbeamen', ox + mapW / 2, oy + mapH - mapH * 0.015);
  }

  // the click's offset in the canvas's own CSS pixels (inside its border)
  const offsetIn = (canvas, event) => {
    const rect = canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left - canvas.clientLeft, y: event.clientY - rect.top - canvas.clientTop };
  };

  big.addEventListener('dblclick', (event) => {
    if (!beamAllowed(presses)) return;   // #1987: a double-click right after a drag does not beam
    const at = offsetIn(big, event);
    const point = canvasToWorld(at.x, at.y, currentLayout(), { box: shown });
    if (point) onBeam(point);
  });

  // #1797: the wheel zooms the big map around the pointer (the minimap stays as it is)
  big.addEventListener('wheel', (event) => {
    event.preventDefault();
    const at = offsetIn(big, event);
    const anchor = canvasToWorld(at.x, at.y, currentLayout(), { box: shown });
    if (!anchor) return;
    shown = zoomBoxAt(shown, frame, anchor, wheelZoomFactor(event.deltaY));
    restartSharpTimer();
    drawBig(lastCar);
  }, { passive: false });

  // #1987: a left-drag pans the big map; a press that moves less than DRAG_THRESHOLD_PX stays a click
  let press = null;          // { id, x, y, start, dragging }
  const presses = [];        // whether each press dragged, newest last (a double-click looks at the last two)

  big.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    press = { id: event.pointerId, x: event.clientX, y: event.clientY, start: shown, dragging: false };
    big.setPointerCapture(event.pointerId);
  });

  big.addEventListener('pointermove', (event) => {
    if (!press || event.pointerId !== press.id) return;
    const dx = event.clientX - press.x;
    const dy = event.clientY - press.y;
    if (!press.dragging && !isDrag(dx, dy)) return;
    press.dragging = true;
    big.classList.add('dragging');
    const placed = currentLayout();
    shown = panBox(press.start, frame, dx, dy, placed.mapW, placed.mapH);
    restartSharpTimer();
    drawBig(lastCar);
  });

  function endPress(event) {
    if (!press || event.pointerId !== press.id) return;
    presses.push(press.dragging);
    if (presses.length > 2) presses.shift();
    big.classList.remove('dragging');
    press = null;
  }
  big.addEventListener('pointerup', endPress);
  big.addEventListener('pointercancel', endPress);

  mini.addEventListener('dblclick', (event) => {
    const at = offsetIn(mini, event);
    const view = miniView(lastCar, MINI_SPAN);
    onBeam({ x: view.x0 + (at.x / MINI_CSS) * MINI_SPAN, z: view.z0 + (at.y / MINI_CSS) * MINI_SPAN });
  });

  function showOverlay() {
    const open = mode === 'big' || full;
    big.parentElement.classList.toggle('open', open);
    if (!open) {
      shown = frame;   // #1797: the next time it opens it shows the whole frame again
      clearTimeout(sharpTimer);
      sharpTimer = 0;
    }
    if (open) drawBig(lastCar);   // sized and painted at once, not at the next (on a slow renderer much later) frame
  }

  return {
    get mode() {
      return mode;
    },
    toggle() {
      mode = mode === 'mini' ? 'big' : 'mini';
      showOverlay();
      return mode;
    },
    get full() {
      return full;
    },
    /** #1531: Tab held shows the whole-screen map; letting go returns to `mode` (the minimap or the M map). */
    setFull(value) {
      full = Boolean(value);
      showOverlay();
      return full;
    },
    /** #1797: the world box the big map shows now (the frame when not zoomed). */
    get shown() {
      return shown;
    },
    /** #1987: the sharp layer's world box and pixels per metre, or null before it was first painted. */
    get sharp() {
      return sharp && { box: sharp.box, pxPerMetre: sharp.pxPerMetre };
    },
    /** car: { x, z, th } */
    draw(car) {
      lastCar = car;
      drawMini(car);
      if (mode === 'big' || full) drawBig(car);
    }
  };
}
