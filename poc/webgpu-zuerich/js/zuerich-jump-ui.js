// #1538: the J dialog of the Zürich PoC -- a search field and a result list, keyboard first like the game's jump dialog.
// DOM only; the index, the search and the poses live in zuerich-jump.js.
import { search } from './zuerich-jump.js';

const escapeHtml = (text) => String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/**
 * `root` holds `input` (search) and `list` (ul). `onPick(entry)` jumps; the dialog closes after it. While it is open the
 * input swallows every key event (they never reach the window, so the car and the other hotkeys stay still).
 */
export function createJumpDialog({ root, input, list, index, onPick, onOpen = () => {}, onClose = () => {} }) {
  let rows = [];
  let selected = 0;

  function render() {
    list.innerHTML = rows.length
      ? rows.map((entry, i) => `<li role="option" data-i="${i}"${i === selected ? ' class="sel" aria-selected="true"' : ''}>`
        + `<b>${escapeHtml(entry.label)}</b><span>${escapeHtml(entry.sub ? `${entry.group} · ${entry.sub}` : entry.group)}</span></li>`).join('')
      : '<li class="none">Nichts gefunden</li>';
    list.querySelector('.sel')?.scrollIntoView({ block: 'nearest' });
  }

  function refresh() {
    rows = search(index, input.value);
    selected = 0;
    render();
  }

  function open() {
    onOpen();
    input.value = '';
    root.hidden = false;
    refresh();
    input.focus();
  }

  function close() {
    root.hidden = true;
    input.blur();
    onClose();
  }

  function pick(i) {
    const entry = rows[i];
    if (!entry) return;
    close();
    onPick(entry);
  }

  function move(step) {
    if (!rows.length) return;
    selected = (selected + step + rows.length) % rows.length;
    render();
  }

  function onKeydown(event) {
    event.stopPropagation();   // typed letters are not drive keys
    if (event.code === 'Tab') return event.preventDefault();
    if (event.code === 'ArrowDown' || event.code === 'ArrowUp') {
      event.preventDefault();
      return move(event.code === 'ArrowDown' ? 1 : -1);
    }
    if (event.code === 'Enter' || event.code === 'NumpadEnter') {
      event.preventDefault();
      return pick(selected);
    }
    if (event.code === 'Escape') {
      event.preventDefault();
      if (!event.repeat) close();
    }
  }

  input.addEventListener('keydown', onKeydown);
  input.addEventListener('keyup', (event) => event.stopPropagation());
  input.addEventListener('input', refresh);
  list.addEventListener('mousedown', (event) => event.preventDefault());   // the focus stays in the field
  list.addEventListener('click', (event) => {
    const item = event.target.closest('li[data-i]');
    if (item) pick(Number(item.dataset.i));
  });
  root.addEventListener('mousedown', (event) => {
    if (event.target === root) close();
  });

  return { open, close, get isOpen() { return !root.hidden; } };
}
