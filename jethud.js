// jethud.js — #2133: the Venom's green cockpit HUD, drawn every frame onto the 2D <canvas id="jethud"> that
// index.html keeps in #hud (game.js owns the canvas, sizes it to the window at min(dpr, 2) and calls
// drawJetHud from hud()). Monochrome green #46ff8c with a soft glow: a moving airspeed tape left (km/h),
// an altitude tape right (m ü. M., the radar height R under it), a heading tape top (000-359), the
// flight-path symbol over the gunsight, G under the speed tape, VS under the altitude tape and THR under
// the symbol. No pitch ladder and no horizon line (the #2133 decision: restless in loops, more work). The
// ticks and rectangles come from the pure hudtape.js, the g formatting from flighthud.js; only numbers and
// the universal tags G, VS, R, THR -- nothing translated.
// Spec: docs/superpowers/specs/2026-12-19-venom-flight-hud-design.md
import { tapeTicks, headingTicks, hudLayout } from './hudtape.js';
import { formatG, formatSigned } from './flighthud.js';

const GREEN = '#46ff8c';
const FONT = '"Barlow Condensed", sans-serif';
const SPEED_OPTS = { span: 120, step: 20, major: 100 };   // km/h
const ALT_OPTS = { span: 400, step: 50, major: 200 };     // m ü. M.
const HDG_OPTS = { span: 60, step: 5, major: 10 };        // degrees

// clear the canvas, then draw the HUD from `data` -- nothing when data.on is falsy. w and h are CSS pixels;
// the caller sizes the canvas w * min(dpr, 2), so the transform maps CSS to device pixels (shadowBlur is
// applied in device pixels, hence the k factor on it)
export function drawJetHud(ctx, w, h, data) {
  const k = (ctx.canvas.width || 1) / (w || 1);
  ctx.setTransform(k, 0, 0, k, 0, 0);
  ctx.clearRect(0, 0, w, h);
  if (!data || !data.on) return;
  const L = hudLayout(w, h);
  ctx.strokeStyle = ctx.fillStyle = GREEN;
  ctx.shadowColor = GREEN;
  ctx.shadowBlur = 6 * k;
  ctx.lineWidth = Math.max(1, h / 600);
  ctx.textBaseline = 'middle';
  vTape(ctx, L.speed, data.speed, SPEED_OPTS, -1);
  vTape(ctx, L.alt, data.alt, ALT_OPTS, 1, `R ${Math.round(data.agl)}`);
  hTape(ctx, L.heading, data.hdg);
  flightPath(ctx, L.symbol);
  tag(ctx, L.g, `G ${formatG(data.g, data.lang, data.navLang)}`, 'left');
  tag(ctx, L.vs, `VS ${formatSigned(data.vs)}`, 'right');
  tag(ctx, L.thr, `THR ${data.thr}`, 'center');
  ctx.shadowBlur = 0;
}

