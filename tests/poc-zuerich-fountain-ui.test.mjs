import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFountainHunt } from '../poc/webgpu-zuerich/js/zuerich-fountain-ui.js';

const element = () => ({
  textContent: '', title: '', hidden: true, attributes: {}, listeners: {}, blurred: 0,
  classList: { add() {}, remove() {} },
  setAttribute(name, value) { this.attributes[name] = value; },
  addEventListener(type, listener) { this.listeners[type] = listener; },
  blur() { this.blurred++; }
});
const index = { format: 'FTI1', fountains: [['a', 0, 0, 0, 2, 1, 1], ['b', 20, 0, 2, 3, 1, 1]] };

function setup({ fetchIndex = async () => index, data = {} } = {}) {
  const chip = element(), toast = element();
  const panel = Object.fromEntries(['root', 'title', 'total', 'figuresLabel', 'figures', 'summary', 'list'].map((name) => [name, element()]));
  const storage = { getItem: (key) => data[key] ?? null, setItem: (key, value) => { data[key] = value; } };
  return { chip, toast, panel, data, hunt: createFountainHunt({ chip, panel, toast, storage, fetchIndex, lang: () => 'de' }) };
}

test('hunt_ToggleThenDriveUp_CountsSavesAndToasts', async () => {
  const { chip, toast, panel, data, hunt } = setup();
  hunt.step(0, 0);
  assert.deepEqual(data, {});   // off: nothing is found or written
  await hunt.toggle();
  assert.equal(chip.textContent, '⛲ 0 / 2');
  assert.equal(panel.root.hidden, false);
  hunt.step(1, 0);
  assert.equal(chip.textContent, '⛲ 1 / 2');
  assert.equal(panel.total.textContent, '1 / 2');
  assert.equal(panel.figures.textContent, '0 / 1');
  assert.equal(panel.figuresLabel.textContent, '★ Figuren');
  assert.equal(toast.textContent, '⛲ Trogbrunnen · Beton · Wasser an');
  assert.deepEqual(JSON.parse(data['zh-fountains']), ['a']);
  await hunt.toggle();
  assert.equal(chip.textContent, '⛲');
  assert.equal(panel.root.hidden, true);
  assert.deepEqual(hunt.dots({ x0: -9, x1: 9, z0: -9, z1: 9 }, 100), []);
  assert.equal(data['zh-fountains-on'], '0');
});

test('hunt_Restore_RemembersWithoutWriting', async () => {
  const kept = setup({ data: { 'zh-fountains-on': '1', 'zh-fountains': '["b"]' } });
  await kept.hunt.restore();
  assert.equal(kept.chip.textContent, '⛲ 1 / 2');
  const fresh = setup();
  await fresh.hunt.restore();
  assert.equal(fresh.hunt.on, false);
  assert.deepEqual(fresh.data, {});
});

test('hunt_FailedFetch_ToastStaysOffAndRetries', async () => {
  let calls = 0;
  const { toast, hunt } = setup({ fetchIndex: async () => { if (calls++ === 0) throw new Error('404'); return index; } });
  await hunt.toggle();
  assert.equal(hunt.on, false);
  assert.equal(toast.textContent, 'Brunnen konnten nicht geladen werden');
  await hunt.toggle();
  assert.equal(hunt.on, true);
});

test('hunt_ToggledOffWhileLoading_StaysOff', async () => {
  let arrive;
  const { hunt } = setup({ fetchIndex: () => new Promise((resolve) => { arrive = resolve; }) });
  const first = hunt.toggle();
  const second = hunt.toggle();
  arrive(index);
  await Promise.all([first, second]);
  assert.equal(hunt.on, false);
});

test('hunt_ChipClick_TogglesAndGivesUpFocus_ResetClears', async () => {
  const { chip, data, hunt } = setup();
  await hunt.toggle();
  hunt.step(0, 0);
  const before = { ...data };
  hunt.reset();
  assert.equal(hunt.on, false);
  assert.equal(hunt.state().found, 0);
  assert.deepEqual(data, before);   // the page's reset wipes the zh- keys itself
  await chip.listeners.click();
  assert.equal(hunt.on, true);
  assert.equal(chip.blurred, 1);
});

test('hunt_OffAndOnAgainWhileLoading_TheOldLoadDoesNotUnlockTheNew', async () => {
  const arrivals = [];
  const { hunt } = setup({ fetchIndex: () => new Promise((resolve) => arrivals.push(resolve)) });
  const first = hunt.toggle();
  await hunt.toggle();            // off while loading
  const third = hunt.toggle();    // on again: a second load
  arrivals[0](index);
  await first;
  await hunt.toggle();            // still loading, so this switches it off
  arrivals[1](index);
  await third;
  assert.equal(hunt.on, false);
  assert.equal(arrivals.length, 2);
});
