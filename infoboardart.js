// #2126: the painted faces of the two Sisseln steles and the Advent page of their LED screen, from the maintainer's
// video (docs/ai-notes/feedback/2026-12-15-info-boards/). Recognisable but simplified: the coat of arms, the lettering
// and the wave are drawn, never a photo. Pure apart from the 2D context it is handed -- no DOM, no three.js.

// px for one 1.2 x 2.9 m face. Kept under 512 x 512 px in area: above that Chromium moves a 2D canvas to the GPU, and
// the GPU browser the screenshots are taken on then blanks the whole canvas at the first path fill.
export const STELE_TEX = { w: 320, h: 775 };
export const FLAME = '#ffcc33';                // only the lit Advent candles wear it, so counting them is counting flames

const METAL = '#a8adb4', INK = '#3b4047', WHITE = '#ffffff', BLACK = '#111111';
const SHIELD_GREEN = '#0f9a47', WAVE_LIGHT = '#5fb8e6', WAVE_DARK = '#1f7ab8';
const WREATH = '#2f6b33', WREATH_DARK = '#1d4a22', CANDLE = '#c8372d';
const font = (px) => `700 ${Math.round(px)}px sans-serif`;

// the greeting runs the length of the slab, so it is shrunk to the run it has rather than clipped
function fittedFont(g, text, px, run) {
  g.font = font(px);
  const width = g.measureText(text).width;
  if (width > run) g.font = font(px * run / width);
}

// The municipal arms, redrawn from the blazon: "In Grün weisser Schräglinksfluss mit Einmündung vom linken Schildfuss
// her, im rechten Obereck schräg gestelltes dreizackiges weisses Fischspeereisen". Heraldic left and right are the
// bearer's, so the Rhine falls from the upper right, the Sissle joins it from the lower right and the spear head sits
// upper left. Outlines in shield units, (0,0) the upper left corner and (1,1) the lower right one.
const RHINE = [
  [0.81, -0.06], [0.79, 0.04], [0.74, 0.12], [0.68, 0.17], [0.60, 0.215], [0.535, 0.27], [0.495, 0.345], [0.455, 0.415],
  [0.39, 0.455], [0.30, 0.49], [0.23, 0.53], [0.19, 0.60], [0.15, 0.66], [0.06, 0.71], [-0.08, 0.76],   // far bank
  [0.10, 0.96], [0.18, 0.87], [0.28, 0.83], [0.34, 0.77], [0.37, 0.69], [0.43, 0.63], [0.50, 0.59], [0.55, 0.555],
  [0.635, 0.48], [0.67, 0.41], [0.73, 0.36], [0.80, 0.335], [0.87, 0.30], [0.92, 0.24], [0.95, 0.18], [1.08, 0.08],
  [1.08, -0.06],
];
const SISSLE = [
  [0.50, 0.50], [0.55, 0.555], [0.58, 0.61], [0.64, 0.64], [0.69, 0.675], [0.72, 0.74], [0.78, 0.77], [0.82, 0.82],
  [0.87, 0.90], [1.02, 0.86], [0.93, 0.76], [0.89, 0.69], [0.83, 0.665], [0.79, 0.615], [0.75, 0.56], [0.68, 0.53],
  [0.635, 0.48], [0.60, 0.42],
];
// one half of the fish spear head, from the socket's end round to the tip of the middle prong: [along the prongs,
// across them], in shield widths from the middle of the cross bar. The other half is its mirror image.
const SPEAR_HALF = [
  [-0.20, 0.034], [-0.03, 0.034], [-0.03, 0.19], [0.03, 0.19], [0.03, 0.163], [0.185, 0.163], [0.185, 0.195],
  [0.28, 0.14], [0.185, 0.085], [0.185, 0.117], [0.075, 0.117], [0.045, 0.10], [0.035, 0.07], [0.045, 0.04],
  [0.075, 0.023], [0.185, 0.023], [0.185, 0.055], [0.28, 0],
];
const SPEAR_HOLES = [-0.165, -0.125, -0.085];      // the three rivet holes along the socket

