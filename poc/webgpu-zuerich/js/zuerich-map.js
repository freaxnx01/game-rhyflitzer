// #1493: the PoC's maps, drawn with 2D canvases. #1551: they cover the whole frame. The minimap blits a window of a rolling
// layer (1200 m of roads, buildings and water around the car, painted from the loaded tiles and painted again once the car is
// 300 m off its centre); the big map is one layer of the whole frame, painted once from map.json (fetched when first needed),
// the global water and the far boxes. North is up (see zuerich-map-math.js).
import { worldToMap, miniView, blitRect, arrowPoints, mapLayout, canvasToWorld, rollingLayer } from './zuerich-map-math.js';

const ROLLING_SPAN = 1200;      // m the minimap's rolling layer covers, at 1 px per metre
const ROLLING_RECENTRE = 300;   // m the car may drift from the layer's centre before it is painted again
const REPAINT_MS = 1500;        // the layer follows streaming tiles at most this often
const BIG_PX_PER_M = 0.25;      // the big map's layer: 2125 x 1625 px for the 8500 x 6500 m frame
const MINI_SPAN = 400;          // m the minimap shows
const MINI_CSS = 200;           // px
const COLORS = {
  ground: '#1f2529', water: '#3f78b8', building: '#8a9099', far: '#5d646c', road: '#d9d3c3', roadMinor: '#b9b3a4',
  car: '#ff5a3c', carEdge: '#ffffff', spot: '#ffd34d', ink: '#e9eef4'
};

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

function paintBuildings(ctx, buildings, layout) {
  ctx.fillStyle = COLORS.building;
  ctx.beginPath();
  for (const building of buildings) addPath(ctx, building.ring, layout, true);
  ctx.fill();
}

function newLayer(width, height) {
  const layer = document.createElement('canvas');
  layer.width = width;
  layer.height = height;
  const ctx = layer.getContext('2d');
  ctx.fillStyle = COLORS.ground;
  ctx.fillRect(0, 0, width, height);
  return { layer, ctx };
}

