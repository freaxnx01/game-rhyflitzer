// PoC Zürich (#2845): the page's side of the terrain worker (zuerich-terrain-worker.js). A tile's terrain is asked for when its build
// starts and taken at its end; the stages in between run on the main thread as ever. Whatever goes wrong in the worker, the tile
// builds its terrain here. Pure but for the Worker, which the tests inject.

const KEPT = 64;   // tile files waiting for their build at most (a load ring is about 45)

/** Whether the page asks for it: `?worker=1`, and the browser has workers. */
export const wantsTerrainWorker = (search) => new URLSearchParams(search || '').get('worker') === '1' && typeof Worker === 'function';

/**
 * - `offer(id, json)`: the bytes of a tile's file, kept until its build asks (`json` leaves the page for good then).
 * - `start(tile, frame)`: asks for the terrain of the record `tile`; a job { done, result } the build polls, or null when the tile
 *   has no bytes here or the worker is gone.
 */
export function createTerrainClient({ tunnels, portals, cuttings, makeWorker = () => new Worker(new URL('./zuerich-terrain-worker.js', import.meta.url), { type: 'module' }) }) {
  const files = new Map();
  const jobs = new Map();
  const stats = { built: 0, failed: 0, ms: 0 };
  let worker = null;

  const settle = (job, result) => {
    job.result = result;
    job.done = true;
  };
  const stop = (why) => {
    console.warn('Zürich: the terrain worker is off; the tiles build their ground on the main thread.', why);
    worker?.terminate();
    worker = null;
    files.clear();
    for (const job of jobs.values()) settle(job, null);
    jobs.clear();
  };

  try {
    worker = makeWorker();
    worker.onerror = (event) => stop(event.message ?? event);
    worker.onmessage = ({ data }) => {
      const job = jobs.get(data.id);
      jobs.delete(data.id);
      if (data.error) {
        stats.failed++;
        console.warn(`Zürich: the terrain worker failed on tile ${data.id}; it is built on the main thread.`, data.error);
      } else {
        stats.built++;
        stats.ms += data.ms ?? 0;
      }
      if (job) settle(job, data.error ? null : data);
    };
    worker.postMessage({ cut: { tunnels, portals, cuttings } });
  } catch (error) {
    stop(error);
  }

  return {
    stats,
    offer(id, json) {
      if (!worker) return;
      files.set(id, json);
      if (files.size > KEPT) files.delete(files.keys().next().value);   // a tile that left the plan before its build
    },
    start(tile, frame) {
      const json = files.get(tile.id);
      files.delete(tile.id);
      if (!worker || !json) return null;
      const job = { done: false, result: null };
      jobs.set(tile.id, job);
      const { hdr, data } = tile.heights;
      worker.postMessage({ id: tile.id, json, heights: { hdr, data }, box: tile.box, frame }, [json]);   // the heights are copied: the page needs its own
      return job;
    }
  };
}
