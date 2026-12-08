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
