// #2200: the HUD rewrites its texts every frame; a write of the same text still costs the page a layout, so only a
// change is written. node --test tests/domwrite.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setText, setHtml, setHidden } from '../domwrite.js';

// a stand-in element that counts writes; reading returns what was last written, as the DOM does for these
function el(start = {}) {
  const e = { writes: 0, _text: start.text ?? '', _html: start.html ?? '', _hidden: start.hidden ?? false };
  for (const [k, f] of [['textContent', '_text'], ['innerHTML', '_html'], ['hidden', '_hidden']]) {
    Object.defineProperty(e, k, { get() { return this[f]; }, set(v) { this.writes++; this[f] = k === 'hidden' ? !!v : String(v); } });
  }
  return e;
}

test('setText_SameText_NoWrite', () => { const e = el({ text: '42' }); setText(e, '42'); assert.equal(e.writes, 0); });
test('setText_NumberEqualToShownText_NoWrite', () => { const e = el({ text: '42' }); setText(e, 42); assert.equal(e.writes, 0); });
test('setText_NewText_WrittenOnce', () => { const e = el({ text: '42' }); setText(e, 43); assert.equal(e.writes, 1); assert.equal(e.textContent, '43'); });
test('setText_Null_ClearsLikeTheDom', () => { const e = el({ text: 'Rhein' }); setText(e, null); assert.equal(e.textContent, ''); setText(e, undefined); assert.equal(e.writes, 1); });
test('setHtml_SameMarkup_NoWrite', () => { const e = el({ html: '00:12<b>.3</b>' }); setHtml(e, '00:12<b>.3</b>'); assert.equal(e.writes, 0); });
test('setHtml_NewMarkup_Written', () => { const e = el({ html: '00:12<b>.3</b>' }); setHtml(e, '00:12<b>.4</b>'); assert.equal(e.innerHTML, '00:12<b>.4</b>'); });
test('setHidden_SameState_NoWrite', () => { const e = el({ hidden: true }); setHidden(e, true); assert.equal(e.writes, 0); });
test('setHidden_Truthy_StoredAsBoolean', () => { const e = el({ hidden: false }); setHidden(e, 1); assert.equal(e.hidden, true); assert.equal(e.writes, 1); });
