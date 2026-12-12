# Release notes in the game, a release on every live push (pilot, two games)

Issue: #1918. Contract (schemas, bump table, entry format, `release-notes.js`
behaviour, protected-main decision): freaxnx01/ai-instructions
[`docs/superpowers/specs/2026-12-12-browser-game-release-design.md`](https://github.com/freaxnx01/ai-instructions/blob/main/docs/superpowers/specs/2026-12-12-browser-game-release-design.md).
Workflow: freaxnx01/agent-workflow#813 (`game-release.yml`, input `games`).

## Two games in this repo

| | Hochrhein | Zürich |
|---|---|---|
| Folder | repo root | `poc/webgpu-zuerich/` |
| `release.json` | `{"channel":"beta","tagPrefix":"v","paths":[".",":(exclude)poc"]}` | `{"channel":"beta","tagPrefix":"zuerich-v","paths":["poc/webgpu-zuerich"]}` |
| `version.js` | root, stays `0.2.0` committed | new, `window.GAME_VERSION = "0.0.0";` |
| `CHANGELOG.md` | root, minus the Zürich entries | new, the moved Zürich entries |
| Last tag | `v0.2.0` | none -> first release `zuerich-v0.1.0` |
| Badge | `#version-badge` link in `#game-nav` | new link in the HUD subtitle |

Zürich currently loads the root `version.js` (`poc/webgpu-zuerich/index.html:58`)
and shows its version only in the patrol report (`js/main.js:532`). It switches
to its own `./version.js`, so the patrol report then names the Zürich version.

## Changelog split

Every `[Unreleased]` entry whose text names the Zürich PoC (17 start with
`**Zürich PoC**:`, about 20 mention Zürich) moves into
`poc/webgpu-zuerich/CHANGELOG.md` under the same `###` group, keeping its
timestamp; the `**Zürich PoC**:` prefix is dropped there. Entries about
shared code stay in the root file unless a Zürich player notices them (then
they go in both). Released sections (`## [0.2.0]` and older) are not touched.
Moved entries stay English-only (legacy, shown unchanged in both languages);
new entries from this PR on are bilingual.

## Badge -> panel

- Root `release-notes.js`: verbatim copy of the code block in
  ai-instructions `.ai/references/browser-game/release-notes-js.md`.
- Hochrhein `index.html`: load `./release-notes.js` right after `./i18n.js`;
  the badge script sets `a.setAttribute('data-gg-release-notes', '')` on the
  link it creates (the CHANGELOG `href` stays as no-JS fallback). The build-time
  tooltip's `· Changelog` suffix becomes `· Neuigkeiten` / `· What's new`.
- Zürich `index.html`: load `../../i18n.js` and `../../release-notes.js`, add
  `<a id="zh-version" data-gg-release-notes href="./CHANGELOG.md">` in the
  subtitle (`index.html:81`), text `v` + `window.GAME_VERSION` set by a small
  inline classic script; it needs `pointer-events: auto` inside the HUD.
- `release-notes.json` is generated at deploy time; `.gitignore` gets
  `release-notes.json`.

## Wiring (maintainer, after merge)

The implement run cannot push `.github/workflows/` files
(`.github/workflows/agent.yml` has no `app-token-workflows-write`), and Pages
settings are not in the repo. So, after the PR is merged and agent-workflow has
released `game-release.yml` under `v2`:

1. Switch Pages to GitHub Actions: `gh api -X PUT repos/freaxnx01/game-rhyflitzer/pages -f build_type=workflow`
   (the custom domain `rhyflitzer.ch` stays; the current deploy keeps serving).
2. Add `.github/workflows/release.yml` (stub in the plan) by PR and merge it.
   Its merge push runs the first releases: `v0.3.0` (Hochrhein, `[Unreleased]`
   since `v0.2.0`, body capped by the workflow) and `zuerich-v0.1.0`.
3. Check `https://rhyflitzer.ch/release-notes.json` and
   `https://rhyflitzer.ch/poc/webgpu-zuerich/release-notes.json`, click both
   badges.

## Tests

`tests/test_release_notes.py` runs `release-notes.js` on a fixture page
(`tests/fixtures/release-notes.html`, no game, no WebGPU) with a routed
`release-notes.json`: panel opens on badge click, DE/EN text by `gg-lang`,
switch while open re-renders, "NEU"/"NEW" marks releases newer than the stored
`gg-notes-seen:` value, first visit marks only the newest, `Esc` closes and
the key does not reach a page `keydown` listener, text is escaped
(`<img onerror>` in an entry renders as text), 404 shows the "no notes" line.
One check on the real Hochrhein page: the badge link carries
`data-gg-release-notes` and opens the panel.
