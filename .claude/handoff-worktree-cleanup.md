## Resume: gh-token skill — waiting for the user's first test result

**Artifacts** (agent-workflow, branch `docs/gh-token-skill-spec`, worktree
`~/repos/github/freaxnx01/public/agent-workflow/.worktrees/gh-token`, PR freaxnx01/agent-workflow#989, open, not merged):
- Spec: `docs/superpowers/specs/2026-12-21-gh-token-skill-design.md`
- Plan: `docs/superpowers/plans/2026-12-21-gh-token-skill.md` (all 3 tasks + review fixes done, last commit 5a991f6; run-all 85/85, gh-token-store 43/43)

**State:** The user got `gh-token.zip` (built with `just skill-zip gh-token`), uploads it in the Claude desktop app and runs, in the app with the Chrome extension:
`/gh-token neu name="rhyflitzer nightly dispatch" owner=freaxnx01 repo=freaxnx01/game-rhyflitzer rechte="Actions: RW" laufzeit=2027-12-22 passbolt="GitHub PAT rhyflitzer nightly dispatch"`
This time the store helper is skipped; the user pastes into Passbolt by hand, then puts the token into `/etc/gh-runner/dispatch-pat` on CT 142 themself.

**Next step:** Wait for the user's test report (form filled correctly? "masked N" > 0? token in clipboard?). Fix the skill on the PR branch from what they report, rebuild the zip. Merge PR #989 only after the user says so. After "Token liegt": install the nightly timer on CT 142 (`gh-runner-gpu-dispatch.timer`, enable --now) only once the user names that service and operation.

**Also open (from the user, verbatim):** "Link zur neuen Welt geben, wenn fertig."

Rules: never read/type/store a token; gh via `direnv exec ~/repos/github/freaxnx01/public gh …`; for any implementation use `superpowers:subagent-driven-development`.
