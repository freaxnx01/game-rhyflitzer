# Attract mode and Sisseln info boards: status 2026-12-19

Operator session (worktree `.worktrees/sisseln`). This is the state to resume from cold.

## Done

| Issue | PR | What |
|---|---|---|
| #2071 | PR#2128 (merged 2026-12-19 00:26) | Attract mode: game stills while the world loads, then a live tour of 8 scripted scenes behind the main menu. Spec `docs/superpowers/specs/2026-12-15-attract-mode-design.md`, plan `docs/superpowers/plans/2026-12-15-attract-mode.md` |
| #2126 docs | PR#2235 (merged) | Spec `docs/superpowers/specs/2026-12-18-sisseln-info-board-steles-design.md`, plan `docs/superpowers/plans/2026-12-18-sisseln-info-board-steles.md` |
| — | PR#2125, PR#2127 | Sissler Poscht facts (`docs/ai-notes/2026-12-15-sissler-poscht-history.md`), reference frames of the real boards (`docs/ai-notes/feedback/2026-12-15-info-boards/`) |

Filed this round:
- #2101 unpaved 1952 roads
- #2102 border hut at the Hardwald
- #2103 history texts at 1952 places
- #2113 Zeitreise group shifts the menu (since fixed on main)
- #2126 info boards as the real steles
- #2129 controllable display via an in-game computer (needs the maintainer's decisions; after #2126)

Comments went to #1058 (menu redesign, next after #2071) and #2130 (Ente see-through, double chevron).

## In flight

- **#2126** was dispatched with `agent:claude` and `model:opus`. The run finished with `ai:done` but carries
  `ai:review-failed`; draft **PR#2237** is open.
  - Next: check PR#2237 against the plan's 6 tasks and the AC, and find out why the review failed (log, labels).
  - Then fix it, locally with a Sonnet subagent or through the pipeline, and visually check it on the GPU browser
    against the reference frames.
  - Merging needs a fresh OK from the user.
- Measured board positions (game x / z): east 2058.1 / −310.6 (4 m off before), west 1343.0 / −146.6 (24 m off before).
  They are also in the #2126 comment.

## Lessons from this round

- **Pipeline turn cap:** the #2071 Opus run hit 161/160 turns, but had pushed tasks 1, 3, 4 and 5. Check the PR before
  re-dispatching.
- **Stills** were taken locally on the GPU browser by a Fable subagent; SwiftShader on the runner is too slow for that.
- **Fingerprint gate:** transient groups (tour vehicles) must be skipped in `geometryDigest`, like `POSTAUTO.group`.
- **Visible-element tests:** many page tests wait for `#mmhstatus` to be visible; do not fold it away.
- **Focus race:** `renderModeButtons` re-focused the start button on every loaded model. It now refocuses only when the
  buttons come free (`MODES_BLOCKED`).
- **Stale CI:** a PR that conflicts with main gets no CI. Merge main in and push again.
- **Git push** goes through `gh auth git-credential`. Without direnv that uses the forbidden OAuth login, so always
  push with `direnv exec /home/freax/repos/github/freaxnx01/public git push …`.
- **Sonnet subagents** hit the spend limit on 2026-12-16. If that happens, save the work as a WIP commit and finish it
  inline.
