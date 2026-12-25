# Nightly full suite on time (#1565)

GitHub starts the `schedule` cron of `tests.yml` hours late. A homelab systemd timer dispatches the same run at 02:30
Europe/Zurich; the cron stays as the fallback.

- **Workflow side (this repo):** the `guard` job ends a scheduled run at once (green, note in the step summary) when it starts
  after 06:00 Europe/Zurich or when a dispatched full run ("Tests (full run)", `all=true`) already ran since 00:00 that day.
  A dispatched full run on `main` files the red tests like the cron run did.
- **Timer side (not in this repo):** `mydocker-compose`, `services/gh-runner-gpu/` (`dispatch-nightly.sh`,
  `gh-runner-gpu-dispatch.{service,timer}`, README section "Nightly dispatch"). It runs on the cirrus runner CT (142), host side,
  with a separate fine-grained token: `game-rhyflitzer` only, Actions: Read and write. The runner PAT (Administration RW)
  cannot dispatch workflows and is not reused.

Deploy:

1. Create the token in GitHub (Settings, Developer settings, Fine-grained tokens): only `freaxnx01/game-rhyflitzer`, permission Actions: Read and write, expiry 1 year; store it in Passbolt.
2. On CT 142: `install -m 600 /dev/null /etc/gh-runner/dispatch-pat`, then put the token in it.
3. `install -m 755 dispatch-nightly.sh /usr/local/lib/gh-runner/`; copy the `.service` and `.timer` to `/etc/systemd/system/`.
4. `systemctl daemon-reload && systemctl enable --now gh-runner-gpu-dispatch.timer`; check `systemctl list-timers gh-runner-gpu-dispatch.timer`.

## Nightly patrol (#2645)

`patrol.yml` patrols the Zürich PoC and Rhyflitzer (Hochrhein) once per night and reports to the anomaly service. It is
dispatched the same way, **after** the test run: the guard waits up to 150 min for an active "Tests (full run)", so the
two never fight over the GPU runners, and the cron (`30 4 * * *` UTC) is only the fallback (ended after 09:00 Zurich time
or after the timer's run). Only a dispatch with `nightly=true` counts as the night's run; a manual one does not.

- **Timer side (not in this repo):** a second timer next to `gh-runner-gpu-dispatch.timer` on CT 142, 05:30 Europe/Zurich,
  running the same token's `gh workflow run patrol.yml --repo freaxnx01/game-rhyflitzer --ref main -f nightly=true -f game=both`
  (`OnCalendar=*-*-* 05:30:00`, `Persistent=false`, timezone Europe/Zurich as the tests' timer).
- **Pool:** the Windows desktop (`gpu-windows`) by default; `pool=linux|any` per dispatch. The runner must reach
  `https://anomaly.home.freaxnx01.ch`; `tests.yml` and `tools/windows-runner/README.md` say the Linux homelab runners
  cannot reach the LAN and the Windows runners may have a firewall rule that blocks it. Open the service's address only
  on the pool that runs the patrol, otherwise the patrol runs green but reports nothing (the job summary then says
  "could not be read").
- **Receiver origin:** the page is served from `http://127.0.0.1:<port>` (the browser is local to the runner), which the
  receiver always allows. A runner with a remote `PW_CDP_ENDPOINT` would serve from its LAN address: then add
  `http://<that address>:*` to `ANOMALY_ORIGINS` on the receiver.
