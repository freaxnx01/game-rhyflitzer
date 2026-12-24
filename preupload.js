// preupload.js (#2200, fps on the Tab A8): three.js uploads a mesh's buffers (and its material's textures) the first time
// it is drawn. In light most of the map is culled -- by the frustum, by the fog (fogcull.js) -- so driving into a new area
// paid those uploads mid-drive, as frame spikes. Once the world is complete, light uploads what lies just past the fog in
// small per-frame slices, nearest first, so the drive finds it on the GPU already. Pure: no three.js (node --test imports it).

const RATE_FLOOR = 65536;   // bytes per ms: one slow slice must not shrink the batches to nothing

// ms a slice may take: while driving an eighth of the last frame (2..8 ms), on the menu 30 ms
export function preUploadBudget(menu, frameMs) {
  return menu ? 30 : Math.max(2, Math.min(8, frameMs / 8));
}

// how many items from the front of the queue (their byte sizes) one slice takes: while they fit in maxBytes, at least one
export function batchSize(bytes, maxBytes) {
  if (!bytes.length) return 0;
  let n = 1, sum = bytes[0];
  while (n < bytes.length && sum + bytes[n] <= maxBytes) sum += bytes[n++];
  return n;
}

// the upload rate (bytes per ms) after a slice that uploaded `bytes` in `ms`: a quarter of the way towards what it measured
export function nextRate(rate, bytes, ms) {
  if (!(ms > 0)) return rate;
  return Math.max(RATE_FLOOR, rate + (bytes / ms - rate) * 0.25);
}

// whether a mesh whose near side is `dist` m from the camera is due: within the fog's reach plus a margin
export function inRing(dist, reach, margin) {
  return dist <= reach + margin;
}
