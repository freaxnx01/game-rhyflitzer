# GPU browser: health check and agent notes (#304)

Size: a small change. Written in quick mode (`/enrich --quick --headless`), so every call below is the
agent's, not the maintainer's.

## Intent

#304 asked for an always-on Playwright browser with a real GPU in the homelab, a health check, a documented
endpoint and an automatic fallback to the local browser. By 2026-12-06 most of it exists:

- The host is built: an unprivileged LXC on cirrus-pve (Vega 11), full Chromium as a systemd service, a CDP
  relay that only accepts agent-dev (issue comment of 2026-10-14). Runbook and endpoint are in the homelab vault
  (`Services/gpu-browser`).
- The repo side is merged: `PW_CDP_ENDPOINT` opt-in in `tests/conftest.py:34-41`, helpers in
  `tests/gpu_browser.py` (reachability probe on `/json/version`, LAN bind, recover/restart on a dead browser,
  #746), used by `scripts/shots.py`, `scripts/patrol.py`, `scripts/campath_video.py`.
- The fallback works: unset or unreachable means a warning and the local browser (`gpu_browser.resolve_endpoint`).

What is still missing in the repo:

1. **A health check a human or agent can run in one line.** Today "is the GPU browser up, and is it really on the
   GPU?" means running a test and reading the pytest header, or opening `/json/version` by hand. Reachable is not
   enough: a Chromium that fell back to SwiftShader on the host (lost render node, GPU blocklist) answers
   `/json/version` just the same, and every run silently goes slow again.
2. **Documentation for agents.** `AGENT-NOTES.md` says nothing about the GPU browser; the only mentions are the
   README gallery paragraph, `.claude/commands/patrol.md` and the glossary.

## Goals

- `python3 scripts/gpu_browser_check.py` reports: endpoint (or off), reachable or not, browser version, WebGL
  renderer string, and a verdict `gpu` / `software` / `unreachable` / `off`. Exit code 0 only for `gpu`.
- The pure parts (renderer classification, verdict, report text) are unit-tested without a browser.
- `AGENT-NOTES.md` gets a "GPU browser" section: what it is, how to opt in, the health check, the fallback,
  `PW_CDP_RESTART`, the CI case, and where the endpoint lives.

## Non-goals

- No change to the host (CT 141, systemd units, socat relay): it lives in the homelab, not in this repo.
- No change to `tests/conftest.py` or to how tests pick the browser.
- No WSL fallback (see Approaches).
- No benchmarks. The still-unmeasured items from the 2026-10-14 comment (full suite on the GPU browser, two
  sessions sharing it) need the homelab; a GitHub runner cannot reach it. They stay with the maintainer.
- Real phone numbers stay with #323.

## Anti-goals

- The check must never start a local browser or report the local SwiftShader as the result: it measures the
  remote browser only.
- No endpoint address, token or vault content committed to the repo beyond what is already public
  (`.claude/commands/patrol.md` already names the LAN address); the notes point to the vault.

## Approaches

1. **CLI script `scripts/gpu_browser_check.py` (picked).** Reuses `tests/gpu_browser.py` for the endpoint and the
   probe, reads `/json/version`, connects over CDP once and reads `UNMASKED_RENDERER_WEBGL` on an `about:blank`
   page (the same extension `tests/test_hideout.py:732-734` already reads). Same shape as `scripts/patrol.py`:
   pure functions tested in `tests/test_gpu_browser_check.py`, one thin `main`.
2. **A pytest-only check** (extend the `GPU browser: …` header with the renderer). Rejected: it needs a pytest run
   to answer a yes/no question, and changes `conftest.py`, which reruns the whole suite on CI (`conftest.py` is
   tooling).
3. **Docs only.** Rejected: does not catch the "reachable but software" case, which is the failure that costs
   the most time unnoticed.

The WSL2 fallback from the original issue text is dropped: the automatic local fallback already covers "GPU
browser down", and a desktop that is only on sometimes is not something agents can rely on.

## Design

- `software` = the renderer string contains `SwiftShader`, `llvmpipe`, `softpipe` or `Software` (case-insensitive),
  or WebGL is not available at all (`None`). Anything else is `gpu`.
- Order: endpoint off → `off` (exit 3); not reachable → `unreachable` (exit 2); renderer software → `software`
  (exit 1); else `gpu` (exit 0). A CDP connect error after a positive probe counts as `unreachable` and its text
  goes into the report.
- `--json` prints the same fields as one JSON object for scripts; default is a few human-readable lines.
- The CDP connection is closed with `browser.close()` on a connected browser only after the page is closed;
  over CDP that disconnects, it does not kill the remote Chromium (the context it opened is closed first).

## Left to the builder

- Exact wording of the report lines and of the AGENT-NOTES section.
- Timeouts (keep them short: 3 s probe like `gpu_browser.reachable`, 30 s connect like `CONNECT_TIMEOUT_MS`).
