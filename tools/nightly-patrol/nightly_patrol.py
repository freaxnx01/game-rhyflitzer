#!/usr/bin/env python3
"""#2645: start the nightly patrol (.github/workflows/patrol.yml), wait for its end and push the result to ntfy.

Runs on agent-dev from rhyflitzer-patrol.timer (docs/ci/nightly-timer.md). Every ending sends one push: finished, failed,
not started, or still running after the time limit. Secrets are read at runtime and never printed.

Each night drives different areas (areas-zuerich.json / areas-hochrhein.json next to this script in the repo, read from the
repo's main branch): the ones never patrolled first, then the longest ago. What was patrolled lives in a state file outside the
repo, written only for areas that really finished, so a failed night is repeated. Zürich gets one facade mode per night, rotated by date.

    nightly_patrol.py                              the night's run, both games
    nightly_patrol.py -f nightly=false -f budget=5 a short trial; -f goes to `gh workflow run`
    nightly_patrol.py --ref my-branch --state /tmp/areas.json --no-push --zuerich-areas 2 --hochrhein-areas 1 -f nightly=false
                                                   a trial of a branch with its own state and no push
"""
import argparse
import base64
import json
import os
import re
import subprocess
import sys
import tempfile
import time
from datetime import date, datetime, timezone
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
AREAS_PATH = "tools/nightly-patrol/areas-{game}.json"
AREAS_DIR_ENV = "PATROL_AREAS_DIR"   # a folder with the two area files instead of the repo's main branch (tests, offline)
STATE = Path.home() / ".local/state/rhyflitzer-patrol/areas.json"
AREAS_PER_NIGHT = {"zuerich": 9, "hochrhein": 4}   # Zürich: 3 parallel jobs of 3, about 8 min each; Hochrhein: one job, real time
MODES = ("derived", "procedural", "photo")
MIN_SHARE = 0.8          # an area counts as patrolled when the car drove this share of the route (or all of it)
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


def start(extra, ref="main"):
    """Dispatch the workflow on `ref` and return the new run's id."""
    since = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    fields = {"nightly": "true", "game": "both", **dict(pair.split("=", 1) for pair in extra)}
    gh("workflow", "run", "patrol.yml", "-R", REPO, "--ref", ref, *(part for k, v in fields.items() for part in ("-f", f"{k}={v}")))
    for _ in range(20):
        time.sleep(6)
        runs = json.loads(gh("run", "list", "-R", REPO, "--workflow", "patrol.yml", "--event", "workflow_dispatch",
                             "--limit", "5", "--json", "databaseId,createdAt"))
        fresh = [run["databaseId"] for run in runs if run["createdAt"] >= since]
        if fresh:
            return min(fresh)
    raise RuntimeError("GitHub accepted the start but lists no new run")


# --- the areas and what was patrolled -----------------------------------------------------------------------------------

def keys_of(document):
    """The area file's centres as "cx,cz" strings in file order; ValueError when it holds none or a bad one."""
    keys = []
    for area in document.get("areas") or []:
        parts = [area.get("cx"), area.get("cz")] if isinstance(area, dict) else []
        if not all(isinstance(part, (int, float)) and not isinstance(part, bool) for part in parts) or len(parts) != 2:
            raise ValueError(f"bad area {area!r}")
        keys.append(f"{parts[0]},{parts[1]}")
    if not keys:
        raise ValueError("the area file lists no area")
    return keys


def load_areas(game, ref):
    """The centres of `game` ("cx,cz" strings), from the repo's `ref` (or $PATROL_AREAS_DIR); None when they cannot be read."""
    try:
        folder = os.environ.get(AREAS_DIR_ENV)
        path = AREAS_PATH.format(game=game)
        raw = (Path(folder) / Path(path).name).read_text(encoding="utf-8") if folder else \
            gh("api", "-H", "Accept: application/vnd.github.raw", f"repos/{REPO}/contents/{path}?ref={ref}")
        return keys_of(json.loads(raw))
    except (OSError, RuntimeError, ValueError, subprocess.TimeoutExpired) as error:
        print(f"No area list for {game}, the workflow's fixed centre is used: {error}")
        return None


def valid_state(state):
    return isinstance(state, dict) and all(
        isinstance(done, dict) and all(isinstance(day, str) and re.fullmatch(r"\d{4}-\d{2}-\d{2}", day) for day in done.values())
        for done in state.values())


