#!/usr/bin/env python3
"""#2645: start the nightly patrol (.github/workflows/patrol.yml), wait for its end and push the result to ntfy.

Runs on agent-dev from rhyflitzer-patrol.timer (docs/ci/nightly-timer.md). Every ending sends one push: finished, failed,
not started, or still running after the time limit. Secrets are read at runtime and never printed.

    nightly_patrol.py                              the night's run, both games
    nightly_patrol.py -f nightly=false -f budget=5 a short trial; -f goes to `gh workflow run`
"""
import base64
import json
import subprocess
import sys
import tempfile
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib import request as urlrequest

REPO = "freaxnx01/game-rhyflitzer"
GH = ["direnv", "exec", str(Path.home() / "repos/github/freaxnx01/public"), "gh"]
SERVICE = "http://127.0.0.1:8788"
SERVICE_ENV = Path.home() / "services/anomaly-receiver/.env"
NTFY = "https://ntfy.home.freaxnx01.ch/"
NTFY_TOPIC = "pipeline-alerts"
NTFY_LOGIN_ID = "7de6b059-0ea2-4748-a352-8d1be5e58dbc"   # Passbolt: "ntfy – pipeline user login"
GAMES = {"zuerich": "Zürich", "hochrhein": "Hochrhein"}
LIMIT_S = 4.5 * 3600     # the guard waits up to 150 min for the full test run, then 45 min per game
POLL_S = 60


def gh(*args):
    done = subprocess.run([*GH, *args], capture_output=True, text=True, timeout=180, cwd=Path.home())
    if done.returncode:
        raise RuntimeError(done.stderr.strip().splitlines()[-1] if done.stderr.strip() else f"gh exit {done.returncode}")
    return done.stdout


def fingerprints(game):
    """The anomaly service's fingerprints for `game`, or None when it cannot be read."""
    try:
        env = dict(line.split("=", 1) for line in SERVICE_ENV.read_text().splitlines() if "=" in line and not line.startswith("#"))
        ask = urlrequest.Request(f"{SERVICE}/reports?game={game}", headers={"Authorization": f"Bearer {env['ANOMALY_TOKEN'].strip()}"})
        with urlrequest.urlopen(ask, timeout=15) as answer:
            return {record["fingerprint"] for record in json.load(answer)}
    except (OSError, ValueError, KeyError, TypeError):
        return None


def ntfy_login():
    """The Authorization header of the ntfy user `pipeline`, from Passbolt."""
    entry = json.loads(subprocess.run(["passbolt", "get", "resource", "--id", NTFY_LOGIN_ID, "--json"],
                                      capture_output=True, text=True, timeout=60, check=True).stdout)
    return "Basic " + base64.b64encode(f"{entry['username']}:{entry['password']}".encode("utf-8")).decode("ascii")


def push(title, text, priority, tags, link=None):
    """Send one push, trying three times; the last error is raised, so systemd marks the run as failed."""
    body = {"topic": NTFY_TOPIC, "title": title, "message": text, "priority": priority, "tags": tags}
    if link:
        body["click"] = link
    for left in (2, 1, 0):
        try:
            ask = urlrequest.Request(NTFY, data=json.dumps(body).encode("utf-8"), headers={"Authorization": ntfy_login()})
            with urlrequest.urlopen(ask, timeout=20) as answer:
                print(f"Pushed to ntfy (HTTP {answer.status}): {title}")
                return
        except (OSError, ValueError, subprocess.SubprocessError) as error:
            print(f"The push failed, {left} tries left: {type(error).__name__} {getattr(error, 'code', '')}")
            if not left:
                raise
            time.sleep(30)


