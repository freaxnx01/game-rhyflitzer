// #1551 Task 20b: how much work a tile build does between two yields, counted in plain units (vertices, samples, segments …),
// never by the clock. Each kind of unit has a budget: what fits in about 1.5 ms of a SwiftShader page (measured per stage, see
// task-20b-report.md), well inside the streamer's 4 ms per frame. A builder reports the units it did with `spend(kind, count)`
// and yields when that says the step is full. One step budget is shared by every builder, so a generator nested in another
// still ends its step in time. Pure: no three.js, no DOM.

/** Units of each kind that fill one build step. */
export const STEP_WORK = Object.freeze({
  vertex: 8000,      // vertices copied or written into a geometry's arrays (positions, colours, cells)
  normal: 24000,     // triangles whose normal is added to their vertices, or vertices normalised (vertexNormalSteps)
  triangle: 1000,    // triangles sorted into chunks (chunkSurface)
  sample: 1500,      // terrain heights looked up
  colour: 250,       // ground colours found (forest, park, pavement and field lookups of one vertex)
  segment: 3000,     // track segments tested for the distance to the nearest track (the rail bed)
  cell: 1500,        // grid cells keyed or clipped (the rail bed)
  point: 1200,       // polyline points offset or indexed (rails, slabs, pavement lines, the bed's track index)
  railPoint: 24,     // track points whose rails are laid out (four offset polylines and sixteen rows each: cold code took ~0.3 ms a point)
  tree: 40,          // trees placed (a park tree counts 3: ground normal, three matrices), or a share of the setup
  sleeper: 5000,     // sleepers placed and composed into an instance matrix
  edge: 12000,       // ring edges tested (point in ring)
  clipTest: 4000,    // terrain triangles tested against one cut shape (#1940, zuerich-terrain.js)
  bar: 60,           // marking bars, dashes or rail pieces cut to the road ribbon under them (#2845)
  paving: 120,       // cells of a sidewalk or square cut out and triangulated (#2845)
  face: 120,         // triangles of a church model compared, classified or packed (#2845)
  shell: 25,         // samples of a road tube's shell whose clear height was asked over its whole width (#2845)
  lamp: 250,         // street lamps set on their ground, or written into an instance buffer (#2845)
  cutStep: 30000,    // sample steps of the street cuttings a ground height was tested against (#2845)
  scope: 8,          // stretches of a motorway line tested against the lanes and edges near them (#2845)
  clipSplit: 30      // terrain triangles actually split along a cut shape: an order of magnitude dearer than the test
});

/** What a build yields while it waits for a worker (#2845): the streamer then leaves it for this frame instead of asking again at once. */
export const BUILD_WAITS = Symbol('build waits');

// The share of a step's budget used since the last full step (0..1, summed over the kinds).
let load = 0;

/**
 * For the node tests: the work of the current step as the builders report it. `load` = the shares summed (1 = one full step),
 * `largest` = the largest share one `spend` call added, `units` = count per kind. resetStepTally() starts a new step.
 */
export const stepTally = { load: 0, largest: 0, units: {} };

export function resetStepTally() {
  stepTally.load = 0;
  stepTally.largest = 0;
  stepTally.units = {};
}

/** Starts an empty step: each tile stage calls it as it begins (after the stage before has yielded), so a tile always steps alike. */
export function startStep() {
  load = 0;
}

// The share of a step `count` units of `kind` are, tallied for the tests.
function shareOf(kind, count) {
  const budget = STEP_WORK[kind];
  if (budget === undefined) throw new Error(`unknown step work: ${kind}`);
  stepTally.units[kind] = (stepTally.units[kind] ?? 0) + count;
  return count / budget;
}

// Adds work done together to the step; true when the step is full (and the next one starts empty).
function settle(share) {
  load += share;
  stepTally.load += share;
  stepTally.largest = Math.max(stepTally.largest, share);
  if (load < 1) return false;
  load = 0;
  return true;
}

/**
 * Counts `count` units of `kind` (a key of STEP_WORK); true when the step's budget is used up: the caller yields at once, and
 * the next step starts empty.
 */
export const spend = (kind, count) => settle(shareOf(kind, count));

/** spend for two kinds done together, without spendEach's object per call (the ground colouring asks per vertex). */
export const spendPair = (kindA, countA, kindB, countB) => settle(shareOf(kindA, countA) + shareOf(kindB, countB));

/**
 * Counts work into the step without asking whether it is full: for a query deep inside a builder's loop (a ground height beside a
 * street cutting costs a hundred times one in the open, #2845). The builder's next spend then ends the step.
 */
export function note(kind, count) {
  const share = shareOf(kind, count);
  load += share;
  stepTally.load += share;
}

/** spend for several kinds done together ({ kind: count }): one check, so all of it counts in the step it was done in. */
export function spendEach(units) {
  let share = 0;
  for (const [kind, count] of Object.entries(units)) share += shareOf(kind, count);
  return settle(share);
}
