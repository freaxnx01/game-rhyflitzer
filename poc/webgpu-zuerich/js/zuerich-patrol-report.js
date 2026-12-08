// #1547: the patrol's findings as a short plain-text list for the clipboard ("Funde kopieren"), and kept in localStorage so a
// reload does not lose them. Pure: no DOM (the panel in zuerich-patrol.js hands in the findings and the storage).

export const STORAGE_KEY = 'zh-patrol-findings';
export const STORED_MAX = 500;

const FACADE_LABELS = { photo: 'Foto', derived: 'Abgeleitet', procedural: 'Prozedural' };   // main.js FACADE_LABELS
const pad = (n) => String(n).padStart(2, '0');
const m1 = (value) => (Number.isFinite(value) ? value.toFixed(1) : '?');

/** Local date and time as YYYY-MM-DD HH:MM. */
export function stamp(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/**
 * One finding as one line: kind label, value, x/z, the building or road id, the facade mode it was found in, and a tail that
 * tools read back (`@x,z id=… mode=… kind=…`, tools/patrol_shots.py --from-list).
 */
export function findingLine(finding) {
  const mode = FACADE_LABELS[finding.mode] ?? finding.mode ?? '?';
  const x = m1(finding.x);
  const z = m1(finding.z);
  return `${finding.label ?? finding.kind} · ${m1(finding.value)} m · x ${x} z ${z} · id ${finding.id} · ${mode}`
    + ` @${x},${z} id=${finding.id} mode=${finding.mode ?? '?'} kind=${finding.kind}`;
}

/**
 * The clipboard text: a header (page version, date and time, patrol centre and radius, counts per kind) and one line per
 * finding, oldest first. `findings` newest first as the panel lists them; `labels` KIND_LABELS; `run` { centre, r } or null.
 */
export function findingsReport({ findings, labels, version, date, run }) {
  const counts = Object.fromEntries(Object.keys(labels).map((kind) => [kind, 0]));
  for (const finding of findings) counts[finding.kind] = (counts[finding.kind] ?? 0) + 1;
  const where = run ? `Zentrum x ${m1(run.centre.x)} z ${m1(run.centre.z)} · r ${Math.round(run.r)} m` : 'Zentrum ?';
  const tally = Object.entries(counts).map(([kind, n]) => `${labels[kind] ?? kind} ${n}`).join(', ');
  const header = `Zürich-Patrouille ${version} · ${stamp(date)} · ${where} · ${findings.length} Funde: ${tally}`;
  return [header, ...[...findings].reverse().map(findingLine)].join('\n');
}

const STORED_FIELDS = ['kind', 'id', 'x', 'z', 'value', 'text', 'key', 'label', 'mode', 'at', 'view'];

/** What is kept of a run: { run, findings } with at most STORED_MAX findings (the newest), as JSON. */
export function storedFindings({ run, findings }) {
  const kept = findings.slice(0, STORED_MAX).map((finding) => Object.fromEntries(STORED_FIELDS.filter((f) => f in finding).map((f) => [f, finding[f]])));
  return JSON.stringify({ run: run ? { centre: run.centre, r: run.r } : null, findings: kept });
}

const isFinding = (f) => f && typeof f === 'object' && typeof f.kind === 'string' && typeof f.key === 'string'
  && Number.isFinite(f.x) && Number.isFinite(f.z);

/** The stored run back, { run, findings } (newest first); anything unreadable is an empty list. */
export function restoredFindings(text) {
  try {
    const data = JSON.parse(text);
    const findings = Array.isArray(data?.findings) ? data.findings.filter(isFinding).slice(0, STORED_MAX) : [];
    const run = data?.run && Number.isFinite(data.run.r) && Number.isFinite(data.run.centre?.x) && Number.isFinite(data.run.centre?.z) ? data.run : null;
    return { run, findings };
  } catch {
    return { run: null, findings: [] };
  }
}

const LINE_TAIL = /@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?) id=(\S+) mode=(\S+) kind=(\S+)\s*$/;

/**
 * The findings of a pasted "Funde kopieren" text, oldest first: [{ kind, id, x, z, mode, line }] from every line with the tail
 * findingLine writes (`@x,z id=… mode=… kind=…`); the header and anything else (chat text around it) is skipped. An id that is
 * a whole number comes back as a number.
 */
export function parseFindingsReport(text) {
  const found = [];
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const match = LINE_TAIL.exec(line);
    if (!match) continue;
    const [, x, z, id, mode, kind] = match;
    found.push({ kind, id: /^\d+$/.test(id) ? Number(id) : id, x: Number(x), z: Number(z), mode, line: line.trim() });
  }
  return found;
}
