// domwrite.js (#2200, fps on the Tab A8): the HUD sets its texts every frame, and a write of the very same text still
// dirties the page, so the browser lays it out again -- ~5 ms a frame on the GPU browser for unchanged numbers. These
// write only a change; they compare with what the element shows now, so a write from anywhere else is never masked.
// No DOM of its own (node --test imports it).

export function setText(el, value) {
  const text = value == null ? '' : String(value);   // as the DOM does: null clears the element
  if (el.textContent === text) return;
  const node = el.firstChild;
  if (text !== '' && node && node.nodeType === 3 && el.childNodes.length === 1) { node.data = text; return; }   // edit the lone text node in place, see below
  el.textContent = text;
}
// Replacing the text node (textContent) is a DOM insertion, and every insertion under <body> makes the browser re-check
// the page's body:has(...) rules: a style recalc of the whole HUD (~165 elements, ~2.4 ms a frame on the GPU browser)
// each frame the speed changes. Editing the lone text node's data is a characterData change, which leaves them alone.
// The element ends up with exactly the same text; an empty text still clears it (so :empty rules keep working).

// for markup the element serializes back unchanged (the HUD's own small strings); anything else is simply written each time
export function setHtml(el, html) {
  const shown = el.innerHTML;
  if (shown === html) return;
  if (!patchTexts(el, shown, html)) el.innerHTML = html;
}

// Same tags as shown, only the texts between them differ (the race clock's digits, ~10x a second): edit the text nodes
// in place instead of rebuilding the element, for the same reason as setText. Only for plain texts the DOM serializes
// back unchanged (no entities, no ">", no non-breaking space) and only when the same slots hold text in both; else false.
const TAG = /(<[^>]*>)/;
function patchTexts(el, shown, html) {
  const now = shown.split(TAG), next = html.split(TAG);
  if (now.length !== next.length) return false;
  for (let i = 0; i < now.length; i++) {
    if (i % 2 ? now[i] !== next[i] : (now[i] === '') !== (next[i] === '') || /[&>\u00a0]/.test(next[i])) return false;
  }
  const texts = textNodes(el, []), want = next.filter((t, i) => i % 2 === 0 && t !== '');
  if (texts.length !== want.length) return false;
  texts.forEach((node, i) => { if (node.data !== want[i]) node.data = want[i]; });
  return true;
}
function textNodes(node, out) {
  for (const child of node.childNodes ?? []) { if (child.nodeType === 3) out.push(child); else textNodes(child, out); }
  return out;
}

export function setHidden(el, hidden) {
  const want = !!hidden;
  if (el.hidden !== want) el.hidden = want;
}
