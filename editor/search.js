// #1312: the place / postcode search combobox (input + listbox + status message) on the swisstopo SearchServer.
// Renders with textContent only (labels carry <b>/<i>); a pick goes to onPick, the typed text goes nowhere else.
import { SEARCH_MIN, searchUrl, parseSearch } from './api.js';

const defaultFetchJson = async (url, signal) => {
  const r = await fetch(url, { signal });
  if (!r.ok) throw new Error(`search: HTTP ${r.status}`);
  return r.json();
};

export function createSearch({ input, list, message, t, lang, onPick, fetchJson = defaultFetchJson, debounceMs = 300 }) {
  let enabled = false, seq = 0, timer = 0, aborter = null, rows = [], active = -1;

  function syncAria() {
    input.setAttribute('aria-expanded', String(!list.hidden));
    if (active >= 0 && !list.hidden) input.setAttribute('aria-activedescendant', `opt-${active}`);
    else input.removeAttribute('aria-activedescendant');
    for (const [i, li] of [...list.children].entries()) li.setAttribute('aria-selected', String(i === active));
  }

  const say = (text) => { message.hidden = text === null; if (text !== null) message.textContent = text; };

  function hideList() {
    list.hidden = true; list.textContent = ''; rows = []; active = -1; syncAria();
  }

  function show(found) {
    rows = found; active = -1;
    list.textContent = '';
    rows.forEach((row, i) => {
      const li = document.createElement('li');
      li.id = `opt-${i}`; li.setAttribute('role', 'option'); li.textContent = row.label;
      li.addEventListener('click', () => pick(i));
      list.appendChild(li);
    });
    list.hidden = false; say(null); syncAria();
  }

  function pick(i) {
    const row = rows[i]; if (!row) return;
    input.value = row.label;
    hideList();
    onPick(row);
  }

  function bump() {   // a newer keystroke (or closing) invalidates whatever is still in flight
    seq += 1;
    if (aborter) aborter.abort();
  }

  async function query(text) {
    clearTimeout(timer);
    const s = seq + 1; bump();
    aborter = new AbortController();
    say(null);
    try {
      const json = await fetchJson(searchUrl(text, lang()), aborter.signal);
      if (s !== seq) return null;   // a newer query superseded this one
      const found = parseSearch(json);
      if (!found.length) { hideList(); say(t('searchNone')); return found; }
      show(found);
      return found;
    } catch (e) {
      if (s === seq && e.name !== 'AbortError') { hideList(); say(t('searchError')); }
      return null;
    }
  }

  async function flush() {   // Enter with no rows yet: fetch at once, then pick the first hit
    const text = input.value.trim();
    if (text.length < SEARCH_MIN) return null;
    const found = await query(text);
    if (found && found.length) pick(0);
    return found;
  }

  input.addEventListener('input', () => {
    if (!enabled) return;
    const text = input.value.trim();
    clearTimeout(timer);
    if (text.length < SEARCH_MIN) { bump(); hideList(); say(null); return; }
    timer = setTimeout(() => { void query(text); }, debounceMs);
  });

  input.addEventListener('keydown', (e) => {
    if (!enabled) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (list.hidden || !rows.length) return;
      e.preventDefault();
      const d = e.key === 'ArrowDown' ? 1 : -1;
      active = active < 0 ? (d > 0 ? 0 : rows.length - 1) : (active + d + rows.length) % rows.length;
      syncAria();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (rows.length) pick(active >= 0 ? active : 0);
      else void flush();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      hideList();
    }
  });

  function setEnabled(on) {
    enabled = !!on;
    input.disabled = !enabled;
    if (!enabled) { clearTimeout(timer); bump(); hideList(); say(null); }
  }

  return { setEnabled };
}