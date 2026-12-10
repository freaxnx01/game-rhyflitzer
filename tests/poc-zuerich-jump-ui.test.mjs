// #1551 final review: the J dialog when jump.json fails to load -- shown and logged, no unhandled rejection, the next keystroke retries.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createJumpDialog } from '../poc/webgpu-zuerich/js/zuerich-jump-ui.js';

// Just enough of an element for the dialog: listeners, innerHTML, hidden, a few queries that find nothing.
function fakeElement() {
  const listeners = {};
  return {
    hidden: true, innerHTML: '', textContent: '', value: '', placeholder: 'Suchen', firstElementChild: null,
    classList: { toggle() {} },
    addEventListener: (type, fn) => { (listeners[type] ??= []).push(fn); },
    dispatch: (type, event = {}) => (listeners[type] ?? []).forEach((fn) => fn(event)),
    querySelector: () => null, querySelectorAll: () => [], focus() {}, blur() {}, setAttribute() {}
  };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

test('jumpDialog_loadFails_showsTheErrorAndRetriesOnTheNextKeystroke', async () => {
  const [root, input, list, chips, title, filterLine] = Array.from({ length: 6 }, fakeElement);
  root.querySelector = () => fakeElement();   // .jump-foot
  let calls = 0;
  const loadIndex = () => {
    calls++;
    return calls === 1 ? Promise.reject(new Error('offline')) : new Promise(() => {});
  };
  const warnings = [];
  const warn = console.warn;
  console.warn = (...args) => warnings.push(args);
  const unhandled = [];
  const onUnhandled = (reason) => unhandled.push(reason);
  process.on('unhandledRejection', onUnhandled);
  try {
    const dialog = createJumpDialog({ root, input, list, chips, title, filterLine, loadIndex, onPick() {} });
    dialog.open();
    assert.match(list.innerHTML, /Lädt/);
    await flush();
    await flush();
    assert.match(list.innerHTML, /konnte nicht geladen werden/, 'the failure is shown');
    assert.equal(warnings.length, 1, 'the failure is logged');
    assert.equal(unhandled.length, 0, 'no unhandled rejection');
    input.value = 'l';
    input.dispatch('input');
    assert.equal(calls, 2, 'the keystroke retries the load');
    assert.match(list.innerHTML, /Lädt/, 'while the retry runs the list says so');
  } finally {
    console.warn = warn;
    process.off('unhandledRejection', onUnhandled);
  }
});
