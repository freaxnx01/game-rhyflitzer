# index.html split, phase 1: the inline module moves to game.js (#631)

## Intent

`index.html` has 10 024 lines. One inline `<script type="module">` (`index.html:1097-9849`) holds 8 751 of them.
Almost every game change lands in that block, so parallel pipeline runs collide there. The planned WebGPU page
(#1376) also needs the game code outside `index.html`: a second page can then load the same module with a
different importmap.

Phase 1 moves the block **verbatim** into one external ES module, `game.js`, at the repo root. `index.html` ends up
as markup + importmap + one module script tag + the small classic scripts it already has. Nothing else changes.

## Decisions (maintainer, 2026-12-05)

1. **Phases.** This issue is phase 1 only. The later splits (hideout, vehicles, HUD, `window.__mm` hooks, ...) are
   follow-up issues (see "Proposed follow-up sequence").
2. **Verbatim.** No rename, no reformat, no new import, no reordering, no header comment in `game.js`. The file is
   the exact bytes between the open and the close tag.
3. **One module.** No split into several modules in this phase.
4. **Order.** #1375 (three r170 to r187) lands before #631. The cut finds the block by its tags, not by line
   numbers, so it takes whatever main holds at that time.

## Name

`game.js`. No file of that name exists (`git ls-files` has none). No glob in `tests/test-map.json` matches it, and
no test, workflow or script mentions it. `main.js` is also free; `game.js` matches the issue's wording.

## Inline script inventory

| Line(s) | Script | Phase 1 |
|---|---|---|
| `:9` | classic inline, adds `installed` class in `<head>` | stays |
| `:1096` | `<script type="importmap">` (`three`, `three/addons/`) | stays, still right before the module |
| `:1097-9849` | inline `<script type="module">`, the game | **moves** to `game.js` |
| `:9864` | `<script src="./version.js">` (classic) | stays |
| `:9865` | `<script src="./i18n.js">` (classic) | stays |
| `:9867` | Umami `g.js`, `defer` | stays |
| `:9868-9877` | Testhub loader (classic inline) | stays |
| `:9891-9904` | version badge (classic inline) | stays |
| `:9905` | `buttons.js`, `async` | stays |
| `:9907-9970` | fullscreen toggle (classic inline) | stays |
| `:9973-10023` | build-time tooltip (classic inline) | stays |

The replacement tag sits at the **same place** (`:1097`): `<script type="module" src="./game.js"></script>`.

### Execution order does not change

- Inline and external module scripts are both deferred. Both run after parsing, after all classic scripts, in
  document order with the `defer` Umami script (`:9867`). The tag keeps its position, so the module still runs
  before `g.js`.
- The module relies on globals from classic scripts that run first: `window.GG_LANG` (`:1254-1256`, comment says
  "a classic script that has already run (this inline module is deferred)"), `window.GAME_VERSION`. Still true.
- `document.currentScript` is not used (it is `null` in every module anyway).
- No inline `on*=` handler calls module code. The only ones are `onmouseover`/`onmouseout` on `#game-nav`
  (`:9878`); they use `this` only.
- Top-level `await` (`:1610`, `:3539`) works the same in an external module.
- No `</script` or `<!--` inside the block (checked), so the HTML parser saw the same text JS will now see.
- Cost: one more request (~1 MB, served by Pages compressed) before the import graph is known. The preload scanner
  sees the `src` early. Accepted; no `modulepreload` in this phase.

## Relative URLs

`game.js` sits next to `index.html`, so both bases are the repo root.

- Static `import ... from './x.js'` (`:1098-1246`) and dynamic `import()` (`:3609`, `:4378`, `:5084`) resolve
  against the module URL. Same directory: same result. The dynamic imports use bare `three/addons/...`
  specifiers, which go through the importmap.
- `fetch(...)` and loader paths resolve against the **document**: `fetch(REGION.world)` (`:1610`),
  `fetch('assets/landmarks/index.json')` (`:3539`), the texture and GLB paths. Unchanged for `index.html`.
- `import.meta` is not used today. #1375 adds `import.meta.resolve('three/addons/libs/draco/gltf/')` at `:3610`.
  A bare specifier resolves through the importmap, not the module URL, so it gives the same URL in `game.js`.
- No `new Worker`, no `new URL(..., import.meta.url)`.

**Note for #1376 (not this issue):** a WebGPU page in a subfolder (`webgpu/index.html`) would resolve the
document-relative `fetch`/loader paths against `webgpu/`. It should sit at the root (e.g. `webgpu.html`) or set
`<base href="../">`.

## Tests that read index.html as text

Found with `grep -rn index.html tests pipeline` and a check of every hit. All other hits load the page in a
browser (`page.goto`, `page.route`) or are comments; those keep working unchanged.

| File | Reads | What it checks | Phase 1 |
|---|---|---|---|
| `tests/test_credits.py` | 22 reads (`:25`-`:322`) | `data-i18n="credit..."` | none: markup stays (`:867-877`) |
| `tests/toast.test.mjs:9` | `HTML` | `toast(tr(...))` calls, `AUTO_TOASTS`, `TOAST_S` (module code) | re-point |
| `tests/pwa.test.mjs:7` | `html` | manifest/theme/icon tags (markup) and **no** `serviceWorker` | re-point |
| `tests/about.test.mjs:77` | `html` | **no** contact address, no `mailto:` | re-point |
| `tests/test_xss.py:228` | inline | `from './escape.js'` (module import) | re-point |
| `tests/test_ch_landmarks.py:126` | inline | **no** `steinChurch` | re-point |

6 files, 27 read sites; 5 files need re-pointing. Three of them are **negative** checks: left on `index.html`
they would pass trivially after the move, which silently weakens them.

**Rule:** the text a test reads becomes `index.html` + `game.js` (concatenated). No assertion changes. A positive
check finds the same text; a negative check covers the same code as before. The concatenation is the "game
source", so it stays right after later splits once more files are added to it.

- Node: a tiny helper `tests/source.mjs` exports `PAGE_SOURCE` (both files, joined by `\n`). The three node tests
  import it instead of `readFileSync('../index.html')`. `node --test tests/*.test.mjs` does not run it (no
  `.test.`).
- Python: two tests only, so each reads both files inline; no new helper.
- One new guard, `tests/page.test.mjs`: `index.html` has exactly one `<script type="module"`, and it is
  `<script type="module" src="./game.js"></script>`; no inline module. This keeps the WebGPU goal from eroding.

## Tooling and docs

- **Test selection** (`tests/select_tests.py`): `index.html` and `game.js` are both unmapped root game files
  (`is_game_file`, rule d), so both pick the same smoke set. `tests/test_select_tests.py:54` stays true. No map
  change.
- **Workflows** (`.github/workflows/*.yml`): no `paths:` filter (`tests.yml:4` says so), no `index.html` mention.
  No change.
- No service worker (`pwa.test.mjs` asserts none), no precache list, no `CODEOWNERS`, no ESLint/Prettier config.
  `package.json` has `"type": "module"` only, so `node --check game.js` parses it as ESM.
- `404.html`, `editor.html`, `prototype/index.html`, `scripts/*.py` only link to or load `index.html`. No change.
- `tools/prepare-*.mjs` comments say "what index.html relies on". Left as is (history, true in spirit).
- `CLAUDE.md`, `SKILL.md`, `.github/copilot-instructions.md`: regenerated from the stack overlay, generic. Not edited.
- `README.md:69` describes `index.html` as "single file". One line update.
- `AGENT-NOTES.md`: a short section "Game code lives in game.js" (see below).

## Line-number references

There are ~1 900 `index.html:NNNN` references in comments, specs and plans. **No mass rewrite.** They go stale
anyway with every change. `AGENT-NOTES.md` gets one note: a reference written before the split, with a line inside
the old block, now means `game.js:(N - K)`, where `K` is the open tag's line in the split commit's parent (1097
today; the cut script prints it). Open enriched plans that cite `index.html:NNNN` (e.g. #1368) translate the same
way.

## Git history

A partial move cannot be a `git mv`. `git blame -C game.js` finds the lines in `index.html`, because both files
change in the same commit. `.git-blame-ignore-revs` does not help for a move (the lines are new in `game.js`), so
it is not used. The PR description names `git blame -C`.

## Known gotchas

- A top-level `$(` above the late `$` const hangs loading (TDZ). A new import whose name collides with a top-level
  name kills the module; all browser tests then time out at 240 s. The verbatim move adds no import and reorders
  nothing, so neither can happen. `node --check game.js` catches a duplicate declaration at parse time.
- If boot fails anyway, capture `pageerror` while waiting for the game; the server log would show only
  `index.html`, `version.js`, `i18n.js` and `game.js` fetched.

## Verifying "verbatim"

One round-trip check, run in the plan and pasted into the PR:

`old index.html == new index.html` with the one tag replaced by `<script type="module">\n` + `game.js` +
`</script>`. It compares bytes against `git show <base>:index.html`, where `<base>` is the split commit's parent.
It passes only if `game.js` is the exact block and nothing else in `index.html` changed.

## Conflict window

- Other PRs that touch the module before the split merges: rebase is not resolved by hand. Reset the two files to
  main and re-run the cut script (mechanical, seconds).
- After the split merges, open PRs that edit the old block conflict once. Their fix is the same hunk applied to
  `game.js`. Merge the split when no `ai-implement` run touching `index.html` is in flight.

## Goals

- `index.html`: no inline module; one `<script type="module" src="./game.js">` at the old place.
- `game.js`: the old block byte for byte.
- All node tests and the selected browser tests green, with no assertion changed.

## Non-goals

- Any other refactor, rename, split, `modulepreload`, header comment.
- The WebGPU page (#1376) and its importmap.
- Updating old `index.html:NNNN` references.
- A CHANGELOG entry (nothing changes for the player).

## Proposed follow-up sequence (not planned here)

Line ranges are today's `index.html` (subtract 1097 for `game.js`); they shift before each phase is enriched.

1. `refactor(debug): move window.__mm test hooks to debughooks.js` - hooks spread over `:1779-9764` (284 lines start
   `window.__mm.`). Needs an exported state object first; enrich carefully.
2. `refactor(vehicles): move the VEHICLES table and car builders to vehicles.js` - `:4057-4491`.
3. `refactor(hideout): move rings, rooms and room models to hideoutscene.js` - `hideoutBuild` `:2762`, `ROOM` and
   rooms `:4591-5265`.
4. `refactor(hud): move HUD, map, photo, video and camera path to hud.js` - `:9112-9708`.
5. `refactor(multiplayer): move lobby, pose stream, voice and flare to netgame.js` - `:7500-8540`.
6. `refactor(world): move world layout, terrain, geometry and props to worldbuild.js` - `:1511-3599`.
7. `refactor(ui): move worlds, about, settings, car select and garage dialogs to dialogs.js` - `:7297-7499`.

Each later phase shares module-scope state (`P`, `scene`, `STYLES`, `$`, `tr`) and needs an explicit import/export
surface. That is the real work of those issues, not of this one.
