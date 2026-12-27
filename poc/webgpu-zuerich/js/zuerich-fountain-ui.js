// #2686: the Brunnen-Sammler mode's chip, panel and toast -- a thin DOM layer over zuerich-fountain-hunt.js's pure
// state. The DOM is touched only on a find, a switch or a language change, never once per frame.
import { newFinds, countFinds, loadFound, saveFound, loadHuntOn, saveHuntOn, miniDots, huntStrings, findText } from './zuerich-fountain-hunt.js';

const TOAST_MS = 2500;

const emptyCounts = () => ({ found: 0, total: 0, figures: { found: 0, total: 0 }, kreise: [] });

/**
 * `chip`, `panel` ({ root, title, total, figuresLabel, figures, summary, list }) and `toast` are DOM elements already
 * in the page; `storage` is `window.localStorage`; `fetchIndex()` resolves with the parsed `fountain-index.json`;
 * `lang()` gives the current language code.
 */
export function createFountainHunt({ chip, panel, toast, storage, fetchIndex, lang }) {
  let on = false;
  let activating = false;
  let generation = 0;
  let rows = null;
  let found = new Set();
  let toastTimer = null;

  const counts = () => (rows ? countFinds(rows, found) : emptyCounts());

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
    chip.textContent = on ? `⛲ ${c.found} / ${c.total}` : '⛲';
    chip.title = strings.chip;
    chip.setAttribute('aria-label', strings.chip);
    chip.setAttribute('aria-pressed', on ? 'true' : 'false');
    panel.root.hidden = !on;
    panel.title.textContent = strings.title;
    panel.total.textContent = `${c.found} / ${c.total}`;
    panel.figuresLabel.textContent = strings.figures;
    panel.figures.textContent = `${c.figures.found} / ${c.figures.total}`;
    panel.summary.textContent = strings.kreise;
    panel.list.textContent = c.kreise
      .map((k) => `${k.kreis === 0 ? strings.outside : `${strings.kreis} ${k.kreis}`}\t${k.found} / ${k.total}`)
      .join('\n');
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
    activating = false;
    found = loadFound(storage);
    on = true;
    if (persist) saveHuntOn(storage, true);
    render();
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
    if (!finds.length) return;
    for (const find of finds) found.add(find[0]);
    saveFound(storage, found);
    render();
    showToast(findText(finds, lang()));
  }

  function dots(box, pixels) {
    if (!on) return [];
    return miniDots(rows, found, box, pixels);
  }

  function reset() {
    generation++;
    activating = false;
    on = false;
    found = new Set();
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
    applyStrings: render,
    reset,
    state: () => ({ on, ...counts() })
  };
}
