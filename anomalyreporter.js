// #2631: the shared, game-agnostic anomaly reporter. Each game embeds this one module (an ES module at the repo root)
// and hands it its findings — the patrol's `{kind, id, x, z, value, text}` — plus a pose and a repro link; the
// reporter wraps them into the multi-game envelope and POSTs them to the service (`POST /report`). Pure apart from
// the injected `fetch` and `storage`, so `node --test` covers it without a browser.
//
// - The fingerprint `game:kind:id` deduplicates: known ones (remembered in storage, `anomaly-known-<game>`) are sent
//   without a PNG, so the service bumps their `seen`; the same fingerprint is never sent twice in one run.
// - The PNG comes from the lazy `snapshot()` (the patrol reads the canvas in the frame that drew it) and only travels
//   with a fingerprint the page has not sent before.
// - At most `maxNew` (default 40) new fingerprints per run — the rest are counted in `reporter.skipped` and stay in
//   the patrol's localStorage list, which is the offline path.
// - A failure (network error, 5xx, 401) never throws into the patrol: `report` answers 'failed' and leaves the
//   fingerprint unmarked, so the next run tries again.

export const KNOWN_STORAGE_KEY = 'anomaly-known-';
export const KNOWN_MAX = 500;      // the fingerprints remembered per game
const SEND_TIMEOUT_MS = 5000;      // as the X key's sender (zuerich-anomaly-save.js)

const fingerprint = (game, finding) => `${game}:${finding.kind}:${finding.id}`;

function loadKnown(storage, game) {
  let text = null;
  try {
    text = storage?.getItem(KNOWN_STORAGE_KEY + game);
  } catch {   // private mode or blocked: nothing is known, everything is sent as new
    return new Set();
  }
  try {
    const list = JSON.parse(text);
    return new Set(Array.isArray(list) ? list : []);
  } catch {
    return new Set();
  }
}

function rememberKnown(storage, game, known, fp) {
  known.add(fp);
  try {
    storage?.setItem(KNOWN_STORAGE_KEY + game, JSON.stringify([...known].slice(-KNOWN_MAX)));
  } catch {   // private mode: the next run sends the PNG again -- harmless, just one extra screenshot
  }
}

/**
 * One reporter for one game. `report(finding, {pose, repro, source = 'patrol', snapshot})` POSTs the finding and
 * answers 'sent' (the service took it, new or known), 'known' (this run already sent it), 'skipped' (beyond
 * `maxNew` new fingerprints, counted in `reporter.skipped`) or 'failed' (never an exception).
 */
export function createReporter({ game, service, token = null, version = '', run = '', fetch: fetchImpl = globalThis.fetch, storage = null, maxNew = 40 }) {
  const known = loadKnown(storage, game);
  const sentThisRun = new Set();
  let newThisRun = 0;
  const reporter = {
    /** How many new fingerprints this run left unsent (beyond maxNew). */
    skipped: 0,
    async report(finding, { pose, repro, source = 'patrol', snapshot } = {}) {
      const fp = fingerprint(game, finding);
      if (sentThisRun.has(fp)) return 'known';
      const isNew = !known.has(fp);
      if (isNew && newThisRun >= maxNew) {
        reporter.skipped++;
        return 'skipped';
      }
      sentThisRun.add(fp);
      if (isNew) newThisRun++;   // reserved before the first await: concurrent calls (Promise.all) see the slot taken
      const fail = () => {
        sentThisRun.delete(fp);   // nothing went out: the fingerprint stays unknown, a retry may send it
        if (isNew) newThisRun--;  // and its slot is free again
        return 'failed';
      };
      try {
        const envelope = {
          game, kind: finding.kind, id: finding.id, value: finding.value, text: finding.text,
          pose, repro, version, run, source
        };
        if (isNew) envelope.png = snapshot ? await snapshot() : undefined;
        const response = await fetchImpl(`${service}/report`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
          body: JSON.stringify(envelope),
          signal: AbortSignal.timeout(SEND_TIMEOUT_MS)
        });
        if (response.status !== 200 && response.status !== 201) return fail();
        if (isNew) rememberKnown(storage, game, known, fp);
        return 'sent';
      } catch {   // the snapshot or the fetch failed: never into the patrol
        return fail();
      }
    }
  };
  return reporter;
}
/**
 * Reports a queue of entries `{finding, opts}` in order. `takeSnapshot()` is called once, synchronously, before the
 * first await: the canvas still shows the frame the entries were queued for, however long an earlier (known) entry
 * waits on the network. Every entry shares that one promise. `onAnswer(entry, answer)` sees each result.
 */
export async function reportQueue(reporter, entries, takeSnapshot, onAnswer = () => {}) {
  const shot = takeSnapshot();
  const snapshot = () => shot;
  for (const entry of entries) onAnswer(entry, await reporter.report(entry.finding, { ...entry.opts, snapshot }));
}

/**
 * Like reportQueue, but every entry gets a snapshot of its own: `takeSnapshot(entry)` is called for each entry,
 * synchronously and in order, before the first await (the canvas is only readable in the task that drew it), so the
 * game can aim the camera at each finding for its own shot. `onAnswer(entry, answer)` sees each result.
 */
export async function reportShots(reporter, entries, takeSnapshot, onAnswer = () => {}) {
  const shots = entries.map((entry) => takeSnapshot(entry));
  for (let i = 0; i < entries.length; i++) onAnswer(entries[i], await reporter.report(entries[i].finding, { ...entries[i].opts, snapshot: () => shots[i] }));
}