// a closed, rounded outline: it runs through the middle of every side and bends at the points
function tracePath(g, points) {
  const mid = (i) => {
    const a = points[i % points.length], b = points[(i + 1) % points.length];
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  };
  g.beginPath();
  g.moveTo(...mid(points.length - 1));
  points.forEach((p, i) => g.quadraticCurveTo(p[0], p[1], ...mid(i)));
  g.closePath();
}

function traceShield(g, x, y, w, h) {
  g.beginPath();
  g.moveTo(x, y); g.lineTo(x + w, y); g.lineTo(x + w, y + h - w / 2);
  g.arc(x + w / 2, y + h - w / 2, w / 2, 0, Math.PI);   // the round foot of the shield
  g.closePath();
}

export function drawArms(g, x, y, w, h) {
  const outline = w * 0.022;
  g.save();
  traceShield(g, x, y, w, h);
  g.fillStyle = SHIELD_GREEN; g.fill();
  g.clip();                                        // everything below stays inside the shield
  const rivers = [RHINE, SISSLE].map((bank) => bank.map(([u, v]) => [x + u * w, y + v * h]));
  g.lineJoin = 'round'; g.strokeStyle = BLACK; g.lineWidth = outline * 2;   // its inner half ends up under the white
  for (const river of rivers) { tracePath(g, river); g.stroke(); }
  g.fillStyle = WHITE;
  for (const river of rivers) { tracePath(g, river); g.fill(); }
  drawFishSpearHead(g, x + w * 0.215, y + h * 0.178, w, outline);
  g.restore();
  g.lineJoin = 'round'; g.strokeStyle = BLACK; g.lineWidth = outline * 2;
  traceShield(g, x, y, w, h); g.stroke();
}

// the head alone, no shaft: its socket to the upper left, three barbed prongs to the lower right. It is turned in
// arithmetic, not with ctx.rotate, so a face keeps its single turn for the vertical greeting.
function drawFishSpearHead(g, cx, cy, size, outline) {
  const turn = Math.SQRT1_2;                       // 45 degrees
  const place = ([along, across]) => [cx + (along + across) * turn * size, cy + (along - across) * turn * size];
  const mirrored = SPEAR_HALF.slice(0, -1).reverse().map(([along, across]) => [along, -across]);
  g.beginPath();
  [...SPEAR_HALF, ...mirrored].map(place).forEach(([px, py], i) => (i ? g.lineTo(px, py) : g.moveTo(px, py)));
  g.closePath();
  g.fillStyle = WHITE; g.fill();
  g.strokeStyle = BLACK; g.lineWidth = outline * 0.5; g.stroke();
  g.fillStyle = BLACK;
  for (const along of SPEAR_HOLES) {
    const [px, py] = place([along, 0]);
    g.beginPath(); g.arc(px, py, size * 0.013, 0, Math.PI * 2); g.fill();
  }
}

// the blue wave across the bottom third: a light field, a darker band under it and a white line along the crest
function drawWave(g, w, h) {
  const crest = h * 0.80;
  g.fillStyle = WAVE_LIGHT;
  g.beginPath(); g.moveTo(0, crest + h * 0.055);
  g.bezierCurveTo(w * 0.38, crest - h * 0.035, w * 0.62, crest + h * 0.075, w, crest + h * 0.005);
  g.lineTo(w, h); g.lineTo(0, h); g.closePath(); g.fill();
  g.fillStyle = WAVE_DARK;
  g.beginPath(); g.moveTo(0, crest + h * 0.115);
  g.bezierCurveTo(w * 0.42, crest + h * 0.035, w * 0.66, crest + h * 0.135, w, crest + h * 0.065);
  g.lineTo(w, h); g.lineTo(0, h); g.closePath(); g.fill();
  g.strokeStyle = WHITE; g.lineWidth = h * 0.006;
  g.beginPath(); g.moveTo(0, crest + h * 0.025);
  g.bezierCurveTo(w * 0.38, crest - h * 0.06, w * 0.62, crest + h * 0.05, w, crest - h * 0.02);
  g.stroke();
}