def start(extra):
    """Dispatch the workflow and return the new run's id."""
    since = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    fields = {"nightly": "true", "game": "both", **dict(pair.split("=", 1) for pair in extra)}
    gh("workflow", "run", "patrol.yml", "-R", REPO, "--ref", "main", *(part for k, v in fields.items() for part in ("-f", f"{k}={v}")))
    for _ in range(20):
        time.sleep(6)
        runs = json.loads(gh("run", "list", "-R", REPO, "--workflow", "patrol.yml", "--event", "workflow_dispatch",
                             "--limit", "5", "--json", "databaseId,createdAt"))
        fresh = [run["databaseId"] for run in runs if run["createdAt"] >= since]
        if fresh:
            return min(fresh)
    raise RuntimeError("GitHub accepted the start but lists no new run")


def wait(run_id):
    """The finished run's jobs, or None at the time limit. A failed poll is tried again."""
    end = time.monotonic() + LIMIT_S
    while time.monotonic() < end:
        time.sleep(POLL_S)
        try:
            run = json.loads(gh("run", "view", str(run_id), "-R", REPO, "--json", "status,jobs"))
        except (RuntimeError, ValueError, subprocess.TimeoutExpired) as error:
            print(f"Could not read the run, trying again: {error}")
            continue
        if run["status"] == "completed":
            return run["jobs"]
    return None


def summary_of(run_id, game):
    """patrol_shots.py's summary.json from the run's artifact, or {} when there is none."""
    with tempfile.TemporaryDirectory() as folder:
        try:
            gh("run", "download", str(run_id), "-R", REPO, "-n", f"patrol-{game}", "-D", folder)
        except (RuntimeError, subprocess.TimeoutExpired) as error:
            print(f"No artifact for {game}: {error}")
            return {}
        found = next(Path(folder).rglob("summary.json"), None)
        return json.loads(found.read_text(encoding="utf-8")) if found else {}


def game_line(game, conclusion, summary, before, after):
    """One line of the push for one game, and whether the game is fine."""
    name = GAMES[game]
    if conclusion != "success" or not summary:
        return f"{name}: fehlgeschlagen ({conclusion or 'kein Ergebnis'})", False
    # Zürich drives the same route once per facade mode: the fullest mode counts, not the sum of all three
    total = max(sum((record.get("counts") or {}).values()) for record in summary.values())
    new = "neue unbekannt, Anomalie-Dienst nicht lesbar" if before is None or after is None else f"{len(after - before)} neue"
    short = "" if all(record.get("completed") for record in summary.values()) else ", Strecke nicht ganz abgefahren"
    return f"{name}: {new} ({total} Funde auf der Strecke{short})", before is not None and after is not None


def report(run_id, jobs, before, games):
    lines, fine, new = [], True, 0
    for game in games:
        conclusion = next((job["conclusion"] for job in jobs if job["name"] == f"patrol ({game})"), None)
        after = fingerprints(game)
        line, ok = game_line(game, conclusion, summary_of(run_id, game), before[game], after)
        lines.append(line)
        fine = fine and ok
        new += len(after - before[game]) if ok else 0
    text = "\n".join(lines)
    if not fine:
        return "Patrouille: Problem", text, 4, ["warning"]
    return (f"Patrouille: {new} neue Funde", text, 3, ["mag"]) if new else ("Patrouille: nichts Neues", text, 2, ["white_check_mark"])


def main(argv):
    extra = [argv[i + 1] for i, arg in enumerate(argv[:-1]) if arg == "-f"]
    game = dict(pair.split("=", 1) for pair in extra).get("game", "both")
    games = list(GAMES) if game == "both" else [game]
    before = {name: fingerprints(name) for name in games}
    print(f"Starting the patrol for {', '.join(games)}.")
    try:
        run_id = start(extra)
    except (RuntimeError, ValueError, OSError, subprocess.TimeoutExpired) as error:
        push("Patrouille: nicht gestartet", str(error), 4, ["warning"])
        return 1
    link = f"https://github.com/{REPO}/actions/runs/{run_id}"
    print(f"Started: {link}")
    jobs = wait(run_id)
    if jobs is None:
        push("Patrouille: hängt", "Nach 4,5 Stunden noch nicht fertig.", 4, ["warning"], link)
        return 1
    push(*report(run_id, jobs, before, games), link)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
