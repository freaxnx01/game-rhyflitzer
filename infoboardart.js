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

// the municipal arms: a green shield, two white rivers and the three-pronged fish spear in the upper right
function drawArms(g, x, y, w, h) {
  g.save();
  g.beginPath();
  g.moveTo(x, y); g.lineTo(x + w, y); g.lineTo(x + w, y + h * 0.55);
  g.quadraticCurveTo(x + w, y + h, x + w / 2, y + h);
  g.quadraticCurveTo(x, y + h, x, y + h * 0.55);
  g.closePath();
  g.fillStyle = SHIELD_GREEN; g.fill();
  g.clip();                                        // everything below stays inside the shield
  g.strokeStyle = WHITE; g.lineCap = 'round'; g.lineWidth = h * 0.09;
  g.beginPath(); g.moveTo(x + w * 1.1, y + h * 0.12); g.lineTo(x - w * 0.1, y + h * 0.92); g.stroke();
  g.beginPath(); g.moveTo(x - w * 0.1, y + h * 0.48); g.lineTo(x + w * 0.62, y + h * 1.05); g.stroke();
  drawFishSpear(g, x + w * 0.6, y + h * 0.52, w * 0.55);
  g.restore();
}

// a fork of three prongs on a shaft, pointing up and to the right. The prong directions are turned in arithmetic,
// not with ctx.rotate, so the faces keep their single turn for the vertical greeting.
function drawFishSpear(g, baseX, baseY, len) {
  const dx = 0.56, dy = -0.83;                     // unit direction of the shaft
  const tipX = baseX + dx * len * 0.66, tipY = baseY + dy * len * 0.66;
  g.strokeStyle = WHITE; g.lineCap = 'round'; g.lineWidth = len * 0.1;
  g.beginPath(); g.moveTo(baseX, baseY); g.lineTo(tipX, tipY); g.stroke();
  for (const a of [-0.45, 0, 0.45]) {
    const px = dx * Math.cos(a) - dy * Math.sin(a), py = dx * Math.sin(a) + dy * Math.cos(a);
    g.beginPath(); g.moveTo(tipX, tipY); g.lineTo(tipX + px * len * 0.38, tipY + py * len * 0.38); g.stroke();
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
// armsLeft mirrors the header, as the real board's two sides do.
function drawFace(g, w, h, greeting, armsLeft) {
  g.fillStyle = METAL; g.fillRect(0, 0, w, h);
  const armsW = w * 0.24, armsH = armsW * 1.2;
  drawArms(g, armsLeft ? w * 0.07 : w * 0.69, h * 0.025, armsW, armsH);

  g.fillStyle = INK; g.textBaseline = 'middle';
  g.textAlign = armsLeft ? 'right' : 'left';
  const headX = armsLeft ? w * 0.93 : w * 0.07;
  g.font = font(w * 0.07); g.fillText('Gemeinde', headX, h * 0.055);
  g.font = font(w * 0.145); g.fillText('Sisseln', headX, h * 0.105);

  g.save();
  g.translate(w * 0.32, h * 0.76);
  g.rotate(-Math.PI / 2);                          // +x now points up the slab: the greeting reads bottom to top
  g.textAlign = 'left'; g.fillStyle = INK;
  fittedFont(g, greeting, w * 0.115, h * 0.54);
  g.fillText(greeting, 0, 0);
  g.restore();

  drawWave(g, w, h);
}

export const drawSteleFront = (g, w, h) => drawFace(g, w, h, 'Herzlich willkommen', true);
export const drawSteleBack = (g, w, h) => drawFace(g, w, h, 'Auf Wiedersehen', false);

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
  fittedFont(g, text, h * 0.17, w * 0.92);
  g.fillText(text, w / 2, h * 0.17);
  drawWreath(g, w / 2, h * 0.68, Math.min(w, h) * 0.3, week);
}

function drawWreath(g, cx, cy, r, lit) {
  g.strokeStyle = WREATH; g.lineWidth = r * 0.42; g.lineCap = 'butt';
  g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.stroke();
  g.strokeStyle = WREATH_DARK; g.lineWidth = r * 0.1;          // a few sprigs, so the ring is not a flat donut
  for (let i = 0; i < 12; i++) {
    const a = i * Math.PI / 6;
    g.beginPath();
    g.moveTo(cx + Math.cos(a) * r * 0.82, cy + Math.sin(a) * r * 0.82);
    g.lineTo(cx + Math.cos(a + 0.35) * r * 1.18, cy + Math.sin(a + 0.35) * r * 1.18);
    g.stroke();
  }
  const candleW = r * 0.22, candleH = r * 0.75;
  for (let i = 0; i < 4; i++) {
    const a = Math.PI * (1.25 + i * 0.5);                      // the four candles stand on the ring, evenly spaced
    const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
    g.fillStyle = CANDLE; g.fillRect(x - candleW / 2, y - candleH, candleW, candleH);
    if (i >= lit) continue;
    g.fillStyle = FLAME;
    g.beginPath(); g.ellipse(x, y - candleH - candleW * 0.45, candleW * 0.3, candleW * 0.55, 0, 0, Math.PI * 2); g.fill();
  }
}