// one broad face: the arms and "Gemeinde Sisseln" at the top, the greeting along the slab, the wave at the foot.
// `left` keeps both on the half of the face the screen does not cover -- the screen hangs over the road-side edge,
// which is the near edge of the front face and the far edge of the back face.
function drawFace(g, w, h, greeting, left) {
  g.fillStyle = METAL; g.fillRect(0, 0, w, h);
  const armsW = w * 0.24, armsH = armsW * 1.125;
  drawArms(g, left ? w * 0.07 : w * 0.69, h * 0.025, armsW, armsH);

  g.fillStyle = INK; g.textBaseline = 'middle';
  g.textAlign = left ? 'right' : 'left';
  const headX = left ? w * 0.93 : w * 0.07;
  g.font = font(w * 0.07); g.fillText('Gemeinde', headX, h * 0.055);
  g.font = font(w * 0.145); g.fillText('Sisseln', headX, h * 0.105);

  g.save();
  g.translate(left ? w * 0.33 : w * 0.72, h * 0.78);
  g.rotate(-Math.PI / 2);                          // +x now points up the slab: the greeting reads bottom to top
  g.textAlign = 'left'; g.fillStyle = INK;
  fittedFont(g, greeting, w * 0.135, h * 0.56);
  g.fillText(greeting, 0, 0);
  g.restore();

  drawWave(g, w, h);
}

// the screen hangs over the front face's low-x half and the back face's high-x half (one box side is the mirror of
// the other), so the two faces carry their lettering on opposite halves
export const drawSteleFront = (g, w, h) => drawFace(g, w, h, 'Herzlich willkommen', false);
export const drawSteleBack = (g, w, h) => drawFace(g, w, h, 'Auf Wiedersehen', true);

// a narrow side: plain metal with a ventilation grille at the top and at the bottom
export function drawSteleSide(g, w, h) {
  g.fillStyle = METAL; g.fillRect(0, 0, w, h);
  const slat = h * 0.008, gap = slat * 2.4;
  g.fillStyle = '#6f757c';
  for (const start of [h * 0.03, h * 0.90]) {
    for (let i = 0; i < 7; i++) g.fillRect(w * 0.18, start + i * gap, w * 0.64, slat);
  }
}

// the Advent page of the LED screen: the greeting over a wreath whose lit candles count the Advent week
export function drawAdventPage(g, w, h, week, text, colors) {
  g.fillStyle = colors.bg; g.fillRect(0, 0, w, h);
  g.fillStyle = colors.fg; g.textAlign = 'center'; g.textBaseline = 'middle';
  fittedFont(g, text, h * 0.16, w * 0.92);
  g.fillText(text, w / 2, h * 0.16);
  drawWreath(g, w / 2, h * 0.70, h * 0.34, colors.bg, week);
}

// the wreath lies on the page, seen from a little above: a flat green ring with four candles standing on its far side
function drawWreath(g, cx, cy, rx, hole, lit) {
  const ry = rx * 0.45;
  g.fillStyle = WREATH;
  g.beginPath(); g.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); g.fill();
  g.fillStyle = hole;
  g.beginPath(); g.ellipse(cx, cy, rx * 0.5, ry * 0.45, 0, 0, Math.PI * 2); g.fill();
  g.strokeStyle = WREATH_DARK; g.lineWidth = rx * 0.05; g.lineCap = 'round';   // sprigs, so the ring is not a flat donut
  for (let i = 0; i < 14; i++) {
    const a = i * Math.PI / 7;
    g.beginPath();
    g.moveTo(cx + Math.cos(a) * rx * 0.55, cy + Math.sin(a) * ry * 0.55);
    g.lineTo(cx + Math.cos(a + 0.4) * rx * 1.02, cy + Math.sin(a + 0.4) * ry * 1.02);
    g.stroke();
  }
  const candleW = rx * 0.17, candleH = rx * 0.8, baseY = cy - ry * 0.6;
  for (let i = 0; i < 4; i++) {
    const x = cx + (i - 1.5) * rx * 0.42;
    g.fillStyle = CANDLE; g.fillRect(x - candleW / 2, baseY - candleH, candleW, candleH);
    if (i >= lit) continue;
    g.fillStyle = FLAME;
    g.beginPath(); g.ellipse(x, baseY - candleH - candleW * 0.5, candleW * 0.34, candleW * 0.62, 0, 0, Math.PI * 2); g.fill();
  }
}