/** The minimap's rolling layer around `centre`: water, roads and buildings of the loaded tiles. */
function paintRolling(view, centre) {
  const size = ROLLING_SPAN;
  const { layer, ctx } = newLayer(size, size);
  const layout = { box: miniView(centre, ROLLING_SPAN), w: size, h: size };
  const reach = ROLLING_SPAN * Math.SQRT1_2;
  paintWater(ctx, view.waterRingsNear(centre.x, centre.z, reach), layout);
  paintRoads(ctx, view.roadsNear(centre.x, centre.z, reach), layout, 1);
  paintBuildings(ctx, view.buildingsNear(centre.x, centre.z, reach), layout);
  return { layer, layout };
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

function paintMapRoads(ctx, roads, layout) {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const road of roads) {
    ctx.beginPath();
    for (let i = 0; i < road.p.length; i += 2) {
      const p = worldToMap(road.p[i], road.p[i + 1], layout);
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    }
    strokeRoad(ctx, Math.max(1, (road.w || 4) * BIG_PX_PER_M * 1.6), (road.w || 4) >= 6);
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

/** The whole frame as one layer: global water and the far boxes now, the roads once `map` (map.json) has arrived. */
function paintBigLayer(frame, view, far, map) {
  const w = Math.round((frame.x1 - frame.x0) * BIG_PX_PER_M);
  const h = Math.round((frame.z1 - frame.z0) * BIG_PX_PER_M);
  const { layer, ctx } = newLayer(w, h);
  const layout = { box: frame, w, h };
  paintWater(ctx, view.water.flatMap((body) => body.rings), layout);
  paintFarBoxes(ctx, far, layout);
  if (map) paintMapRoads(ctx, map.roads, layout);
  return { layer, layout };
}

/**
 * `view` is the tiled world's query API (roadsNear, buildingsNear, waterRingsNear, water), `world` the tiles (onChange), `frame`
 * the frame's box, `far` far.json, `fetchMap()` resolves with map.json, `spots` [{ name, x, z }] the named places. The canvases
 * `mini` and `big` are in the page; `onBeam({ x, z })` is called on a double-click.
 */
export function createMaps({ view, world, frame, far, fetchMap, spots, mini, big, onBeam = () => {} }) {
  const aspect = (frame.x1 - frame.x0) / (frame.z1 - frame.z0);
  const rolling = rollingLayer({ span: ROLLING_SPAN, recentre: ROLLING_RECENTRE });
  let rollingPaint = null;
  let rollingDirty = false;
  let lastPaint = -Infinity;
  world.onChange(() => { rollingDirty = true; });
  let bigPaint = null;
  let mapLoading = false;
  const miniCtx = mini.getContext('2d');
  const bigCtx = big.getContext('2d');
  let mode = 'mini';
  let lastCar = { x: 0, z: 0, th: 0 };
  let full = false;   // Tab held: the map fills the screen, whatever `mode` is

  function repaintRolling(car, now) {
    rolling.recentre(car);
    rollingPaint = paintRolling(view, rolling.centre);
    rollingDirty = false;
    lastPaint = now;
  }

  function refreshRolling(car) {
    const now = performance.now();
    if (rollingPaint === null || rolling.needsRecentre(car) || (rollingDirty && now - lastPaint >= REPAINT_MS)) repaintRolling(car, now);
  }

  // the big map's layer is painted when first needed; map.json (the roads) is fetched then and painted over it on arrival
  function ensureBigLayer() {
    if (bigPaint) return;
    bigPaint = paintBigLayer(frame, view, far, null);
    if (mapLoading) return;
    mapLoading = true;
    fetchMap().then((map) => { bigPaint = paintBigLayer(frame, view, far, map); }, (error) => console.warn('map.json did not load, the big map has no roads', error));
  }

  function drawMini(car) {
    refreshRolling(car);
    const pixels = Math.round(MINI_CSS * fitCanvas(mini, MINI_CSS));
    const src = blitRect(miniView(car, MINI_SPAN), rollingPaint.layout);
    miniCtx.fillStyle = COLORS.ground;
    miniCtx.fillRect(0, 0, pixels, pixels);
    miniCtx.drawImage(rollingPaint.layer, src.sx, src.sy, src.sw, src.sh, 0, 0, pixels, pixels);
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
    bigCtx.drawImage(bigPaint.layer, 0, 0, bigPaint.layout.w, bigPaint.layout.h, ox, oy, mapW, mapH);
    const mapped = { box: frame, w: mapW, h: mapH };
    const at = (x, z) => {
      const p = worldToMap(x, z, mapped);
      return { x: p.x + ox, y: p.y + oy };
    };
    for (const spot of spots) drawSpot(spot, at, mapH);
    const p = at(car.x, car.z);
    drawArrow(bigCtx, p.x, p.y, car.th, mapH * 0.014);
    bigCtx.fillStyle = COLORS.ink;
    bigCtx.font = `bold ${Math.round(mapH * 0.03)}px system-ui, sans-serif`;
    bigCtx.textAlign = 'center';
    bigCtx.fillText('N', ox + mapW / 2, oy + mapH * 0.04);
    bigCtx.font = `${Math.round(mapH * 0.02)}px system-ui, sans-serif`;
    bigCtx.fillText('Doppelklick: hinbeamen', ox + mapW / 2, oy + mapH - mapH * 0.015);
  }

  // the click's offset in the canvas's own CSS pixels (inside its border)
  const offsetIn = (canvas, event) => {
    const rect = canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left - canvas.clientLeft, y: event.clientY - rect.top - canvas.clientTop };
  };

  big.addEventListener('dblclick', (event) => {
    const at = offsetIn(big, event);
    const point = canvasToWorld(at.x, at.y, currentLayout(), { box: frame });
    if (point) onBeam(point);
  });

  mini.addEventListener('dblclick', (event) => {
    const at = offsetIn(mini, event);
    const view = miniView(lastCar, MINI_SPAN);
    onBeam({ x: view.x0 + (at.x / MINI_CSS) * MINI_SPAN, z: view.z0 + (at.y / MINI_CSS) * MINI_SPAN });
  });

  function showOverlay() {
    const open = mode === 'big' || full;
    big.parentElement.classList.toggle('open', open);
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
    /** car: { x, z, th } */
    draw(car) {
      lastCar = car;
      drawMini(car);
      if (mode === 'big' || full) drawBig(car);
    }
  };
}