def load_state(path):
    """{game: {"cx,cz": "YYYY-MM-DD"}}; a missing or corrupt file means start over, which is logged."""
    try:
        state = json.loads(Path(path).read_text(encoding="utf-8"))
    except FileNotFoundError:
        print(f"No state file {path}: starting the rotation over.")
        return {}
    except (OSError, ValueError) as error:
        print(f"The state file {path} is corrupt ({type(error).__name__}): starting the rotation over.")
        return {}
    if not valid_state(state):
        print(f"The state file {path} is corrupt (unexpected content): starting the rotation over.")
        return {}
    return state


def save_state(path, state):
    """Write the state next to its final place and move it over: a crash never leaves half a file."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    handle, name = tempfile.mkstemp(dir=path.parent, prefix=".areas-", suffix=".tmp")
    try:
        with os.fdopen(handle, "w", encoding="utf-8") as out:
            json.dump(state, out, ensure_ascii=False, indent=1, sort_keys=True)
            out.flush()
            os.fsync(out.fileno())
        os.replace(name, path)
    except BaseException:
        Path(name).unlink(missing_ok=True)
        raise


def pick(keys, done, count):
    """Tonight's areas: never patrolled first, then the longest ago; equal dates keep the file order (deterministic)."""
    order = sorted(range(len(keys)), key=lambda index: (done.get(keys[index], ""), index))
    return [keys[index] for index in order[:count]]


def coverage(keys, done):
    """(areas of the list patrolled at least once, areas in the list)."""
    return sum(1 for key in keys if key in done), len(keys)


def mode_of(day):
    """One Zürich facade mode per night, rotating, so a defect of one mode only is still caught now and then."""
    return MODES[day.toordinal() % len(MODES)]


def dispatch_fields(plan, day):
    """The workflow inputs for tonight's plan {game: [keys] or None}; a game without a list keeps the workflow's default."""
    fields = {f"{game}_centres": ";".join(keys) for game, keys in plan.items() if keys}
    return {**fields, "modes": mode_of(day)}


def area_ok(code, summary):
    """An area counts as patrolled when its process ended well and the car drove the route (or most of it)."""
    if code != 0 or not summary:
        return False
    return all(record.get("completed") or (record.get("route_m") and (record.get("reached_m") or 0) >= MIN_SHARE * record["route_m"])
               for record in summary.values())


def mark_done(state, game, results, keys, day):
    """Record `day` for every good area of `results` that is in the list; a failed area stays as it was."""
    for result in results:
        if result["ok"] and result["centre"] in keys:
            state.setdefault(game, {})[result["centre"]] = day.isoformat()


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


def job_ident(name):
    """("zuerich", 2) for the workflow's job "patrol (zuerich #2)", None for any other job."""
    found = re.fullmatch(r"patrol \((zuerich|hochrhein) #(\d+)\)", name)
    return (found.group(1), int(found.group(2))) if found else None


def game_conclusion(jobs, game):
    """success when every patrol job of the game succeeded, else the first other conclusion; None when it had no job."""
    conclusions = [job["conclusion"] for job in jobs if (job_ident(job["name"]) or (None,))[0] == game]
    return next((c for c in conclusions if c != "success"), "success") if conclusions else None


def job_results(run_id, game, shard):
    """One job's areas from its artifact: [{centre, ok, summary}]. No artifact (or no areas.json) gives []."""
    with tempfile.TemporaryDirectory() as folder:
        try:
            gh("run", "download", str(run_id), "-R", REPO, "-n", f"patrol-{game}-{shard}", "-D", folder)
        except (RuntimeError, subprocess.TimeoutExpired) as error:
            print(f"No artifact for {game} #{shard}: {error}")
            return []
        listing = next(Path(folder).rglob("areas.json"), None)
        if listing is None:
            return []
        results = []
        for entry in json.loads(listing.read_text(encoding="utf-8")):
            found = (listing.parent / entry["dir"] / "summary.json")
            summary = json.loads(found.read_text(encoding="utf-8")) if found.is_file() else {}
            results.append({"centre": entry["centre"] or None, "ok": area_ok(entry["exit"], summary), "summary": summary})
        return results


