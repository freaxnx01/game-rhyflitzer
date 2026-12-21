// #2126: the canvas art of the Sisseln steles -- the faces and the Advent page. Driven by a recording fake context,
// so the drawing runs without a DOM.
// node --test tests/infoboardart.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STELE_TEX, FLAME, drawSteleFront, drawSteleBack, drawSteleSide, drawAdventPage } from '../infoboardart.js';

const METHODS = ['save', 'restore', 'translate', 'rotate', 'scale', 'beginPath', 'closePath', 'moveTo', 'lineTo',
  'quadraticCurveTo', 'bezierCurveTo', 'arc', 'ellipse', 'fill', 'stroke', 'clip', 'fillRect', 'strokeRect', 'fillText'];
const PROPS = ['fillStyle', 'strokeStyle', 'font', 'textAlign', 'textBaseline', 'lineWidth', 'globalAlpha', 'lineCap', 'lineJoin'];

function fakeContext() {
  const calls = [], sets = [], steps = [];        // steps: calls and sets in the order they happened
  const g = {
    calls, sets, steps,
    measureText: (s) => { calls.push({ name: 'measureText', args: [s] }); return { width: s.length * 9 }; },
  };
  for (const name of METHODS) g[name] = (...args) => { calls.push({ name, args }); steps.push({ name, args }); };
  for (const prop of PROPS) {
    let value;
    Object.defineProperty(g, prop, { get: () => value, set: (v) => { value = v; sets.push({ prop, value: v }); steps.push({ prop, value: v }); } });
  }
  return g;
}

const texts = (g) => g.calls.filter((c) => c.name === 'fillText').map((c) => c.args[0]);
const count = (g, name) => g.calls.filter((c) => c.name === name).length;
const flames = (g) => g.sets.filter((s) => s.prop === 'fillStyle' && s.value === FLAME).length;

const COLORS = { bg: '#7a1f1f', fg: '#ffe7a3' };

test('STELE_TEX_HasTheSlabAspect', () => {
  assert.ok(Math.abs(STELE_TEX.w / STELE_TEX.h - 1.2 / 2.9) < 0.01, `${STELE_TEX.w}x${STELE_TEX.h}`);
});

test('drawSteleFront_WelcomeArmsAndOneVerticalLine', () => {
  const g = fakeContext();
  drawSteleFront(g, STELE_TEX.w, STELE_TEX.h);
  assert.ok(texts(g).includes('Herzlich willkommen'), texts(g).join('|'));
  assert.ok(texts(g).includes('Sisseln'));
  assert.ok(texts(g).includes('Gemeinde'));
  assert.equal(count(g, 'rotate'), 1, 'exactly one turn, for the vertical greeting');
  assert.ok(count(g, 'fillRect') >= 1, 'the grey ground of the face');
});

test('drawSteleFront_ArmsCarryTwoRiversAndTheSpearHead', () => {
  const g = fakeContext();
  drawSteleFront(g, STELE_TEX.w, STELE_TEX.h);
  const arms = g.steps.slice(0, g.steps.findIndex((s) => s.name === 'fillText'));   // drawn before any lettering
  let fill = null, white = 0;
  for (const step of arms) {
    if (step.prop === 'fillStyle') fill = step.value;
    if (step.name === 'fill' && fill === '#ffffff') white++;
  }
  assert.equal(white, 3, 'the Rhine, the Sissle and the fish spear head are the white charges');
  const circles = arms.filter((c) => c.name === 'arc' && c.args[4] - c.args[3] === Math.PI * 2);
  assert.equal(circles.length, 3, 'the three rivet holes of the spear socket');
});

test('drawSteleBack_SaysGoodbye', () => {
  const g = fakeContext();
  drawSteleBack(g, STELE_TEX.w, STELE_TEX.h);
  assert.ok(texts(g).includes('Auf Wiedersehen'), texts(g).join('|'));
  assert.ok(texts(g).includes('Sisseln'));
  assert.ok(!texts(g).includes('Herzlich willkommen'));
});

test('drawSteleSide_VentGrillesNoLettering', () => {
  const g = fakeContext();
  drawSteleSide(g, 64, STELE_TEX.h);
  assert.deepEqual(texts(g), []);
  assert.ok(count(g, 'fillRect') >= 8, 'the grilles are drawn as slats');
});

test('drawAdventPage_LitCandlesFollowTheAdventWeek', () => {
  for (const week of [1, 2, 3, 4]) {
    const g = fakeContext();
    drawAdventPage(g, 480, 320, week, 'X', COLORS);
    assert.equal(flames(g), week, `week ${week}`);
  }
});

test('drawAdventPage_TextAndWreathOnTheWarmBackground', () => {
  const g = fakeContext();
  drawAdventPage(g, 480, 320, 2, 'Wir wünschen eine schöne Adventszeit', COLORS);
  assert.ok(texts(g).includes('Wir wünschen eine schöne Adventszeit'));
  assert.equal(g.calls.find((c) => c.name === 'fillRect').args.length, 4);
  assert.equal(g.sets[0].value, COLORS.bg, 'the background colour comes from the caller');
  assert.ok(count(g, 'ellipse') >= 2, 'the wreath ring and its hole');
});
