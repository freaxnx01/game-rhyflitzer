// #1551 Task 20c: how long the streamer may build per frame. A fixed 4 ms is right at 60 fps, but a slow renderer (SwiftShader, about
// one frame a second) would then build 4 ms per second and take minutes to settle: the budget grows with the frame time instead.
export const BUILD_BUDGET_MIN_MS = 4;
export const BUILD_BUDGET_MAX_MS = 12;
export const BUILD_BUDGET_SHARE = 0.25;
const WINDOW = 10;

/** A quarter of the frame time, clamped to 4..12 ms (so budget plus one step stays under the 25 ms step limit): 16.7 ms (60 fps) gives the spec's 4 ms. */
export function buildBudgetMs(frameMs) {
  if (!Number.isFinite(frameMs)) return BUILD_BUDGET_MIN_MS;
  return Math.min(BUILD_BUDGET_MAX_MS, Math.max(BUILD_BUDGET_MIN_MS, BUILD_BUDGET_SHARE * frameMs));
}

/**
 * The budget for the next frame, from the median of the last 10 frame times: one hitch (a GC pause, a tab switch) among normal
 * frames does not move a median, a sustained slowdown does within six frames.
 */
export function createBuildBudget() {
  const samples = [];
  const median = () => {
    const sorted = [...samples].sort((a, b) => a - b);
    const mid = sorted.length >> 1;
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  };
  return {
    record(frameMs) {
      if (!Number.isFinite(frameMs) || frameMs <= 0) return;
      samples.push(frameMs);
      if (samples.length > WINDOW) samples.shift();
    },
    budgetMs: () => (samples.length ? buildBudgetMs(median()) : BUILD_BUDGET_MIN_MS)
  };
}
