# Agent notes

Project-specific context that does not belong in the regenerated `CLAUDE.md`.

## Multiplayer uses an own signaling relay (exception to the stack rule)

The browser-game stack overlay says "no signaling server". **This repo is the
exception**: multiplayer room codes (`RHY-4827`) go through our own small WebSocket
relay on VPS-DE, see [`docs/adr/0001-own-signaling-relay.md`](docs/adr/0001-own-signaling-relay.md)
and the wire contract [`docs/relay-protocol.md`](docs/relay-protocol.md) (#1198).

- Do not remove the relay or `relayclient.js` to "fix" the stack rule.
- Do not replace it with PeerJS, Firebase or any third-party signaling.
- Keep the manual code exchange ("Ohne Server verbinden") visible and working.
- Treat everything the relay delivers as untrusted: it goes through `decodeCode`.
- The relay's code lives in its own repo, not here.

## Game code lives in game.js (#631)

`index.html` is markup, the importmap and one `<script type="module" src="./game.js">`. The game code that used to
be the inline module is in `game.js`, byte for byte (phase 1 of #631). Edit game code there, not in `index.html`.

- An `index.html:N` reference in a comment, spec or plan written before the split, with `N` > K, means
  `game.js:(N - K)`, K = 1102 (index.html as of de447cdd). Old references are not rewritten.
- `git blame -C game.js` follows the lines back into `index.html`.
- Tests that grep the game's text read `tests/source.mjs` (`PAGE_SOURCE`) or both files, never `index.html` alone.

## CI runners (#1566)

Browser tests (`tests.yml`, job `browser`) run on self-hosted GPU runners, PRs from forks on GitHub-hosted runners (SwiftShader).

- **Linux GPU pool** (labels `self-hosted, gpu-browser, Linux`): gpu-cirrus, gpu-odroid, gpu-futro. This is the pool `tests.yml` uses. gpu-futro is the slowest: a PR shard there can hit the 45 min job limit and ends `cancelled`, which is a runner limit, not a test failure.
- **Windows GPU runners** (labels `self-hosted, Windows, gpu-windows`): gpu-desktop-1..3, three instances on one desktop, each with its own Chromium over CDP (ports 9223..9225, `tools/windows-runner/`). They are **not** in the pool: they carry no `gpu-browser` label, and `tests.yml` asks for `Linux`. A test run on 2026-12-08 (run 48160441836) had 22 tests red only on Windows, listed in #1566.
- A test red only on one runner or OS is a runner/GPU finding for #1566, not a game bug. Compare with a Linux run before fixing game code.
- The Pipeline's App token cannot push `.github/workflows/` changes; such edits go through a PR from a person.
- When the pool changes, update the `GPU_RUNNERS` / `MAX_SHARDS_GPU` reasoning in `tests.yml` (#1236) and this section.

## Hardware-bound Zürich PoC checks are local only (#1551)

The Zürich PoC's fps checks (`test_fps_limmatquai_holds`, `test_fallback_buildings_distance_1km_keeps_fps`) and every WebGPU-backend test in `tests/test_poc_webgpu_zuerich*.py` depend on the GPU browser's hardware (a real WebGPU adapter, the Vega 11 the fps baseline was measured on), not on the code. They run only with **`PW_GPU_LOCAL_CHECKS=1`**, which is exported by the local direnv (`public/.envrc`) and not set on the CI runners, so the CI GPU pool skips them with a reason naming the variable. Run them by hand on the GPU browser before a change to the Zürich renderer or streamer lands.

`test_teleport_zoo_then_altstetten` is `xfail(strict=False)` until #1748 (GC pauses after a teleport): XFAIL or XPASS are both fine, its assertions are unchanged.
