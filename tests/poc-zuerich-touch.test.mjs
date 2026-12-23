/* #2217: the Zürich PoC's touch controls: hold buttons, state, strings. Elements are plain EventTargets. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NO_TOUCH, bindHold, createTouchControls, touchStrings } from '../poc/webgpu-zuerich/js/zuerich-touch.js';

const fire = (el, type, over = {}) => el.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { pointerId: 1, clientX: 0, clientY: 0 }, over));
const element = () => Object.assign(new EventTarget(), {
  style: {}, clientWidth: 104, offsetWidth: 44, blur() { this.blurred = true; },
  getBoundingClientRect: () => ({ left: 0, top: 0, width: 104, height: 104 })
});
function controls() {
  const parts = { stick: Object.assign(element(), { firstElementChild: element() }), gas: element(), brake: element(), reset: element() };
  let resets = 0;
  return { ...parts, touch: createTouchControls({ ...parts, onReset: () => { resets++; } }), resets: () => resets };
}

for (const end of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  test(`bindHold_${end}_endsTheHold`, () => {
    const button = element();
    const seen = [];
    bindHold(button, (on) => seen.push(on));
    fire(button, 'pointerdown');
    fire(button, end);
    assert.deepEqual([seen[0], seen.at(-1)], [1, 0]);
  });
}

test('bindHold_captureThrows_stillPresses', () => {
  const button = Object.assign(element(), { setPointerCapture() { throw new Error('no such pointer'); } });
  const seen = [];
  bindHold(button, (on) => seen.push(on));
  fire(button, 'pointerdown');
  assert.deepEqual(seen, [1]);
});

test('controls_stickAndGasTogether_fillTheState', () => {
  const c = controls();
  fire(c.stick, 'pointerdown', { clientX: 52 + 56, clientY: 52 });
  fire(c.gas, 'pointerdown', { pointerId: 2 });
  assert.deepEqual([c.touch.state.x, c.touch.state.g, c.touch.state.b], [1, 1, 0]);
  fire(c.gas, 'pointerup', { pointerId: 2 });
  assert.deepEqual([c.touch.state.x, c.touch.state.g], [1, 0]);
  fire(c.brake, 'pointerdown', { pointerId: 3 });
  assert.equal(c.touch.state.b, 1);
});

test('controls_clear_zeroesTheSameObject', () => {
  const c = controls();
  const { state } = c.touch;
  fire(c.gas, 'pointerdown');
  c.touch.clear();
  assert.equal(c.touch.state, state);
  assert.deepEqual({ ...state }, { ...NO_TOUCH });
});

test('controls_resetClick_callsOnResetAndDropsTheFocus', () => {
  const c = controls();
  fire(c.reset, 'click');
  assert.equal(c.resets(), 1);
  assert.equal(c.reset.blurred, true);   // Space is gas: a focused button would reset again
});

test('touchStrings_deAndEn_unknownIsEn', () => {
  assert.deepEqual(touchStrings('de'), { stick: 'Lenken', gas: 'Gas', brake: 'Bremsen', reset: 'Auf die Strasse zurücksetzen' });
  assert.deepEqual(touchStrings('en'), { stick: 'Steer', gas: 'Accelerate', brake: 'Brake', reset: 'Reset to the road' });
  assert.equal(touchStrings('fr'), touchStrings('en'));
});
