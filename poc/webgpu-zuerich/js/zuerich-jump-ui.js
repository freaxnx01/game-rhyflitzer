// #1538: the J dialog of the Zürich PoC -- a search field and a result list, keyboard first like the game's jump dialog.
// #1569: choosing a street opens a second step with its house numbers; chips and typed tokens filter by Kreis and Quartier.
// DOM only; the index, the search and the poses live in zuerich-jump.js.
import { searchWithNumber, searchNumbers, findNumber, MIDDLE_LABEL } from './zuerich-jump.js';
import { parseFilter, emptyFilter, mergeFilters } from './zuerich-districts.js';

const escapeHtml = (text) => String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const NUMBER_COLUMNS = 6;   // keep in step with #jump-list.numbers in style.css

const FOOT_STREETS = '<kbd>&uarr;</kbd><kbd>&darr;</kbd> wählen · <kbd>Enter</kbd> springen · <kbd>Tab</kbd> Kreis · <kbd>Esc</kbd> schliessen';
const FOOT_NUMBERS = '<kbd>&uarr;</kbd><kbd>&darr;</kbd><kbd>&larr;</kbd><kbd>&rarr;</kbd> wählen · <kbd>Enter</kbd> springen · <kbd>Esc</kbd> zurück';

/**
 * `root` holds `input` (search), `list` (ul), `chips` (Kreis buttons), `title` and `filterLine`. `onPick(entry)` jumps; the dialog closes
 * after it. `loadIndex()` resolves with the index (jump.json parsed); the first open lists "Lädt …" until it has; a failed load is shown and logged (never an unhandled
 * rejection) and the next keystroke retries. While it is open the input swallows every key event (they never reach the window, so the car and the other hotkeys stay still).
 */
