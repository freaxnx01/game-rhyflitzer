# Outreach Kit Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add `docs/14-outreach.md`, a ready-to-send outreach kit (targets, utm links, licence verdicts, pitches, screenshots) for swisstopo, heise and browser game portals, guarded by a node test.

**Architecture:** One numbered doc next to `docs/07-brands-and-permissions.md`. A `node --test` file parses the doc and checks the parts that can silently go wrong: utm links, licence verdicts, image paths, mail-style rules. Nothing is sent; the owner sends.

**Tech Stack:** Markdown, Node 22 `node:test`, existing `analytics.js` (`campaignSource`).

**Spec:** [`docs/superpowers/specs/2026-12-10-outreach-kit-design.md`](../specs/2026-12-10-outreach-kit-design.md)

## Global Constraints

- Docs only. No change to game code, `presse/index.html`, or `nfz/`. No new redirect pages.
- Link form, exactly: `https://rhyflitzer.ch/?utm_source=<source>&utm_medium=<medium>`.
- utm values: lowercase `[a-z0-9-]+`, one distinct `utm_source` per target.
- Targets and tags (from the spec): swisstopo `swisstopo`/`geodaten` (de); heise online `heise`/`artikel` (de); heise Download `heise-download`/`katalog` (de); itch.io `itchio`/`portal` (en); Newgrounds `newgrounds`/`portal` (en); CrazyGames `crazygames`/`portal` (en); Poki `poki`/`portal` (en); GamesHub `gameshub`/`portal` (en).
- Licence verdict per target is one of `allowed (link-out)`, `blocked`, `unknown`, `n/a` (swisstopo, heise online: no listing). CrazyGames and Poki are `blocked`; GamesHub is `unknown`; itch.io, Newgrounds, heise Download are `allowed (link-out)`. Reason: three car models are CC BY-NC-SA 4.0 (`README.md:130`, `:136`, `:138`).
- Mail texts: German with real umlauts (`ä ö ü`, never `ae oe ue`), formal `Sie`/`Ihnen`/`Ihr` capitalised, **no em dash (`—`)**, each mail opens with a `TL;DR:` paragraph.
- The pitch must not claim the Siegfried map is shown in the game: it is a tracing reference only (`CREDITS.md:3`).
- Personal details only as already on `presse/index.html` (name, village, `kontakt@rhyflitzer.ch`).
- "Not legal advice" note, as in `docs/07-brands-and-permissions.md`.

## Review Focus

- A utm link with `&amp;` or a typo in the key: Umami then records no source. Test parses each link with `campaignSource`.
- Two targets sharing a `utm_source`: their visits merge in Umami. Test asserts distinct sources.
- A screenshot path that does not exist (renamed gallery file): the owner attaches nothing. Test checks every `docs/gallery/...` path on disk.
- An em dash or `ae/oe/ue` transliteration in a German mail: breaks the owner's mail rules. Test scans the pitch section for `—`.
- An ad-revenue portal marked as allowed: a licence breach. Test pins the verdicts for CrazyGames, Poki, GamesHub.

---

### Task 1: Outreach doc with its guard test

**Files:** `docs/14-outreach.md`, `tests/outreach.test.mjs`

**Interfaces:**
- Consumes: `campaignSource(search: string) => string` from `analytics.js:40`.
- Produces: `docs/14-outreach.md` with these level-2 headings in this order: `## Targets`, `## Licence check`, `## Pitches`, `## Screenshots`, `## Status`. The `## Targets` section holds one Markdown table with the header row exactly
  `| Target | Channel | Language | Link | Licence | Status |`.
  The `Link` cell holds the bare URL in backticks; `Licence` holds one of the verdict strings above; `Status` starts as `draft`.

- [ ] **Step 1: Write the failing test** `tests/outreach.test.mjs`

```js
// #1173: the outreach kit's links, verdicts, images and mail rules. node --test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { campaignSource } from '../analytics.js';

const DOC = readFileSync(new URL('../docs/14-outreach.md', import.meta.url), 'utf8');
const section = (name) => DOC.split(/^## /m).find((s) => s.startsWith(name + '\n')) ?? '';
const rows = () => section('Targets').split('\n')
  .filter((l) => l.startsWith('|') && !/^\|\s*(Target|-)/.test(l))
  .map((l) => l.split('|').slice(1, -1).map((c) => c.trim()));
const link = (row) => row[3].replace(/`/g, '');

const EXPECTED = {
  swisstopo: ['swisstopo', 'geodaten'], 'heise online': ['heise', 'artikel'],
  'heise Download': ['heise-download', 'katalog'], 'itch.io': ['itchio', 'portal'],
  Newgrounds: ['newgrounds', 'portal'], CrazyGames: ['crazygames', 'portal'],
  Poki: ['poki', 'portal'], GamesHub: ['gameshub', 'portal'],
};

