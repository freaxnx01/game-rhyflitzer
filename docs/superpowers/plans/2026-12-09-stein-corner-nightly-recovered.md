# Stein south corner nightly: verify recovery and close (#1073) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show that `tests/test_underpass.py::test_stein_south_corner_has_no_wall_stub` passes on current `main`, then close #1073 as fixed by #1203 / #1225.

**Architecture:** There is no code change. The 2026-11-18 lane speed drop ran on pre-#1203 world heights that `main` no longer builds. The 2026-11-25 failure (slope assert) was fixed in the test by #1225. Since then the test has passed in the nightlies of 11-26, 12-06 and 12-07 and in PR #1506's CI. This plan re-runs it, appends the result to the spec's evidence table (the PR's only diff) and closes the issue.

**Tech Stack:** pytest + Playwright (sync API), the `server` fixture from `tests/conftest.py`, `gh`.

**Spec:** `docs/superpowers/specs/2026-12-09-stein-corner-nightly-recovered-design.md`

## Global Constraints

- No edits to `game.js`, `index.html`, `pipeline/`, `data/` or any test file. `tests/test_underpass.py` stays byte-identical.
- The only file the PR may change is `docs/superpowers/specs/2026-12-09-stein-corner-nightly-recovered-design.md`, and only by appending rows to its "Evidence" table.
- Run Playwright in the foreground with a generous timeout (stack rule). Never `run_in_background`.
- Push the branch before the slow verification run.
- No CHANGELOG entry: nothing changes for the player.

## Review Focus

- The PR must not touch the test's thresholds (`speed_drops`, the z 1215 / 1222 / 1182 bounds) or its `STEIN_CORNER` / `KAPF_KEEP` lists.
- A red run is a stop condition, not something to fix in this PR (Task 1, Step 4).

---

### Task 1: Re-run the Stein test, record it, close #1073

**Files:**
- Modify: `docs/superpowers/specs/2026-12-09-stein-corner-nightly-recovered-design.md` (append evidence rows only)

**Interfaces:**
- Consumes: `tests/test_underpass.py::test_stein_south_corner_has_no_wall_stub` (unchanged).
- Produces: nothing new.

- [ ] **Step 1: Confirm nothing has touched the cut since the spec was written**

Run: `git log --oneline d8dfa37..HEAD -- tests/test_underpass.py game.js index.html data/world_hochrhein.json data/terrain_hochrhein.mmh`
Expected: no commit that changes underpass cuts, walls or drive physics. If one did, list it in the PR body. The verification in Step 3 still decides the outcome.

- [ ] **Step 2: Create the branch and push it before verifying**

```bash
git switch -c fix/1073-stein-corner-recovered
git push -u origin fix/1073-stein-corner-recovered
```

- [ ] **Step 3: Run the test three times in the foreground**

```bash
for i in 1 2 3; do
  python -m pytest "tests/test_underpass.py::test_stein_south_corner_has_no_wall_stub" -q 2>&1 | tail -3
done
```

Expected: `1 passed` three times. Use a foreground timeout of at least 900 s (each run loads the world, ~4 min under swiftshader).

If the runner can't start the game at all (e.g. a Playwright `TimeoutError` clicking `#startbtn` before the test body runs), that is environmental, not this test. Fall back to the most recent completed nightly on `main`:

```bash
id=$(gh run list --workflow Tests --branch main --event schedule -L 5 --json databaseId,conclusion \
     -q '[.[] | select(.conclusion != "cancelled")][0].databaseId')
gh run view "$id" --log | grep -E "test_stein_south_corner_has_no_wall_stub (PASSED|FAILED)"
```

Expected: `PASSED`. Record that run instead of the local ones.

- [ ] **Step 4: Stop condition if any run FAILS**

Do not change any code or test. Post the assertion message and the printed `lane` / `tester` JSON (the test prints it with `-s`) as a comment on #1073. Leave #1073 open, and end the run with the PR in draft containing only the evidence row marked `FAILED`. A failure here is a new regression, which needs its own debugging.

- [ ] **Step 5: Append the result to the spec's Evidence table**

Add one row per verification source under the existing table in `docs/superpowers/specs/2026-12-09-stein-corner-nightly-recovered-design.md`, using the same columns. Example:

```markdown
| local ×3 (implement run) | 2026-12-YY | `<short sha>` | PASSED 3/3 | #1073 verification |
```

or, for the fallback:

```markdown
| [<run id>](https://github.com/freaxnx01/game-rhyflitzer/actions/runs/<run id>) | 2026-12-YY | `<short sha>` | PASSED | #1073 verification (nightly) |
```

- [ ] **Step 6: Commit and push**

```bash
git add docs/superpowers/specs/2026-12-09-stein-corner-nightly-recovered-design.md
git commit -m "docs(world): record Stein corner test recovery (#1073)" -m "The lane speed drop of 2026-11-18 ran on pre-#1203 heights; #1225 fixed the later slope assert. Green on main since 2026-11-26." -m "Closes #1073"
git push
```

- [ ] **Step 7: Leave a closing comment for humans**

```bash
gh issue comment 1073 --body "Verified green on current main (see the PR's evidence row). Fixed by #1203 (swissTLM3D heights replaced the cut the 2026-11-18 drive hit) and #1225 (dropped the slope assert the real cut no longer satisfies). If it goes red again, the nightly bot files a fresh report."
```

The PR's `Closes #1073` closes the issue on merge.
