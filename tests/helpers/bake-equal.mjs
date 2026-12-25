// #2650: "the committed bake equals a fresh rebuild" over big data. assert.deepEqual builds an unbounded diff for its
// message when the two differ, which ran a CI runner out of memory instead of failing; this fails with a short message.
import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';

const SHOWN = 5;
const VALUE_CHARS = 90;
const MESSAGE_CHARS = 1800;

const isContainer = (value) => value !== null && typeof value === 'object';
const compact = (value) => {
  const text = JSON.stringify(value) ?? 'undefined';
  return text.length > VALUE_CHARS ? `${text.slice(0, VALUE_CHARS)}...` : text;
};

// Entries are the values two levels below the root (road-bed.points[i], cuttings.cuttings[i]), or one level for a root array.
function* differingEntries(committed, fresh, path, depth) {
  if (depth === 0 || !isContainer(committed) || !isContainer(fresh) || Array.isArray(committed) !== Array.isArray(fresh)) {
    if (!isDeepStrictEqual(committed, fresh)) yield { path, committed, fresh };
    return;
  }
  const keys = Array.isArray(committed)
    ? Array.from({ length: Math.max(committed.length, fresh.length) }, (_, i) => i)
    : [...new Set([...Object.keys(committed), ...Object.keys(fresh)])];
  for (const key of keys) yield* differingEntries(committed[key], fresh[key], `${path}[${key}]`, depth - 1);
}

export function bakeDiffMessage(committed, fresh, rebakeCommand, label = 'the committed bake') {
  let count = 0;
  const shown = [];
  for (const entry of differingEntries(committed, fresh, '', 2)) {
    if (shown.length < SHOWN) shown.push(`  ${entry.path}: committed ${compact(entry.committed)} vs fresh ${compact(entry.fresh)}`);
    count++;
  }
  const message = `${label} is stale: ${count} differing entries, first ${shown.length}:\n${shown.join('\n')}\nre-bake with: ${rebakeCommand}`;
  return message.length > MESSAGE_CHARS ? `${message.slice(0, MESSAGE_CHARS - 60)}...\nre-bake with: ${rebakeCommand}` : message;
}

export function assertBakeEqual(committed, fresh, rebakeCommand, label) {
  if (isDeepStrictEqual(committed, fresh)) return;
  assert.fail(bakeDiffMessage(committed, fresh, rebakeCommand, label));
}
