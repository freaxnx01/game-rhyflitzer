# #1040 — test_about_tabs footer test: same CDP driver crash as #977

## Problem

`tests/test_about_tabs.py::test_footer_and_tabs_stay_in_view_on_every_tab_desktop_and_phone` went red
on the nightly of 2026-11-17 (run 44068977299, shard `browser (2)`, runner `gpu-odroid-1794917549`)
and green again the next day (run 44285162957). The Python side reports
`Exception: BrowserType.connect_over_cdp: Connection closed while reading from the driver` from
`boot()` (`tests/test_about_tabs.py:11`) via `remote_launch` (`tests/gpu_browser.py:90`).

## Root cause (measured from the CI log)

The failing run's log prints, right after the test summary, the exact stack #977 already diagnosed:

```
"url": "chrome-extension://nkeimhogjdpnpccoofpliimaahmaaome/thunk.js",
    at _CRBrowser._onAttachedToTarget (.../playwright/driver/package/lib/coreBundle.js:38427:9)
Node.js v24.21.0
```

Chromium's built-in component extension runs a service worker without a `browserContextId`;
Playwright's driver asserts on it during `connect_over_cdp` and the node driver exits. The CI GPU
browser (`gpu-chrome.sh` in `.github/workflows/tests.yml:249-261`) is started without
`--disable-extensions --disable-component-extensions-with-background-pages`, which Playwright's own
`launch()` always passes. Whether the worker is alive at connect time is timing, hence the flake.
This test is exposed because it connects twice (one `boot()` per viewport, `tests/test_about_tabs.py:99-100`).

Nothing in `test_about_tabs.py` or the About dialog is wrong.

## Design

No change of its own. The fix is #977's spec
(`docs/superpowers/specs/2026-12-07-cdp-extension-worker-crash-design.md`): add the two flags to
`gpu-chrome.sh` and guard them with a pure regression test in `tests/test_gpu_browser.py`.

Doing it here as well would duplicate #977 and collide with it on `.github/workflows/tests.yml`.
#977 is `parked` (2026-12-08) because the pipeline's auto-merge cannot merge changes under `.github/`;
it waits for a daytime `/parked unpark 977` + `/gh:implement` and a hand merge.

Rejected: a test-side retry in `remote_launch` on a plain `Exception`. #977's spec already rejects
it — it would hide driver crashes, and a dead driver cannot be reused inside the same
`sync_playwright()` block.

## Acceptance criteria

- #977 is implemented and merged (flags on the `gpu-chrome.sh` command line, regression test in
  `tests/test_gpu_browser.py`).
- `tests/test_about_tabs.py` and `tests/gpu_browser.py` are unchanged by this issue.
- No `chrome-extension://…/thunk.js` driver assert in the nightlies after #977 lands; this issue is
  closed by the nightly bot on green or by a human as a duplicate of #977 (not by an implement run).

## Out of scope

- Any edit to `.github/workflows/tests.yml` under this issue number.
- Sibling nightly issues with the same exception text (#1138, #1143, #1294) — likely the same cause,
  not measured here.
