// patrolreport.js — #1698: the patrol's findings as the short plain-text list the panel's copy button puts on the
// clipboard, and as what localStorage keeps so a reload does not lose them. Ported from the Zürich PoC
// (poc/webgpu-zuerich/js/zuerich-patrol-report.js) without its facade modes, which the game does not have.
// Pure: no DOM (the panel hands the findings and the labels in), so node --test can import it.

export const PATROL_STORE = 'mm.patrolFindings';
export const PATROL_STORED_MAX = 500;

const pad = (n) => String(n).padStart(2, '0');
const m1 = (value) => (Number.isFinite(value) ? value.toFixed(1) : '?');

/** Local date and time as YYYY-MM-DD HH:MM. */
export function stamp(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/**
 * One finding as one line: the kind's label, the measured value, where it is and which object it is, then a tail a
 * tool reads back (`@x,z id=… kind=…`) so a later jump-to-finding has the position without parsing the prose.
 */
export function findingLine(finding, label) {
  const x = m1(finding.x), z = m1(finding.z);
  return `${label ?? finding.kind} · ${m1(finding.value)} m · x ${x} z ${z} · id ${finding.id}`
    + ` @${x},${z} id=${finding.id} kind=${finding.kind}`;
}

/**
 * The clipboard text: a header (the game's version, date and time, the patrol's centre and radius, a count per kind)
 * and one line per finding, oldest first. `findings` comes in newest first as the panel lists them, `labels` is one
 * label per kind in panel order, `run` is { cx, cz, r } or null (findings restored from an earlier run).
 */
export function findingsReport({ findings, labels, version, date, run }) {
  const counts = Object.fromEntries(Object.keys(labels).map((kind) => [kind, 0]));
  for (const finding of findings) counts[finding.kind] = (counts[finding.kind] ?? 0) + 1;
  const where = run ? `centre x ${m1(run.cx)} z ${m1(run.cz)} · r ${Math.round(run.r)} m` : 'centre ?';
  const tally = Object.entries(counts).map(([kind, n]) => `${labels[kind] ?? kind} ${n}`).join(', ');
  const header = `Rhyflitzer patrol ${version} · ${stamp(date)} · ${where} · ${findings.length} findings: ${tally}`;
  return [header, ...[...findings].reverse().map((f) => findingLine(f, labels[f.kind]))].join('\n');
}

const STORED_FIELDS = ['kind', 'id', 'x', 'z', 'value', 'key'];

/** The newest PATROL_STORED_MAX findings as JSON, with only the fields a restored list needs. */
export function storedFindings(findings) {
  const kept = findings.slice(0, PATROL_STORED_MAX)
    .map((finding) => Object.fromEntries(STORED_FIELDS.filter((f) => f in finding).map((f) => [f, finding[f]])));
  return JSON.stringify(kept);
}

const isFinding = (f) => !!f && typeof f === 'object' && typeof f.kind === 'string' && typeof f.key === 'string'
  && (typeof f.id === 'string' || typeof f.id === 'number') && Number.isFinite(f.x) && Number.isFinite(f.z);

/** The stored findings back, newest first; anything unreadable is left out, an unreadable whole is an empty list. */
export function restoredFindings(text) {
  try {
    const data = JSON.parse(text);
    return Array.isArray(data) ? data.filter(isFinding).slice(0, PATROL_STORED_MAX) : [];
  } catch {
    return [];
  }
}
