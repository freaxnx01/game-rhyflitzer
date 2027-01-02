// #2686: the Brunnen-Sammler mode's chip, panel and toast -- a thin DOM layer over zuerich-fountain-hunt.js's pure
// state. The DOM is touched only on a find, a switch or a language change, never once per frame.
import {
  CHURCH_KEY, newFinds, countFinds, loadFound, saveFound, loadHuntOn, saveHuntOn, miniDots, huntStrings, findText,
  newChurchFinds, countChurches, kreisRows, churchDots, churchText
} from './zuerich-fountain-hunt.js';

const TOAST_MS = 2500;

const emptyCounts = () => ({ found: 0, total: 0, figures: { found: 0, total: 0 }, kreise: [] });

const emptyChurches = () => ({ found: 0, total: 0, kreise: [] });

/**
 * `chip`, `panel` ({ root, title, total, figuresLabel, figures, churchesLabel, churches, summary, list }) and `toast` are
 * DOM elements already in the page; `storage` is `window.localStorage`; `fetchIndex()` resolves with the parsed
 * `fountain-index.json`, `fetchChurches()` (#2763) with `church-index.json` -- if that one fails the fountains still work;
 * `lang()` gives the current language code.
 */
export function createFountainHunt({ chip, panel, toast, storage, fetchIndex, fetchChurches, lang }) {
  let on = false;
  let activating = false;
  let generation = 0;
  let rows = null;
  let churches = null;   // null: not loaded (or failed), the mode then counts fountains only
  let found = new Set();
  let foundChurches = new Set();
  let toastTimer = null;

  const counts = () => (rows ? countFinds(rows, found) : emptyCounts());
  const churchCounts = () => (churches ? countChurches(churches, foundChurches) : emptyChurches());

  function kreisLine(strings, k) {
    const name = k.kreis === 0 ? strings.outside : `${strings.kreis} ${k.kreis}`;
    const parts = [name];
    if (k.fountains.total) parts.push(`⛲ ${k.fountains.found} / ${k.fountains.total}`);
    if (k.churches.total) parts.push(`⛪ ${k.churches.found} / ${k.churches.total}`);
    return parts.join('\t');
  }

  function showToast(text) {
    toast.textContent = text;
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('show'), TOAST_MS);
    toastTimer.unref?.();
  }

  function render() {
    const strings = huntStrings(lang());
    const c = counts();
    const ch = churchCounts();
    chip.textContent = on ? `⛲ ${c.found} / ${c.total}${churches ? `  ⛪ ${ch.found} / ${ch.total}` : ''}` : '⛲';
    chip.title = strings.chip;
    chip.setAttribute('aria-label', strings.chip);
    chip.setAttribute('aria-pressed', on ? 'true' : 'false');
    panel.root.hidden = !on;
    panel.title.textContent = strings.title;
    panel.total.textContent = `${c.found} / ${c.total}`;
    panel.figuresLabel.textContent = strings.figures;
    panel.figures.textContent = `${c.figures.found} / ${c.figures.total}`;
    panel.churchesLabel.textContent = strings.churches;
    panel.churches.textContent = `${ch.found} / ${ch.total}`;
    panel.churchesLabel.parentElement?.toggleAttribute?.('hidden', !churches);
    panel.summary.textContent = strings.kreise;
    panel.list.textContent = kreisRows(c, ch).map((k) => kreisLine(strings, k)).join('\n');
  }

  async function activate(persist) {
    activating = true;
    const myGen = ++generation;
    let doc;
    try {
      doc = rows ? { fountains: rows } : await fetchIndex();
    } catch {
      if (myGen !== generation) return;
      activating = false;
      showToast(huntStrings(lang()).failed);
      return;
    }
    rows = doc.fountains;
    if (myGen !== generation) return;   // toggled off again while loading; a newer activate() keeps its own flag
    const churchesFailed = !(await loadChurches());
    if (myGen !== generation) return;
    activating = false;
    found = loadFound(storage);
    foundChurches = loadFound(storage, CHURCH_KEY);
    on = true;
    if (persist) saveHuntOn(storage, true);
    render();
    if (churchesFailed) showToast(huntStrings(lang()).churchesFailed);
  }

  /** Loads the church index once; false when there is none or it failed (the fountains carry on without churches). */
  async function loadChurches() {
    if (churches) return true;
    if (!fetchChurches) return false;
    try {
      churches = (await fetchChurches()).churches;
      return true;
    } catch {
      return false;
    }
  }

  function deactivate(persist) {
    generation++;   // invalidates an activate() still in flight
    activating = false;
    on = false;
    if (persist) saveHuntOn(storage, false);
    render();
  }

  async function toggle() {
    if (on || activating) {
      deactivate(true);
      return;
    }
    await activate(true);
  }

  async function restore() {
    if (!loadHuntOn(storage)) return;
    await activate(false);
  }

  function step(x, z) {
    if (!on) return;
    const finds = newFinds(rows, found, x, z);
    const churchFinds = churches ? newChurchFinds(churches, foundChurches, x, z) : [];
    if (!finds.length && !churchFinds.length) return;
    const texts = [];
    if (finds.length) {
      for (const find of finds) found.add(find[0]);
      saveFound(storage, found);
      texts.push(findText(finds, lang()));
    }
    if (churchFinds.length) {
      for (const find of churchFinds) foundChurches.add(find[0]);
      saveFound(storage, foundChurches, CHURCH_KEY);
      texts.push(churchText(churchFinds, lang()));
    }
    render();
    showToast(texts.join(' · '));
  }

  function dots(box, pixels) {
    if (!on) return [];
    return miniDots(rows, found, box, pixels);
  }

  function churchDotsIn(box, pixels) {
    if (!on || !churches) return [];
    return churchDots(churches, foundChurches, box, pixels);
  }

  function reset() {
    generation++;
    activating = false;
    on = false;
    found = new Set();
    foundChurches = new Set();
    render();
  }

  chip.addEventListener('click', () => {
    toggle();
    chip.blur();   // Enter / Space must not toggle it again while it keeps focus
  });

  render();

  return {
    get on() {
      return on;
    },
    toggle,
    restore,
    step,
    dots,
    churchDots: churchDotsIn,
    applyStrings: render,
    reset,
    state: () => {
      const { found: churchesFound, total: churchesTotal } = churchCounts();
      return { on, ...counts(), churches: { found: churchesFound, total: churchesTotal } };
    }
  };
}