// a vertical tape: ticks and their numbers moving with the value, the exact value boxed at the tape's centre
// on the inner edge, with a caret towards the screen centre; `note` is one more line under the box (the
// altitude tape's radar height). Ticks behind the box and its note are left out, so the exact number reads
function vTape(ctx, r, value, opts, side, note = null) {
  const inner = side < 0 ? r.x + r.w : r.x;
  const midY = r.y + r.h / 2, half = r.h / 2 - r.h * 0.07;
  const f = Math.max(9, r.h * 0.075), boxF = Math.max(11, r.h * 0.11);
  const boxW = Math.max(46, boxF * 3.4), boxH = boxF * 1.4, noteH = note ? boxF * 1.3 : 0;
  ctx.font = `700 ${f}px ${FONT}`;
  ctx.textAlign = side < 0 ? 'right' : 'left';
  for (const t of tapeTicks(value, opts)) {
    const y = midY + t.pos * half;
    if (Math.abs(y - midY) < boxH / 2 + noteH + f * 0.5) continue;
    const len = (t.major ? 0.075 : 0.04) * r.h;
    ctx.beginPath();
    if (side < 0) { ctx.moveTo(inner - len, y); ctx.lineTo(inner, y); }
    else { ctx.moveTo(inner, y); ctx.lineTo(inner + len, y); }
    ctx.stroke();
    ctx.fillText(String(Math.round(t.value)), side < 0 ? inner - len - f * 0.3 : inner + len + f * 0.3, y);
  }
  const bx = side < 0 ? inner - boxW : inner, by = midY - boxH / 2;
  ctx.strokeRect(bx, by, boxW, boxH);
  ctx.font = `700 ${boxF}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText(String(Math.round(value)), bx + boxW / 2, by + boxH / 2);
  if (note) {
    ctx.font = `700 ${boxF * 0.85}px ${FONT}`;
    ctx.textAlign = side < 0 ? 'right' : 'left';
    ctx.fillText(note, side < 0 ? r.x + r.w : r.x, by + boxH + noteH / 2);
  }
  ctx.beginPath();   // the caret off the box's inner edge, pointing at the flight path
  ctx.moveTo(inner, midY - boxH * 0.14);
  ctx.lineTo(side < 0 ? inner + r.h * 0.015 : inner - r.h * 0.015, midY);
  ctx.lineTo(inner, midY + boxH * 0.14);
  ctx.fill();
}

// the heading tape: ticks and three-digit labels moving with the heading, a centre caret under them and the
// exact heading boxed below, all inside the heading rectangle
function hTape(ctx, r, hdg) {
  const cx = r.x + r.w / 2, half = r.w / 2 - r.w * 0.03;
  const f = Math.max(9, r.h * 0.24);
  const y0 = r.y + r.h * 0.06, majorLen = r.h * 0.20, minorLen = r.h * 0.11;
  ctx.font = `700 ${f}px ${FONT}`;
  ctx.textAlign = 'center';
  for (const t of headingTicks(hdg, HDG_OPTS)) {
    const x = cx + t.pos * half, len = t.major ? majorLen : minorLen;
    ctx.beginPath(); ctx.moveTo(x, y0); ctx.lineTo(x, y0 + len); ctx.stroke();
    if (t.major) ctx.fillText(String(t.value).padStart(3, '0'), x, y0 + len + f * 0.6);
  }
  const boxF = f * 1.1, boxW = Math.max(44, boxF * 2.6), boxH = boxF * 1.35;
  const by = r.y + r.h - boxH, bx = cx - boxW / 2;
  ctx.font = `700 ${boxF}px ${FONT}`;
  ctx.strokeRect(bx, by, boxW, boxH);
  ctx.fillText(String(Math.round(hdg)).padStart(3, '0'), cx, by + boxH / 2);
  const labelsBottom = y0 + majorLen + f * 1.1, caretH = Math.min(r.h * 0.12, by - 2 - labelsBottom);
  if (caretH > 2) {   // the centre caret, pointing up at the tick row from the box; nothing where the labels end
    ctx.beginPath();
    ctx.moveTo(cx, by - caretH);
    ctx.lineTo(cx - boxW * 0.09, by);
    ctx.lineTo(cx + boxW * 0.09, by);
    ctx.fill();
  }
}

// the flight-path symbol in the centre, over the gunsight: a small circle with wings and a top tick
function flightPath(ctx, r) {
  const cx = r.x + r.w / 2, cy = r.y + r.h / 2, u = Math.max(0.75, r.h / 46);
  ctx.beginPath(); ctx.arc(cx, cy, 6 * u, 0, 2 * Math.PI); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx - 15 * u, cy); ctx.lineTo(cx - 6 * u, cy);
  ctx.moveTo(cx + 6 * u, cy); ctx.lineTo(cx + 15 * u, cy);
  ctx.moveTo(cx, cy - 6 * u); ctx.lineTo(cx, cy - 12 * u);
  ctx.stroke();
}

// one green number with its tag, inside its own rectangle -- G under the speed tape, VS under the altitude
// tape, THR under the symbol
function tag(ctx, r, text, align) {
  const f = Math.max(10, r.h * 0.42);
  ctx.font = `700 ${f}px ${FONT}`;
  ctx.textAlign = align;
  ctx.fillText(text, align === 'left' ? r.x : align === 'right' ? r.x + r.w : r.x + r.w / 2, r.y + r.h / 2);
}
