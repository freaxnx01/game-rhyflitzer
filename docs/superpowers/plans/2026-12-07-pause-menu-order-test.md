# Pause-menu order test catch-up (#1088): implementation plan

**Goal:** turn `tests/test_about.py::test_pause_menu_opens_about_and_back_returns_to_the_pause_menu` green by updating
its expected pause-button order to the current markup (`index.html:1073-1090`).

**Architecture:** this is a change to test data only. No production code changes.

**Spec:** `docs/superpowers/specs/2026-12-07-pause-menu-order-test-design.md`

## Global constraints

- Edit only `tests/test_about.py`. Do not touch `index.html`, `tests/test_pause.py` or `tests/test_tutorial.py`.
- Playwright tests are slow. Run them in the **foreground** under a memory cap:
  `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 python3 -m pytest ...`.
  Never run them in the background.
- Commit and push the branch before running verification.
- Commit type is `test(about): ...` with `Closes #1088`. No CHANGELOG entry, because players see no change.

## Task 1: Update the expected order

**Files:** modify `tests/test_about.py` (the `assert order == [...]` line, currently line 152).

- [ ] **Step 1: Confirm it is red.**
  `python3 -m pytest -q tests/test_about.py::test_pause_menu_opens_about_and_back_returns_to_the_pause_menu`
  Expected: `FAILED`, `At index 7 diff: 'pauselobby' != 'pausemenu'`.

- [ ] **Step 2: Replace the assertion line** with exactly:

```python
    assert order == ["pauseresume", "pausevehicle", "pausestyle", "pausetimetable", "pauseabout", "pausesettings", "pauserestart", "pauselobby", "pausemenu", "pausereload", "pausetutorial", "pausetour"], order   # every button in the markup, Settings after About (#842); hidden ones the mode never shows included: Change mode (#1110), Reload (#1076, installed app only), End tour (#582)
```

  Leave the other three assertions (`opened`, `after`, `errors`) as they are.

- [ ] **Step 3: Commit and push.**
  `git commit -am "test(about): pause-menu order includes lobby, reload and tour buttons" -m "Closes #1088"` and push the branch.

- [ ] **Step 4: Verify.** Run in the foreground, capped:
  `python3 -m pytest -q tests/test_about.py`. Expected: all pass. If the `opened` or `after` assertion now fails, that is a
  separate bug that was hidden behind this one. Report it, and do not edit the test to make it pass.
