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

// #2200 (drive sim): replacing the text node (textContent) is a DOM insertion, and every insertion under <body> re-checks
// the page's body:has(...) rules -- a style recalc of the whole HUD (~165 elements) each frame the speed changes. A lone
// text node is edited in place instead (a characterData change), which leaves those rules alone.
function textEl(text, extraChildren = []) {
  const node = { nodeType: 3, data: text };
  const e = { writes: 0, childNodes: [node, ...extraChildren] };
  Object.defineProperty(e, 'firstChild', { get() { return this.childNodes[0] ?? null; } });
  Object.defineProperty(e, 'textContent', {
    get() { return this.childNodes.map(c => c.data ?? c.textContent).join(''); },
    set(v) { this.writes++; this.childNodes = v === '' ? [] : [{ nodeType: 3, data: String(v) }]; },
  });
  return { e, node };
}
test('setText_LoneTextNode_EditedInPlace', () => { const { e, node } = textEl('42'); setText(e, 43); assert.equal(e.writes, 0); assert.equal(e.firstChild, node); assert.equal(e.textContent, '43'); });
test('setText_LoneTextNodeToEmpty_ClearsTheElement', () => { const { e } = textEl('42'); setText(e, ''); assert.equal(e.childNodes.length, 0); assert.equal(e.writes, 1); });
test('setText_ElementChildren_ReplacedWholesale', () => { const { e } = textEl('00:12', [{ nodeType: 1, textContent: '.3' }]); setText(e, 'x'); assert.equal(e.writes, 1); assert.equal(e.textContent, 'x'); });
test('setText_EmptyElement_GetsItsFirstText', () => { const { e } = textEl(''); e.childNodes = []; setText(e, '7 m'); assert.equal(e.writes, 1); assert.equal(e.textContent, '7 m'); });

// the race clock (#time, `00:12<b>.3</b>`) is rewritten ~10x a second while the clock runs: same tags, new digits ->
// only its text nodes are edited, so no node is inserted under <body> (see setText above)
function htmlEl(parts) {   // parts: strings are text nodes, arrays are <b> elements holding text nodes
  const make = (p) => typeof p === 'string' ? { nodeType: 3, data: p } : { nodeType: 1, tag: 'b', childNodes: p.map(make) };
  const ser = (n) => n.nodeType === 3 ? n.data : `<${n.tag}>${n.childNodes.map(ser).join('')}</${n.tag}>`;
  const e = { writes: 0, childNodes: parts.map(make) };
  Object.defineProperty(e, 'innerHTML', {
    get() { return this.childNodes.map(ser).join(''); },
    set(v) { this.writes++; this.childNodes = [{ nodeType: 3, data: `RAW:${v}` }]; },
  });
  return e;
}
test('setHtml_SameTagsNewDigits_TextNodesEdited', () => { const e = htmlEl(['00:12', ['.3']]); const b = e.childNodes[1]; setHtml(e, '00:13<b>.0</b>'); assert.equal(e.writes, 0); assert.equal(e.childNodes[1], b); assert.equal(e.innerHTML, '00:13<b>.0</b>'); });
test('setHtml_DifferentTags_Rewritten', () => { const e = htmlEl(['00:12', ['.3']]); setHtml(e, '<i>x</i>'); assert.equal(e.writes, 1); });
test('setHtml_TextWouldBeEscaped_Rewritten', () => { const e = htmlEl(['a', ['b']]); setHtml(e, 'a&amp;b<b>c</b>'); assert.equal(e.writes, 1); });
test('setHtml_TextAppearsOrVanishes_Rewritten', () => { const e = htmlEl(['00:12', ['.3']]); setHtml(e, '<b>.3</b>'); assert.equal(e.writes, 1); });
