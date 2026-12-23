// #2438: the wireframe view -- what it draws, and that a render leaves the scene as it found it
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WIRE, isWireKey, drawsTriangles, createWireView } from '../wireframe.js';
import { commandEventInit } from '../helpfilter.js';
import { translate } from '../strings.js';

const mat = (o = {}) => ({ visible: true, opacity: 1, depthTest: true, fog: true, ...o });
const mesh = (material) => ({ isMesh: true, material });

function world() {
  const house = mat(), label = mat(), sky = mat({ isShaderMaterial: true, fog: false }), off = mat({ visible: false, fog: false });
  const objects = [mesh(house), { isSprite: true, material: label }, mesh(sky), mesh(off), { isGroup: true }];
  const scene = { background: null, fog: 'normal', overrideMaterial: null, traverseVisible: (f) => objects.forEach(f) };
  const renderer = { shadowMap: { enabled: true }, info: { render: { lines: 42 } }, target: null, getRenderTarget() { return this.target; } };
  const view = createWireView({ scene, renderer, material: 'wire', background: 'dark', fog: 'short' });
  return { scene, renderer, view, house, label, sky, off };
}

test('isWireKey_OnlyCtrlG', () => {
  assert.equal(isWireKey({ code: 'KeyG', ctrlKey: true }), true);
  assert.equal(isWireKey({ code: 'KeyG', ctrlKey: false }), false);   // the Gemeinde boundaries
  assert.equal(isWireKey({ code: 'KeyB', ctrlKey: true }), false);
});

test('drawsTriangles_WorldMeshesOnly', () => {
  assert.equal(drawsTriangles({ isMesh: true }, mat()), true);
  assert.equal(drawsTriangles({ isSprite: true }, mat()), false);
  assert.equal(drawsTriangles({ isMesh: true }, mat({ isShaderMaterial: true })), false);
  assert.equal(drawsTriangles({ isMesh: true }, mat({ fog: false })), false);
  assert.equal(drawsTriangles({ isMesh: true }, mat({ depthTest: false })), false);
  assert.equal(drawsTriangles({ isMesh: true }, mat({ opacity: 0 })), false);
});

test('wireView_DuringARender_OverridesAndHidesTheRest', () => {
  const w = world(); w.view.setOn(true);
  w.scene.onBeforeRender();
  assert.deepEqual([w.scene.overrideMaterial, w.scene.background, w.scene.fog, w.renderer.shadowMap.enabled], ['wire', 'dark', 'short', false]);
  assert.deepEqual([w.house.visible, w.label.visible, w.sky.visible], [true, false, false]);
});

test('wireView_AfterARender_EverythingIsAsBefore', () => {
  const w = world(); w.view.setOn(true);
  w.scene.onBeforeRender(); w.scene.onAfterRender();
  assert.deepEqual([w.scene.overrideMaterial, w.scene.background, w.scene.fog, w.renderer.shadowMap.enabled], [null, null, 'normal', true]);
  assert.deepEqual([w.label.visible, w.sky.visible, w.off.visible], [true, true, false]);
  assert.equal(w.view.lines, 42);
});

test('wireView_RenderThrew_NextRenderAndOffStillRestoreTheOriginal', () => {
  const w = world(); w.view.setOn(true);
  w.scene.onBeforeRender();   // no onAfterRender: the render call threw
  w.scene.onBeforeRender();
  w.view.setOn(false);
  assert.deepEqual([w.scene.fog, w.scene.overrideMaterial, w.sky.visible], ['normal', null, true]);
});

test('wireView_MirrorRender_DoesNotCountAsTheScreen', () => {
  const w = world(); w.view.setOn(true);
  w.renderer.target = 'mirror';
  w.scene.onBeforeRender(); w.scene.onAfterRender();
  assert.equal(w.view.lines, 0);
});

test('wireView_Off_RemovesItsHooks', () => {
  const w = world(); w.view.setOn(true); w.view.setOn(false);
  assert.equal(w.view.on, false);
  assert.equal(Object.hasOwn(w.scene, 'onBeforeRender') || Object.hasOwn(w.scene, 'onAfterRender'), false);
});

test('WIRE_FogIsShortAndOrdered', () => {
  assert.ok(WIRE.near > 0 && WIRE.far > WIRE.near && WIRE.far <= 1000);
});

test('wireframeMenuCommand_IsTheWireKey', () => {
  assert.equal(isWireKey(commandEventInit('ctrl+KeyG')), true);
});

test('wireframeStrings_BothLanguages_OnNamesTheKey', () => {
  for (const lang of ['en', 'de']) {
    for (const k of ['wireOn', 'wireOff', 'keyWireframe']) assert.notEqual(translate(lang, k), k, `${lang}.${k}`);
    assert.match(translate(lang, 'wireOn'), /Ctrl\+G/);
  }
});
