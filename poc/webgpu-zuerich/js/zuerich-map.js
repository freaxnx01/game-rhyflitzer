// #1493: the PoC's maps, drawn with 2D canvases. The static layers (water, roads, buildings) are painted once into
// an offscreen canvas of the whole slice; every frame only blits a window of it (minimap) or all of it (big map) and
// draws the car arrow, so 4000 buildings are never redrawn. North is up (see zuerich-map-math.js).
import { worldToMap, miniView, blitRect, arrowPoints } from './zuerich-map-math.js';

const LAYER_PX_PER_M = 1;       // the offscreen layer: 2250 px for the 2250 m slice
const MINI_SPAN = 400;          // m the minimap shows
const MINI_CSS = 200;           // px
const BIG_HEIGHT_SHARE = 0.8;   // the big map's share of the viewport height
const COLORS = {
  ground: '#1f2529', water: '#3f78b8', building: '#8a9099', road: '#d9d3c3', roadMinor: '#b9b3a4',
  car: '#ff5a3c', carEdge: '#ffffff', spot: '#ffd34d', ink: '#e9eef4'
};

function paintWater(ctx, water, box, size) {
  ctx.fillStyle = COLORS.water;
  for (const body of water) {
    ctx.beginPath();
    for (const ring of body.rings) addPath(ctx, ring, box, size, true);
    ctx.fill('evenodd');
  }
}

function addPath(ctx, pts, box, size, close) {
  pts.forEach(([x, z], i) => {
    const p = worldToMap(x, z, box, size);
    if (i === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  });
  if (close) ctx.closePath();
}

function paintRoads(ctx, roads, box, size) {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const road of roads) {
    ctx.beginPath();
    addPath(ctx, road.pts, box, size, false);
    ctx.lineWidth = Math.max(2, (road.w || 4) * LAYER_PX_PER_M);
    ctx.strokeStyle = (road.w || 4) >= 6 ? COLORS.road : COLORS.roadMinor;
    ctx.stroke();
  }
}

function paintBuildings(ctx, buildings, box, size) {
  ctx.fillStyle = COLORS.building;
  ctx.beginPath();
  for (const building of buildings) addPath(ctx, building.ring, box, size, true);
  ctx.fill();
}

/** The whole slice as one offscreen canvas. */
function paintStaticLayer(slice, box) {
  const size = Math.round((box.x1 - box.x0) * LAYER_PX_PER_M);
  const layer = document.createElement('canvas');
  layer.width = size;
  layer.height = size;
  const ctx = layer.getContext('2d');
  ctx.fillStyle = COLORS.ground;
  ctx.fillRect(0, 0, size, size);
  paintWater(ctx, slice.water, box, size);
  paintRoads(ctx, slice.roads, box, size);
  paintBuildings(ctx, slice.buildings, box, size);
  return { layer, size };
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

function fitCanvas(canvas, cssSize) {
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  const pixels = Math.round(cssSize * ratio);
  if (canvas.width !== pixels) {
    canvas.width = pixels;
    canvas.height = pixels;
  }
  canvas.style.width = `${cssSize}px`;
  canvas.style.height = `${cssSize}px`;
  return pixels;
}

/**
 * `slice` is the sliced world, `box` the slice box, `spots` [{ name, x, z }] the named places, `car` gives
 * `root.position` (x, z) and `heading` (th, game convention). The canvases `mini` and `big` are in the page.
 */
export function createMaps({ slice, box, spots, mini, big }) {
  const { layer, size: layerSize } = paintStaticLayer(slice, box);
  const miniCtx = mini.getContext('2d');
  const bigCtx = big.getContext('2d');
  let mode = 'mini';

  function drawMini(car) {
    const pixels = fitCanvas(mini, MINI_CSS);
    const view = miniView(car, MINI_SPAN);
    const src = blitRect(view, box, layerSize);
    miniCtx.fillStyle = COLORS.ground;
    miniCtx.fillRect(0, 0, pixels, pixels);
    miniCtx.drawImage(layer, src.sx, src.sy, src.sw, src.sh, 0, 0, pixels, pixels);
    drawArrow(miniCtx, pixels / 2, pixels / 2, car.th, pixels * 0.07);
    miniCtx.fillStyle = COLORS.ink;
    miniCtx.font = `bold ${Math.round(pixels * 0.08)}px system-ui, sans-serif`;
    miniCtx.textAlign = 'center';
    miniCtx.fillText('N', pixels / 2, pixels * 0.1);
  }

  function drawSpot(spot, pixels) {
    const p = worldToMap(spot.x, spot.z, box, pixels);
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

  function drawBig(car) {
    const pixels = fitCanvas(big, Math.round(window.innerHeight * BIG_HEIGHT_SHARE));
    bigCtx.drawImage(layer, 0, 0, layerSize, layerSize, 0, 0, pixels, pixels);
    for (const spot of spots) drawSpot(spot, pixels);
    const p = worldToMap(car.x, car.z, box, pixels);
    drawArrow(bigCtx, p.x, p.y, car.th, pixels * 0.014);
    bigCtx.fillStyle = COLORS.ink;
    bigCtx.font = `bold ${Math.round(pixels * 0.03)}px system-ui, sans-serif`;
    bigCtx.textAlign = 'center';
    bigCtx.fillText('N', pixels / 2, pixels * 0.04);
  }

  return {
    get mode() {
      return mode;
    },
    toggle() {
      mode = mode === 'mini' ? 'big' : 'mini';
      big.parentElement.classList.toggle('open', mode === 'big');
      return mode;
    },
    /** car: { x, z, th } */
    draw(car) {
      drawMini(car);
      if (mode === 'big') drawBig(car);
    }
  };
}
