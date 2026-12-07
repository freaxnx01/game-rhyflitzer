# test_about.py pause-menu order: catch up with the markup (#1088)

## Intent

`tests/test_about.py::test_pause_menu_opens_about_and_back_returns_to_the_pause_menu` is red on `main`. Its first
assertion pins the order of **every** button in `#pause .col` ("hidden ones the mode never shows included",
`tests/test_about.py:152`). Three features added pause buttons without updating that list. The fix brings the expected
list up to date. The game itself does not change.

## Evidence (reproduced 2026-12-07 on `main` @ 8fa7015)

```
E   At index 7 diff: 'pauselobby' != 'pausemenu'
tests/test_about.py:152: AssertionError
```

When the issue was filed, the first difference was at index 8 (`pausereload`). `pauselobby` landed after that and moved
it to index 7. The markup is in `index.html:1073-1090`:

| # | id | added by |
|---|---|---|
| 0-6 | pauseresume, pausevehicle, pausestyle, pausetimetable, pauseabout, pausesettings, pauserestart | (already in the list) |
| 7 | pauselobby | #1110 (`961f98c`), "the host's change-mode button, only in a shared drive" |
| 8 | pausemenu | (already in the list) |
| 9 | pausereload | #1076 (`678893c`); the spec puts it right after Main menu (`docs/superpowers/specs/2026-11-18-pwa-installable-design.md:96`) |
| 10 | pausetutorial | (already in the list) |
| 11 | pausetour | #582 (`1ae5c3e`), "End tour", hidden |

Every position matches what its feature's spec or markup comment intended, so the markup is right and the test is stale.

## Approaches

1. **Update the literal list to the 12 ids (chosen).** This keeps the test doing its job: it pins the order, so any
   future reorder or new button has to be acknowledged on purpose.
2. Make the test read the order from `index.html`. Rejected: it would compare the markup with itself, so the test could
   never fail.
3. Assert only the visible buttons. Rejected: the test's comment says on purpose that hidden buttons are included.

## Scope

- In: the expected list in `tests/test_about.py:152`, plus its trailing comment so it names the new buttons.
- Out: `tests/test_pause.py:137` and `tests/test_tutorial.py:180`. They check the **keyboard focus ring**
  (`PAUSE_BUTTONS`), not the markup, and Reload stays outside the ring on purpose (#1076 spec, A5). No `index.html`
  changes. No CHANGELOG entry, because players see no change (`test:` commit).

## Acceptance

- The test passes on the branch, and its other three assertions (`opened`, `after`, `errors`) are unchanged.
- The rest of `tests/test_about.py` still passes.