def game_line(game, conclusion, results, before, after, progress):
    """One line of the push for one game, and whether the game is fine. `progress` is coverage()'s answer or None."""
    name = GAMES[game]
    summaries = [result["summary"] for result in results if result["summary"]]
    if conclusion != "success" or not summaries:
        return f"{name}: fehlgeschlagen ({conclusion or 'kein Ergebnis'})", False
    # Zürich drives the same route once per facade mode: the fullest mode counts per area, not the sum of the modes
    total = sum(max(sum((record.get("counts") or {}).values()) for record in summary.values()) for summary in summaries)
    new = "neue unbekannt, Anomalie-Dienst nicht lesbar" if before is None or after is None else f"{len(after - before)} neue"
    whole = all(record.get("completed") for summary in summaries for record in summary.values())
    done = f" · {progress[0]} von {progress[1]} Gebieten geprüft" if progress else ""
    return f"{name}: {new} ({total} Funde auf der Strecke{'' if whole else ', Strecke nicht ganz abgefahren'}){done}", \
        before is not None and after is not None


def report(run_id, jobs, before, games, areas, state, day):
    """The push (title, text, priority, tags). Marks the night's good areas in `state` (the caller saves it)."""
    lines, fine, new = [], True, 0
    for game in games:
        results = [result for job in jobs if (ident := job_ident(job["name"])) and ident[0] == game
                   for result in job_results(run_id, game, ident[1])]
        keys = areas.get(game)
        if keys:
            mark_done(state, game, results, keys, day)
        after = fingerprints(game)
        line, ok = game_line(game, game_conclusion(jobs, game), results, before[game], after,
                             coverage(keys, state.get(game, {})) if keys else None)
        lines.append(line)
        fine = fine and ok
        new += len(after - before[game]) if ok else 0
    text = "\n".join(lines)
    if not fine:
        return "Patrouille: Problem", text, 4, ["warning"]
    return (f"Patrouille: {new} neue Funde", text, 3, ["mag"]) if new else ("Patrouille: nichts Neues", text, 2, ["white_check_mark"])


def parse_args(argv):
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("-f", dest="fields", action="append", default=[], metavar="KEY=VALUE", help="an input for `gh workflow run`")
    ap.add_argument("--ref", default="main", help="the branch whose workflow and area lists are used (default main)")
    ap.add_argument("--state", type=Path, default=STATE, help=f"the state file (default {STATE})")
    ap.add_argument("--no-push", action="store_true", help="print the push instead of sending it (trials)")
    for game in GAMES:
        ap.add_argument(f"--{game}-areas", type=int, default=AREAS_PER_NIGHT[game], help=f"areas of {game} tonight")
    return ap.parse_args(argv)


def main(argv):
    args = parse_args(argv)
    extra = args.fields
    game = dict(pair.split("=", 1) for pair in extra).get("game", "both")
    games = list(GAMES) if game == "both" else [game]
    day = date.today()
    state = load_state(args.state)
    areas = {name: load_areas(name, args.ref) for name in games}
    plan = {name: pick(keys, state.get(name, {}), getattr(args, f"{name}_areas")) if keys else None for name, keys in areas.items()}
    before = {name: fingerprints(name) for name in games}
    print(f"Starting the patrol for {', '.join(games)}: " + "; ".join(f"{name} {';'.join(keys or ['fixed centre'])}" for name, keys in plan.items()))
    send = (lambda title, text, priority, tags, link=None: print(f"[no push] {title}\n{text}\n{link or ''}")) if args.no_push else push
    try:
        run_id = start([f"{k}={v}" for k, v in dispatch_fields(plan, day).items()] + extra, args.ref)
    except (RuntimeError, ValueError, OSError, subprocess.TimeoutExpired) as error:
        send("Patrouille: nicht gestartet", str(error), 4, ["warning"])
        return 1
    link = f"https://github.com/{REPO}/actions/runs/{run_id}"
    print(f"Started: {link}")
    jobs = wait(run_id)
    if jobs is None:
        send("Patrouille: hängt", "Nach 4,5 Stunden noch nicht fertig.", 4, ["warning"], link)
        return 1
    pushed = report(run_id, jobs, before, games, areas, state, day)
    save_state(args.state, state)   # before the push: a failed push must not repeat tonight's areas
    send(*pushed, link)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