export function createJumpDialog({
  root, input, list, chips, title, filterLine, loadIndex, onPick, onOpen = () => {}, onClose = () => {}
}) {
  const placeholder = input.placeholder;
  const foot = root.querySelector('.jump-foot');
  const chipFilter = emptyFilter();   // the Kreise chosen with the chips
  let rows = [];
  let selected = 0;
  let street = null;          // the street whose numbers are listed (second step), else null
  let pendingNumber = null;   // 'limmatquai 76': the number to jump to when its street is picked
  let saved = null;           // the first step's text and row, restored by "back"
  let index = null;           // set once loadIndex() has resolved
  let loading = null;         // the pending loadIndex() promise of the first open
  let failed = false;         // the last loadIndex() failed: the list says so until the next keystroke retries

  const subOf = (entry) => [entry.group, entry.sub, entry.where].filter(Boolean).join(' · ');

  function renderRow(entry, i) {
    const classes = [i === selected ? 'sel' : '', street && entry.label === MIDDLE_LABEL ? 'middle' : ''].filter(Boolean).join(' ');
    const attrs = `role="option" data-i="${i}"${classes ? ` class="${classes}"` : ''}${i === selected ? ' aria-selected="true"' : ''}`;
    return street
      ? `<li ${attrs}><b>${escapeHtml(entry.label)}</b></li>`
      : `<li ${attrs}><b>${escapeHtml(entry.label)}</b><span>${escapeHtml(subOf(entry))}</span></li>`;
  }

  function renderFilter() {
    const parsed = parseFilter(input.value, index?.districts ?? null);
    const active = mergeFilters(parsed.filter, chipFilter);
    const parts = [...[...active.kreise].sort((a, b) => a - b).map((k) => `Kreis ${k}`), ...active.quartiere];
    filterLine.hidden = !parts.length;
    filterLine.textContent = parts.length ? `Filter: ${parts.join(' · ')}` : '';
    chips.querySelectorAll('button').forEach((chip) => chip.setAttribute('aria-pressed', String(chipFilter.kreise.has(Number(chip.dataset.kreis)))));
  }

  function render() {
    list.classList.toggle('numbers', Boolean(street));
    list.innerHTML = !index
      ? `<li class="none">${failed ? 'Verzeichnis konnte nicht geladen werden' : 'Lädt …'}</li>`
      : rows.length
      ? rows.map(renderRow).join('')
      : '<li class="none">Nichts gefunden</li>';
    list.querySelector('.sel')?.scrollIntoView({ block: 'nearest' });
    renderFilter();
  }

  function refresh() {
    if (!index) {
      rows = [];
      if (failed) ensureIndex();
    } else if (street) rows = searchNumbers(index, street, input.value, chipFilter);
    else {
      const found = searchWithNumber(index, input.value, chipFilter);
      rows = found.rows;
      pendingNumber = found.number;
    }
    selected = 0;
    render();
  }

  function setStep(next) {
    street = next;
    title.textContent = street ? `${street} · Hausnummer` : 'Springen nach';
    input.placeholder = street ? 'Nummer, z. B. 76 (auch Kreis oder Quartier als Filter)' : placeholder;
    foot.innerHTML = street ? FOOT_NUMBERS : FOOT_STREETS;
  }

  function buildChips() {
    chips.hidden = !index?.districts;
    chips.innerHTML = (index?.districts?.kreisNumbers ?? [])
      .map((k) => `<button type="button" data-kreis="${k}" aria-pressed="false">Kreis ${k}</button>`).join('');
  }

  function open() {
    onOpen();
    setStep(null);
    chipFilter.kreise.clear();
    input.value = '';
    root.hidden = false;
    refresh();
    input.focus();
    if (!index) ensureIndex();
  }

  function ensureIndex() {
    failed = false;
    loading ??= loadIndex().then((loaded) => {
      index = loaded;
      buildChips();
      if (!root.hidden) refresh();
    }).catch((error) => {
      console.warn('Zürich jump: the directory failed to load; the next keystroke retries.', error);
      loading = null;
      failed = true;
      if (!root.hidden) render();
    });
    return loading;
  }

  function close() {
    root.hidden = true;
    input.blur();
    onClose();
  }

  function openNumbers(name, text = '') {
    saved = { text: input.value, selected };
    setStep(name);
    input.value = text;
    refresh();
    input.focus();
  }

  function back() {
    setStep(null);
    input.value = saved?.text ?? '';
    refresh();
    selected = Math.min(saved?.selected ?? 0, Math.max(0, rows.length - 1));
    render();
  }

  function jump(entry) {
    close();
    onPick(entry);
  }

  function pick(i) {
    const entry = rows[i];
    if (!entry || !index) return;
    if (street || entry.ref.kind !== 'street') return jump(entry);
    if (pendingNumber) {
      const hit = findNumber(index, entry.ref.street, pendingNumber);
      return hit ? jump(hit) : openNumbers(entry.ref.street, pendingNumber);
    }
    return entry.group === 'Strassen' ? openNumbers(entry.ref.street) : jump(entry);   // a spot jumps to the street's middle
  }

  function move(step) {
    if (!rows.length) return;
    selected = street ? Math.max(0, Math.min(rows.length - 1, selected + step)) : (selected + step + rows.length) % rows.length;
    render();
  }

  function onKeydown(event) {
    event.stopPropagation();   // typed letters are not drive keys
    if (event.code === 'Tab') {
      if (event.shiftKey || chips.hidden || !chips.firstElementChild) return event.preventDefault();
      event.preventDefault();
      return chips.firstElementChild.focus();
    }
    if (event.code === 'ArrowDown' || event.code === 'ArrowUp') {
      event.preventDefault();
      return move((event.code === 'ArrowDown' ? 1 : -1) * (street ? NUMBER_COLUMNS : 1));
    }
    if (street && (event.code === 'ArrowLeft' || event.code === 'ArrowRight')) {
      event.preventDefault();
      return move(event.code === 'ArrowRight' ? 1 : -1);
    }
    if (event.code === 'Enter' || event.code === 'NumpadEnter') {
      event.preventDefault();
      return pick(selected);
    }
    if (street && event.code === 'Backspace' && !input.value) {
      event.preventDefault();
      return back();
    }
    if (event.code === 'Escape') {
      event.preventDefault();
      if (event.repeat) return;
      return street ? back() : close();
    }
  }

  function onChipKeydown(event) {
    event.stopPropagation();   // the chips are not drive keys either
    if (event.code === 'Escape' || (event.code === 'Tab' && !event.shiftKey && event.target === chips.lastElementChild)) {
      event.preventDefault();
      input.focus();
    }
    if (event.code === 'Tab' && event.shiftKey && event.target === chips.firstElementChild) {
      event.preventDefault();
      input.focus();
    }
  }

  function toggleChip(chip) {
    const kreis = Number(chip.dataset.kreis);
    if (!chipFilter.kreise.delete(kreis)) chipFilter.kreise.add(kreis);
    refresh();
  }

  buildChips();
  input.addEventListener('keydown', onKeydown);
  input.addEventListener('keyup', (event) => event.stopPropagation());
  input.addEventListener('input', refresh);
  chips.addEventListener('keydown', onChipKeydown);
  chips.addEventListener('keyup', (event) => event.stopPropagation());
  chips.addEventListener('mousedown', (event) => event.preventDefault());   // the focus stays in the field
  chips.addEventListener('click', (event) => {
    const chip = event.target.closest('button[data-kreis]');
    if (!chip) return;
    toggleChip(chip);
  });
  list.addEventListener('mousedown', (event) => event.preventDefault());   // the focus stays in the field
  list.addEventListener('click', (event) => {
    const item = event.target.closest('li[data-i]');
    if (item) pick(Number(item.dataset.i));
  });
  root.addEventListener('mousedown', (event) => {
    if (event.target === root) close();
  });

  return { open, close, get isOpen() { return !root.hidden; }, get street() { return street; } };
}
