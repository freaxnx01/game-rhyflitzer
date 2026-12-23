// #2558: the small shared canvas textures of the landmark facades (landmarkfacade.js): timber battens (1 m x 2 m, the pitch of
// the real cladding) and an atlas of glass, glass door and roller-shutter cells. Drawn, not photographed: a few KB each, so
// the iPad 7 (#2200) pays nothing for them. Each draw takes a 2d context and its size; the game wraps them in makeTex.

import { ATLAS_CELLS } from './landmarkfacade.js';
import { drawArms } from './infoboardart.js';

export const BATTEN_SIZE = [128, 256];   // 1 m x 2 m
export const ATLAS_SIZE = [64 * ATLAS_CELLS.count, 128];
export const SIGN_SIZE = [512, 64];

// a stable pseudo-random 0..1 per (i, salt): the weathering of one batten, the same on every run
function noise(i, salt) { let h = (i * 374761393 + salt * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }

// 8 battens of 16 px (0.125 m); `gap` is the share of the pitch that is the dark joint: 0.2 for tight cladding, 0.4 for open slats
export function drawBattens(g, w, h, gap = 0.2) {
  const n = 8, pitch = w / n, joint = Math.max(2, Math.round(pitch * gap));
  g.fillStyle = '#4a443d'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < n; i++) {
    const tone = 0.86 + 0.14 * noise(i, 1), x = i * pitch, bw = pitch - joint;
    for (let y = 0; y < h; y += 16) {   // a streak of grain every 16 px, each its own shade
      const k = tone * (0.93 + 0.07 * noise(i * 31 + y, 2)), v = Math.round(255 * k);
      g.fillStyle = `rgb(${v},${v},${Math.round(v * 0.97)})`; g.fillRect(x, y, bw, 16);
    }
    g.fillStyle = 'rgba(255,255,255,0.22)'; g.fillRect(x, 0, 1, h);   // the lit edge
    g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x + bw - 1, 0, 1, h);   // the shaded edge beside the joint
  }
}

function glassCell(g, x, w, h, panes) {
  const sky = g.createLinearGradient(0, 0, 0, h); sky.addColorStop(0, '#b4cad8'); sky.addColorStop(0.55, '#70889a'); sky.addColorStop(1, '#46586a');
  g.fillStyle = sky; g.fillRect(x, 0, w, h);
  g.fillStyle = 'rgba(255,255,255,0.13)'; g.beginPath(); g.moveTo(x + w * 0.1, h); g.lineTo(x + w * 0.55, 0); g.lineTo(x + w * 0.8, 0); g.lineTo(x + w * 0.35, h); g.closePath(); g.fill();   // a reflection streak
  g.fillStyle = '#d4d4cf';
  if (panes === 2 || panes === 4) g.fillRect(x + w / 2 - 2, 0, 4, h);
  if (panes === 4) g.fillRect(x, h / 2 - 2, w, 4);
}

function doorCell(g, x, w, h) {
  const sky = g.createLinearGradient(0, 0, 0, h); sky.addColorStop(0, '#bdd0dc'); sky.addColorStop(1, '#5d7080');
  g.fillStyle = sky; g.fillRect(x, 0, w, h);
  g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(x, h * 0.42, w, h * 0.1);   // the frosted safety band
  g.fillStyle = '#5b5a56'; g.fillRect(x + w / 2 - 2, 0, 4, h);   // the middle post of the double door
  g.fillRect(x + w / 2 - 12, h * 0.56, 5, h * 0.2); g.fillRect(x + w / 2 + 7, h * 0.56, 5, h * 0.2);   // the pull bars
}

function slatsCell(g, x, w, h) {
  g.fillStyle = '#b9b8b3'; g.fillRect(x, 0, w, h);
  for (let y = 0; y < h; y += 8) { g.fillStyle = '#8a8984'; g.fillRect(x, y + 5, w, 3); }
}

export function drawGlassAtlas(g) {
  const w = 64, h = 128;
  glassCell(g, 0, w, h, 1); glassCell(g, w * ATLAS_CELLS[2], w, h, 2); glassCell(g, w * ATLAS_CELLS[4], w, h, 4);
  doorCell(g, w * ATLAS_CELLS.door, w, h); slatsCell(g, w * ATLAS_CELLS.slats, w, h);
}

// the lettering over an entrance: bronze capitals on a transparent strip (12:1)
export function drawSign(g, w, h, text) {
  g.clearRect(0, 0, w, h); g.fillStyle = '#7d6a4c'; g.font = `600 ${Math.round(h * 0.78)}px "Barlow Condensed", sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, w / 2, h / 2 + 2, w - 8);
}

// #2570: the round coat of arms on a wall, plain grey stone: a disc with a shaded rim and the arms of Sisseln raised in lighter
// grey, no colour. The arms are drawn as everywhere else, then every colour inside the disc is taken out and the contrast lowered.
export const RELIEF_SIZE = [256, 256];
export function drawRelief(g, w, h) {
  const r = w / 2;
  g.clearRect(0, 0, w, h);
  g.beginPath(); g.arc(r, h / 2, r - 2, 0, Math.PI * 2); g.fillStyle = '#cbc7bf'; g.fill();
  g.beginPath(); g.arc(r, h / 2, r - 9, 0, Math.PI * 2); g.strokeStyle = '#8f8b84'; g.lineWidth = 6; g.stroke();
  drawArms(g, w * 0.27, h * 0.24, w * 0.46, h * 0.52);
  g.save();
  g.beginPath(); g.arc(r, h / 2, r - 2, 0, Math.PI * 2); g.clip();
  g.globalCompositeOperation = 'saturation'; g.fillStyle = '#808080'; g.fillRect(0, 0, w, h);   // grey stone: no green, no black
  g.globalCompositeOperation = 'source-over'; g.globalAlpha = 0.4; g.fillStyle = '#cbc7bf'; g.fillRect(0, 0, w, h);   // the arms stand only slightly out of the disc
  g.restore();
}
