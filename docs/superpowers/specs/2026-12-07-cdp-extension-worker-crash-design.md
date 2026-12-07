# #977 — CI GPU Chromium: no component-extension service worker for the CDP connect

## Problem

`test_world.py::test_expired_link_offers_build_again` flips red/green on the nightly. Every red run
has the same signature: the test's **second** `boot()` (`tests/test_world.py:169`) calls
`connect_over_cdp`, and the Python side reports
`Exception: BrowserType.connect_over_cdp: Connection closed while reading from the driver`.

## Root cause (measured from the CI logs)

The node driver does not die of memory. It dies on an assertion. Same stack in all four red runs
checked (43579232149 / 11-14 odroid, 43844389026 / 11-16 cirrus, 44285162957 / 11-18 cirrus,
45604969503 / 11-25 odroid), printed right after the test summary:

```
Error: targetInfo: {
  "type": "service_worker",
  "url": "chrome-extension://nkeimhogjdpnpccoofpliimaahmaaome/thunk.js",
  "attached": true, ...
}
    at assert (.../playwright/driver/package/lib/coreBundle.js:838:11)
    at _CRBrowser._onAttachedToTarget (.../coreBundle.js:38427:9)
Node.js v24.21.0
```

`_CRBrowser._onAttachedToTarget` asserts `targetInfo.browserContextId`
(`playwright/driver/package/lib/server/chromium/crBrowser.js:146`). The service worker of
Chromium's built-in component extension (`nkeimhogjdpnpccoofpliimaahmaaome`, `thunk.js`) has no
browser context, so the assert throws and the whole driver process exits. Whether the worker is
alive at connect time is timing, hence the flake. The second connect in one test is the most exposed
moment (the first session's page has just woken the extension).

Playwright never hits this with its own `launch()`: its default switches include
`--disable-component-extensions-with-background-pages` and `--disable-extensions`
(`chromiumSwitches.js:30,32`). The CI GPU browser is started by hand in
`.github/workflows/tests.yml:191-197` (`gpu-chrome.sh`) without either flag.

The same mechanism explains `test_start_screen::test_phone_layout_and_screenshots` on 2026-11-12
(earlier triage comment): any test that connects can be hit; this one connects twice.

## Design

Add `--disable-extensions --disable-component-extensions-with-background-pages` to the Chromium
command line in `gpu-chrome.sh` (`.github/workflows/tests.yml:194-195`). The `#746` restart path runs
the same script, so restarted browsers get the flags too.

Guard it with a pure regression test in `tests/test_gpu_browser.py` that reads
`.github/workflows/tests.yml`, cuts out the `gpu-chrome.sh` heredoc and asserts both flags are on
its command line. No browser, so it runs everywhere (the file's own docstring: "No browser is
started here").

Not changed: `tests/test_world.py` (the test is right), `remote_launch` in `tests/gpu_browser.py`
(retrying on a plain `Exception` would hide driver crashes, and a dead driver cannot be reused
inside the same `sync_playwright()` block anyway, per the 11-15 triage).

## Acceptance criteria

- `gpu-chrome.sh` in `.github/workflows/tests.yml` starts Chromium with
  `--disable-extensions` and `--disable-component-extensions-with-background-pages`.
- `tests/test_gpu_browser.py::test_ci_gpu_chrome_disables_component_extensions` exists, fails
  without the flags and passes with them.
- `python -m pytest tests/test_gpu_browser.py tests/test_select_tests.py` passes.
- `tests/test_world.py` and `tests/gpu_browser.py` are unchanged.
- No `chrome-extension://…/thunk.js` driver assert in the next nightlies; the issue is closed by
  the nightly bot on green (do not hand-close).

## Out of scope

- The CT 141 GPU browser (`gpu-chrome` systemd unit, outside this repo) — same flags would help
  local runs; noted for the owner.
- Upgrading Playwright.