test('outreach: has the five sections in order', () => {
  const heads = [...DOC.matchAll(/^## (.+)$/gm)].map((m) => m[1]);
  assert.deepEqual(heads, ['Targets', 'Licence check', 'Pitches', 'Screenshots', 'Status']);
});

test('outreach: every target has its exact utm link', () => {
  const byTarget = Object.fromEntries(rows().map((r) => [r[0], r]));
  assert.deepEqual(Object.keys(byTarget).sort(), Object.keys(EXPECTED).sort());
  for (const [target, [source, medium]] of Object.entries(EXPECTED)) {
    assert.equal(link(byTarget[target]), `https://rhyflitzer.ch/?utm_source=${source}&utm_medium=${medium}`, target);
    assert.equal(campaignSource(new URL(link(byTarget[target])).search), source, target);
  }
});

test('outreach: utm sources are distinct', () => {
  const sources = rows().map((r) => new URL(link(r)).searchParams.get('utm_source'));
  assert.equal(new Set(sources).size, sources.length);
});

test('outreach: ad-revenue portals are not cleared', () => {
  const verdict = Object.fromEntries(rows().map((r) => [r[0], r[4]]));
  assert.equal(verdict.CrazyGames, 'blocked');
  assert.equal(verdict.Poki, 'blocked');
  assert.equal(verdict.GamesHub, 'unknown');
  for (const t of ['itch.io', 'Newgrounds', 'heise Download']) assert.equal(verdict[t], 'allowed (link-out)', t);
});

test('outreach: every referenced screenshot exists', () => {
  const paths = [...DOC.matchAll(/docs\/gallery\/[\w./-]+\.(?:jpg|png)/g)].map((m) => m[0]);
  assert.ok(paths.length >= 4, 'at least four screenshots picked');
  for (const p of paths) assert.ok(existsSync(new URL('../' + p, import.meta.url)), p);
});

test('outreach: mail texts keep the mail rules', () => {
  const pitches = section('Pitches');
  assert.ok(!pitches.includes('—'), 'no em dash in mail texts');
  assert.ok((pitches.match(/TL;DR:/g) ?? []).length >= 2, 'each German mail opens with TL;DR');
  assert.ok(!/Siegfried[^.\n]*(zeigt|sichtbar|shown|visible)/i.test(pitches), 'Siegfried map is reference only');
});
```

Real umlauts are a review item, not a test: words like `aktuell` or `Steuer` contain `ue` legitimately, so a regex cannot decide it.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/outreach.test.mjs`
Expected: FAIL with `ENOENT ... docs/14-outreach.md`

- [ ] **Step 3: Write `docs/14-outreach.md`**

Title `# Outreach: swisstopo, heise, game portals`, one intro paragraph (purpose; the owner sends everything; "Not legal advice. Check before publishing."), then:

- `## Targets`: the table per Interfaces, rows in the order of `EXPECTED`. `Channel` names the submission route from the spec (swisstopo public contact, heise tip, heise Download submission form, itch.io project page with payments off, Newgrounds link post, CrazyGames/Poki developer portal, GamesHub: "identify the site first"). Where an address or form URL was not confirmed, write `verify before sending` instead of guessing.
- `## Licence check`: the CC BY-NC-SA 4.0 constraint with the three models (`README.md:130`, `:136`, `:138`), the NC clause quoted, and one line of reason per verdict. CrazyGames/Poki: hosted build plus ad revenue share; unblocking needs the three NC cars removed from a hosted build or the authors' written consent (out of scope).
- `## Pitches`: `### swisstopo (de)` and `### heise online (de)` as complete mails (Betreff line, `TL;DR:` opening paragraph, under a screen, `Sie`, numbered list of what is asked, signature with the name and `kontakt@rhyflitzer.ch` only); `### heise Download (de)`: catalogue description; `### Portals (en)`: a store blurb ≤ 300 characters and a description ≤ 1200 characters. The swisstopo mail names swissALTI3D, swissBUILDINGS3D, SWISSIMAGE as used data and the Siegfried map / SWISSIMAGE HIST 1946 as a tracing reference only. Facts from `presse/index.html` ("Kurz" block) and `CREDITS.md`.
- `## Screenshots`: per target 2-3 paths from the images listed on `presse/index.html` (`docs/gallery/spieler/*.jpg` first, then `docs/gallery/*-1920.jpg`), each with its caption.
- `## Status`: one line: the table's `Status` column is the tracker (`draft` → `sent YYYY-MM-DD` → `answered` / `listed` / `declined`), updated by hand.

- [ ] **Step 4: Run the test and the full suite**

Run: `node --test tests/outreach.test.mjs && node --test tests/`
Expected: all PASS

- [ ] **Step 5: Commit**

```bash
git add docs/14-outreach.md tests/outreach.test.mjs
git commit -m "docs(outreach): kit for swisstopo, heise and game portals (#1173)"
```

### Task 2: Pointer from the permissions doc

**Files:** `docs/07-brands-and-permissions.md`

- [ ] **Step 1: Add one line** under `## Who to ask`: `- Outreach to swisstopo, heise and game portals (pitches, utm links, licence check): see [14-outreach.md](14-outreach.md).`

- [ ] **Step 2: Verify the link target exists**

Run: `test -f docs/14-outreach.md && grep -n "14-outreach.md" docs/07-brands-and-permissions.md`
Expected: one matching line

- [ ] **Step 3: Commit**

```bash
git add docs/07-brands-and-permissions.md
git commit -m "docs(outreach): link the kit from the permissions doc (#1173)"
```
