// #2126: the painted faces of the two Sisseln steles and the Advent page of their LED screen, from the maintainer's
// video (docs/ai-notes/feedback/2026-12-15-info-boards/). Recognisable but simplified: the coat of arms, the lettering
// and the wave are drawn, never a photo. Pure apart from the 2D context it is handed -- no DOM, no three.js.

export const STELE_TEX = { w: 256, h: 620 };   // px for one 1.2 x 2.9 m face
export const FLAME = '#ffcc33';                // only the lit Advent candles wear it, so counting them is counting flames

const METAL = '#a8adb4', INK = '#3b4047', WHITE = '#ffffff';
const SHIELD_GREEN = '#4f9c43', WAVE_LIGHT = '#5fb8e6', WAVE_DARK = '#1f7ab8';
const WREATH = '#2f6b33', WREATH_DARK = '#1d4a22', CANDLE = '#c8372d';
const font = (px) => `700 ${Math.round(px)}px sans-serif`;

// the greeting runs the length of the slab, so it is shrunk to the run it has rather than clipped
function fittedFont(g, text, px, run) {
  g.font = font(px);
  const width = g.measureText(text).width;
  if (width > run) g.font = font(px * run / width);
}

// the municipal arms as the video shows them: a green shield, a white river running up from the lower left, and the
// three-pronged fish spear crossing it, its head in the upper left
function drawArms(g, x, y, w, h) {
  g.save();
  g.beginPath();
  g.moveTo(x, y); g.lineTo(x + w, y); g.lineTo(x + w, y + h * 0.55);
  g.quadraticCurveTo(x + w, y + h, x + w / 2, y + h);
  g.quadraticCurveTo(x, y + h, x, y + h * 0.55);
  g.closePath();
  g.fillStyle = SHIELD_GREEN; g.fill();
  g.clip();                                        // everything below stays inside the shield
  g.strokeStyle = WHITE; g.lineCap = 'butt'; g.lineWidth = h * 0.11;
  g.beginPath();
  g.moveTo(x - w * 0.1, y + h * 0.95);
  g.quadraticCurveTo(x + w * 0.5, y + h * 0.52, x + w * 1.1, y + h * 0.42);
  g.stroke();
  drawFishSpear(g, x + w * 0.22, y + h * 0.18, x + w * 0.78, y + h * 0.95, h * 0.09);
  g.restore();
}

// a shaft from its three-pronged head to its butt. The prongs are turned in arithmetic, not with ctx.rotate, so a
// face keeps its single turn for the vertical greeting.
function drawFishSpear(g, headX, headY, buttX, buttY, width) {
  const len = Math.hypot(buttX - headX, buttY - headY);
  const dx = (buttX - headX) / len, dy = (buttY - headY) / len;
  g.strokeStyle = WHITE; g.lineCap = 'round'; g.lineWidth = width;
  g.beginPath(); g.moveTo(headX, headY); g.lineTo(buttX, buttY); g.stroke();
  g.lineWidth = width * 0.8;
  for (const a of [-0.5, 0.5]) {                   // the outer prongs; the middle one is the shaft's own tip
    const px = -dx * Math.cos(a) + dy * Math.sin(a), py = -dx * Math.sin(a) - dy * Math.cos(a);
    g.beginPath();
    g.moveTo(headX + dx * len * 0.16, headY + dy * len * 0.16);
    g.lineTo(headX + dx * len * 0.16 + px * len * 0.22, headY + dy * len * 0.16 + py * len * 0.22);
    g.stroke();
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
  const armsW = w * 0.24, armsH = armsW * 1.2;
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
