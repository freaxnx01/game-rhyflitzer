// domwrite.js (#2200, fps on the Tab A8): the HUD sets its texts every frame, and a write of the very same text still
// dirties the page, so the browser lays it out again -- ~5 ms a frame on the GPU browser for unchanged numbers. These
// write only a change; they compare with what the element shows now, so a write from anywhere else is never masked.
// No DOM of its own (node --test imports it).

export function setText(el, value) {
  const text = value == null ? '' : String(value);   // as the DOM does: null clears the element
  if (el.textContent !== text) el.textContent = text;
}

// for markup the element serializes back unchanged (the HUD's own small strings); anything else is simply written each time
export function setHtml(el, html) {
  if (el.innerHTML !== html) el.innerHTML = html;
}

export function setHidden(el, hidden) {
  const want = !!hidden;
  if (el.hidden !== want) el.hidden = want;
}
