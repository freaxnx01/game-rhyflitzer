# Windows desktop as GPU runners (#1566)

The maintainer's Windows 11 desktop (LAB-0006 "ENTERPRISE": Ryzen 7 5700X3D, Radeon RX 7700 XT 12 GB, 32 GB RAM) takes browser-test
shards of `tests.yml` next to the two homelab Linux runners. Native Windows services, no containers or VMs: Chrome cannot use an AMD GPU
from WSL2 or Docker Linux containers.

- **N instances** (`-Instances`, default 3, max 4): `gpu-desktop-1..N`, labels `self-hosted, gpu-browser, Windows, gpu-windows`, each a
  service of its own with its own work dir `C:\gh-runner\<i>\_work` and its own Chromium debug port `9222 + i` (`GH_CDP_PORT` in the
  instance's `.env`). The workflow's Windows step starts Chromium on that port and points `PW_CDP_ENDPOINT` at it.
  Re-running with a different `-Instances` (e.g. 3 → 4) is supported: the script stops the running services first (a job in flight is
  aborted and re-run), `sc.exe delete`s the old instance services, deletes their dirs, and re-registers with `--replace` — no remove token needed.
- Files: `install-runner.ps1` (setup, pause/resume, remove), `gpu-chrome.ps1` (start/restart Chromium, copied to `C:\gh-runner\hooks`,
  the workflow runs the checked-out copy), `job-started.ps1` (the pre-job cleanup hook).
- The hook empties the instance's work dir and stops only the `chrome.exe` or `chrome-headless-shell.exe` started with its own `--remote-debugging-port`.

## Setup

[ ] **1.** Update Windows and the Radeon driver; no pending reboot.
[ ] **2.** Clone the repo (or download `tools/windows-runner/` and `pipeline/requirements.txt` with the same relative layout) to a folder **you** own, e.g. `C:\Users\<you>\src\game-rhyflitzer`.
[ ] **3.** In GitHub: repo Settings, Actions, Runners, New self-hosted runner, Windows: copy the **registration token** (valid 1 hour; not the whole command).
[ ] **4.** Open an administrator PowerShell in `tools\windows-runner` and run `.\install-runner.ps1 -RegistrationToken <token> -Instances 3`. It takes some minutes (Python, Git, Node, Playwright and Chromium, the runner).
[ ] **5.** Check Settings, Actions, Runners: `gpu-desktop-1..3` Idle. Run a PR or `Tests` dispatched with `hosted` off; the job log of a Windows shard shows `GPU browser: http://127.0.0.1:922x`.
[ ] **6.** Before a first full run, watch one shard: Chromium must report the AMD GPU (the first test log or `chrome://gpu` via the debug port `http://127.0.0.1:9223/json/version` is not enough, open `chrome://gpu` in a headful run once). If it says SwiftShader/WARP, see "Risks".

Pause while gaming: `.\install-runner.ps1 -Pause` (stops all instances; a job in flight fails and is re-run), `-Resume` afterwards.
Remove: `.\install-runner.ps1 -Remove -RegistrationToken <REMOVAL token from the runner's remove dialog> [-DeleteUser]`. Python, Git, Node and
`C:\ms-playwright` stay; uninstall them in Settings if unwanted. Without a token, remove the runners in the GitHub UI and run the script's
`-Remove` with a dummy token only to delete the services and folders, or `sc.exe delete` the `actions.runner.*` services and delete `C:\gh-runner`.

Pinned versions (runner, Python 3.12.10, Git, Node 24, SHA-256 each) are at the top of `install-runner.ps1`; Playwright must stay equal to
`PLAYWRIGHT_VERSION` in `tests.yml`. After a bump, re-run the install script (it re-registers with `--replace`; it needs a new token).

## Security model

- Only same-repo branches reach self-hosted runners: `tests.yml` sends fork PRs to `ubuntu-latest`. Keep it so; never let the runners take
  a fork PR or another repo.
- The jobs run as the local standard user `ghrunner` (random password, set by the script, not printed, held only by the services; no
  admin rights). Windows' default ACLs on `C:\Users` give a standard user no access to another user's profile
  (`C:\Users\<you>`): the folder is readable only by that user, SYSTEM and the administrators. So a job cannot read your documents, browser
  profiles or saved logins. Keep your own account a standard-ACL account and never add `ghrunner` to Administrators or share folders with
  "Everyone"/"Users" write access. The same holds for drives other than C: where you have granted `Users`: check them.
- `C:\gh-runner` holds the runner credentials: inheritance is removed, only SYSTEM, Administrators and `ghrunner` can read it. The hook
  directory is read-only for `ghrunner`, as is `C:\ms-playwright`. A job can still alter its own runner instance (that is inherent to a
  self-hosted runner and the reason for the same-repo rule).
- Chromium listens on `127.0.0.1` only. The jobs still reach your LAN, unlike the homelab runners (`lan-block.sh`). Recommended, not in the
  script: a Windows Firewall outbound block rule for user `ghrunner` towards the private ranges. In the Windows Firewall a block always wins
  over an allow, but no DNS exception is needed: DNS queries go through the DNS Client service (Dnscache, as NetworkService), not as
  `ghrunner`. The rule as set up on ENTERPRISE (`<SID of ghrunner>` from `(Get-LocalUser ghrunner).SID`):

  ```powershell
  New-NetFirewallRule -Name ghrunner-block-lan-out -Direction Outbound -Action Block -Profile Any `
    -LocalUser "D:(A;;CC;;;<SID of ghrunner>)" -RemoteAddress 10.0.0.0/8,172.16.0.0/12,192.168.0.0/16,fc00::/7,fe80::/10
  ```

## Shared GPU and memory

All instances use the one RX 7700 XT and the 8 cores. fps-sensitive tests (timing, frame counts, camera tweens) run slower or flakier the more
instances render at the same time, and a game you play is competing too. Start with 3, and watch the failing shards: drop to 2 if frame-timing
tests turn red only on Windows. A Chromium takes about 2 to 4.5 GB at peak on the OSM tests, so 3 instances plus Windows fit in 32 GB, 4 are the
limit. `--js-flags=--max-old-space-size` is not set; add it to `gpu-chrome.ps1` only if memory runs out.

## Risks to check on the first runs

- **Session 0:** services run without a desktop session. Headless Chromium with `--use-angle=d3d11` normally gets the hardware GPU there; if
  `chrome://gpu` shows a software renderer, give the runner an interactive session instead (auto-logon `ghrunner` and run each instance with
  `run.cmd`), which the script does not do.
- Tests with GPU/OS-specific numbers (pixel or timing thresholds) may differ on Windows; see the issue for the list.
- Shard timing: `tests/shard_durations.json` and `SHARD_TARGET_MIN` are measured on the Linux runners; a faster desktop simply takes more
  shards, nothing to change. Raise `MAX_SHARDS_GPU` only if the shards get too long with five runners.
