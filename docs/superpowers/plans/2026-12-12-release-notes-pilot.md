# Release notes pilot (Hochrhein + Zürich) — Implementation Plan

**Goal:** Two games in this repo each get their own changelog, version and
release config; both version badges open the in-game release notes.

**Architecture:** Buildless. `release-notes.js` is the verbatim snippet from
freaxnx01/ai-instructions `.ai/references/browser-game/release-notes-js.md`;
`version.js` values and `release-notes.json` are written at deploy time by
agent-workflow's `game-release.yml`, which a maintainer wires up after merge
(the run cannot push workflow files). Spec:
`docs/superpowers/specs/2026-12-12-release-notes-pilot-design.md`.

**Global constraints:** no `package.json` changes, no bundler; never regenerate
`CHANGELOG.md`; new entries bilingual (German line, indented `- en:` line),
timestamp `TZ=Europe/Zurich date '+%F %H:%M'`; do not create
`.github/workflows/release.yml`; run only the affected Playwright files, in the
foreground; commit and push before running them.

## Tasks

### Task 1: failing tests for the snippet

**Files:** `tests/test_release_notes.py`, `tests/fixtures/release-notes.html`

- [ ] Fixture page: `<a id="badge" data-gg-release-notes href="#">v0.3.0</a>`,
      loads `/i18n.js` then `/release-notes.js`, and a `keydown` listener
      that counts keys into `window.__keys`.
- [ ] Route `**/release-notes.json` to a fixture with two releases (`0.3.0`
      with a bilingual entry and one containing `<img src=x onerror=alert(1)>`,
      `0.2.0` with a legacy entry where `de == en`).
- [ ] Tests (open via the `server` fixture, GPU browser per
      `tests/conftest.py`):
  - `test_badge_click_gg_lang_de_shows_german_text` / `..._en_...`
  - `test_langchange_while_open_rerenders`
  - `test_first_visit_marks_only_newest`; `test_seen_0_2_0_marks_0_3_0`
    (init script sets `gg-notes-seen:<url>`); opening stores `0.3.0`
  - `test_escape_closes_and_key_does_not_reach_game` (`__keys` unchanged)
  - `test_entry_html_is_escaped` (no `img` element in the panel)
  - `test_missing_json_shows_no_notes_line` (route 404)
- [ ] `python -m pytest tests/test_release_notes.py` fails (no snippet yet).

### Task 2: snippet

**Files:** `release-notes.js`

- [ ] Copy the `javascript` block from ai-instructions
      `.ai/references/browser-game/release-notes-js.md` (main) verbatim. Do not
      edit it; a bug found here is fixed upstream first.
- [ ] Task 1 tests pass.

### Task 3: Hochrhein badge and config

**Files:** `index.html`, `release.json`, `version.js`, `.gitignore`, `tests/test_release_notes.py`

- [ ] Add `test_hochrhein_badge_opens_panel`: real `index.html` (reuse the
      route setup of `tests/test_i18n.py::open_page`), click
      `#version-badge a`, panel `#gg-release-notes` visible; fails first.
- [ ] `index.html`: `<script src="./release-notes.js"></script>` right after
      `./i18n.js` (line ~1250); in the badge script (line ~1277) add
      `a.setAttribute('data-gg-release-notes', '')`; in the build-time tooltip
      replace `" · Changelog"` with `" · " + (lang === "de" ? "Neuigkeiten" : "What's new")`.
- [ ] `release.json`: `{"channel":"beta","tagPrefix":"v","paths":[".",":(exclude)poc"]}`.
- [ ] `version.js`: keep `"0.2.0"`; replace the two comment lines with
      "Written by the release workflow at deploy time from the latest `v` tag;
      never bump by hand."
- [ ] `.gitignore`: `release-notes.json`.
- [ ] Tests pass, plus `tests/test_i18n.py` (shares the page).

### Task 4: Zürich version, config and badge

**Files:** `poc/webgpu-zuerich/version.js`, `poc/webgpu-zuerich/release.json`, `poc/webgpu-zuerich/index.html`, `poc/webgpu-zuerich/css/style.css`, `tests/test_release_notes.py`

- [ ] Add `test_zuerich_badge_shows_own_version`: open
      `poc/webgpu-zuerich/index.html`, after `DOMContentLoaded` assert
      `#zh-version` reads `v0.0.0` and carries `data-gg-release-notes` (no
      WebGPU needed for the DOM); fails first.
- [ ] `version.js`: `window.GAME_VERSION = "0.0.0";` with the same comment
      (prefix `zuerich-v`).
- [ ] `release.json`: `{"channel":"beta","tagPrefix":"zuerich-v","paths":["poc/webgpu-zuerich"]}`.
- [ ] `index.html`: `../../version.js` -> `./version.js`; add
      `<script src="../../i18n.js"></script>` and
      `<script src="../../release-notes.js"></script>` after it; in the
      subtitle (line ~81) append ` · <a id="zh-version" data-gg-release-notes href="./CHANGELOG.md"></a>`
      and fill its text with `'v' + window.GAME_VERSION` from an inline classic
      script at the end of `<body>`.
- [ ] `style.css`: `#zh-version { pointer-events: auto; color: inherit; }`.
- [ ] Tests pass; the Zürich patrol tests that read the version string
      (`grep -rl "GAME_VERSION\|version" tests/*zuerich*`) still pass.

### Task 5: split the changelog, bilingual from now on

**Files:** `CHANGELOG.md`, `poc/webgpu-zuerich/CHANGELOG.md`

- [ ] New `poc/webgpu-zuerich/CHANGELOG.md`: same intro as the root file
      plus one sentence: entries are German with the English line below
      (`- en:`); `## [Unreleased]` with the moved entries.
- [ ] Move every root `[Unreleased]` entry about the Zürich PoC (all that
      start with `**Zürich PoC**:` and any other naming Zürich as the place
      of the change) with its timestamp and `###` group; drop the
      `**Zürich PoC**:` prefix. Do not touch `## [0.2.0]` and older. Verify:
      `sed '/^## \[0.2.0\]/q' CHANGELOG.md | grep -c 'Zürich PoC'` prints `0`.
- [ ] Root intro gets the same bilingual sentence.
- [ ] New bilingual entries for this change, top of `### Added` in both
      files, e.g. root:
      ``- `<now>` Ein Klick auf die **Versionsnummer** zeigt die **Neuigkeiten** der letzten Versionen.``
      ``  - en: Click the **version number** to see **what's new** in the latest versions.``

### Task 6: hand-off for the maintainer

**Files:** none (verification only)

- [ ] Run Task 1-4 test files once more, then put this in the PR body as the
      post-merge checklist (do NOT commit the workflow file):
  1. After agent-workflow ships `game-release.yml` in `v2`: `gh api -X PUT repos/freaxnx01/game-rhyflitzer/pages -f build_type=workflow`.
  2. Add `.github/workflows/release.yml` by PR:

     ```yaml
     name: Release
     on:
       push:
         branches: [main]
     permissions:
       contents: write
       pages: write
       id-token: write
     jobs:
       release:
         uses: freaxnx01/agent-workflow/.github/workflows/game-release.yml@v2
         with:
           games: |
             .
             poc/webgpu-zuerich
     ```

  3. After its merge: tags `v0.3.0` and `zuerich-v0.1.0` exist, both
     `release-notes.json` URLs answer, both badges open the panel.
