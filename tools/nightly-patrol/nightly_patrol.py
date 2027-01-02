#!/usr/bin/env python3
"""#2645: start the nightly patrol (.github/workflows/patrol.yml), wait for its end and push the result to ntfy.

Runs on agent-dev from rhyflitzer-patrol.timer (docs/ci/nightly-timer.md). Every ending sends one push: finished, failed,
not started, or still running after the time limit. Secrets are read at runtime and never printed.

Each night drives different areas (areas-zuerich.json / areas-hochrhein.json next to this script in the repo, read from the
repo's main branch): the ones never patrolled first, then the longest ago. What was patrolled lives in a state file outside the
repo, written only for areas that really finished, so a failed night is repeated. Zürich gets one facade mode per night, rotated by date.

    nightly_patrol.py                              the night's run, both games
    nightly_patrol.py --explain-only               later: the explanations last night's page lacks; no patrol, no push
    nightly_patrol.py -f nightly=false -f budget=5 a short trial; -f goes to `gh workflow run`
    nightly_patrol.py --ref my-branch --state /tmp/areas.json --no-push --zuerich-areas 2 --hochrhein-areas 1 -f nightly=false
                                                   a trial of a branch with its own state and no push
"""
import argparse
import base64
import hashlib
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
from urllib.error import HTTPError
from urllib.parse import quote

sys.path.insert(0, str(Path(__file__).resolve().parent))   # the sibling modules, in the repo as in ~/bin
import patrol_coverage  # noqa: E402
import patrol_explain  # noqa: E402
import patrol_page  # noqa: E402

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
NIGHTLY_BUDGET = "28"    # minutes per job, workflow maximum 30
MIN_SHARE = 0.8          # an area counts as patrolled when the car drove this share of the route (or all of it)
LIMIT_S = 4.5 * 3600     # the guard waits up to 150 min for the full test run, then 45 min per game
POLL_S = 60
NO_ROUTE_EXIT = 4        # patrol_shots.py: the page found no route from the centre (#2794)
BLACK_EXIT = 5           # patrol_shots.py: the session rendered black pictures (#2794)
HISTORY = 10             # clean nights kept per area in the state file (the anomaly automation counts them)
NO_ROUTE_KEY = "_no_route"   # in the state file: {game: {"list": digest of the area list, "areas": {"x,z": day}}}
BLACK_SHARE = 0.5        # a mode whose shots are black above this share is a black session (as patrol_shots.py)
SERVED = Path.home() / "anomaly-reports/overview"                # the folder the anomaly receiver serves
OVERVIEW_URL = "https://anomaly.home.freaxnx01.ch/overview/{day}/"
ROADS_DIR = Path(__file__).resolve().parent                      # roads-<game>.json and ground-<game>.json, beside this script
AREA_RADIUS = {"zuerich": 400, "hochrhein": 200}                 # m, the workflow's patrol radius
FETCH_TRIES = 3          # screenshot fetches failing in a row before the service counts as down


def gh(*args):
    done = subprocess.run([*GH, *args], capture_output=True, text=True, timeout=180, cwd=Path.home())
    if done.returncode:
        raise RuntimeError(done.stderr.strip().splitlines()[-1] if done.stderr.strip() else f"gh exit {done.returncode}")
    return done.stdout


def reports(game):
    """The anomaly service's records for `game`; raises OSError, ValueError, KeyError or TypeError when it cannot be read."""
    env = dict(line.split("=", 1) for line in SERVICE_ENV.read_text().splitlines() if "=" in line and not line.startswith("#"))
    ask = urlrequest.Request(f"{SERVICE}/reports?game={game}", headers={"Authorization": f"Bearer {env['ANOMALY_TOKEN'].strip()}"})
    with urlrequest.urlopen(ask, timeout=15) as answer:
        return json.load(answer)


def fingerprints(game):
    """The anomaly service's fingerprints for `game`, or None when it cannot be read."""
    try:
        return {record["fingerprint"] for record in reports(game)}
    except (OSError, ValueError, KeyError, TypeError):
        return None


def fetch_png(fingerprint):
    """One finding's screenshot from the anomaly service."""
    env = dict(line.split("=", 1) for line in SERVICE_ENV.read_text().splitlines() if "=" in line and not line.startswith("#"))
    ask = urlrequest.Request(f"{SERVICE}/reports/{quote(fingerprint, safe='')}/png", headers={"Authorization": f"Bearer {env['ANOMALY_TOKEN'].strip()}"})
    with urlrequest.urlopen(ask, timeout=20) as answer:
        return answer.read()


def ntfy_login():
    """The Authorization header of the ntfy user `pipeline`, from Passbolt."""
    entry = json.loads(subprocess.run(["passbolt", "get", "resource", "--id", NTFY_LOGIN_ID, "--json"],
                                      capture_output=True, text=True, timeout=60, check=True).stdout)
    return "Basic " + base64.b64encode(f"{entry['username']}:{entry['password']}".encode("utf-8")).decode("ascii")


def post_text(title, text, priority, tags, link, attach=None):
    body = {"topic": NTFY_TOPIC, "title": title, "message": text, "priority": priority, "tags": tags}
    if link:
        body["click"] = link
    if attach:
        body.update(attach=attach, filename="preview.jpg")
    ask = urlrequest.Request(NTFY, data=json.dumps(body).encode("utf-8"), headers={"Authorization": ntfy_login()})
    with urlrequest.urlopen(ask, timeout=20) as answer:
        print(f"Pushed to ntfy (HTTP {answer.status}): {title}")


def push(title, text, priority, tags, link=None, attach=None):
    """Send one push, trying three times; the last error is raised, so systemd marks the run as failed. A picture that
    cannot be attached never stops the text: the last try goes out without it."""
    for left in (2, 1, 0):
        try:
            return post_text(title, text, priority, tags, link, attach if left else None)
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


def valid_day(day):
    return isinstance(day, str) and re.fullmatch(r"\d{4}-\d{2}-\d{2}", day) is not None


def valid_dates(done):
    return isinstance(done, dict) and all(valid_day(day) for day in done.values())


def valid_history(done):
    return isinstance(done, dict) and all(isinstance(days, list) and days and all(valid_day(day) for day in days) for days in done.values())


def migrated(state):
    """The old shape {game: {"x,z": "YYYY-MM-DD"}} read as {game: {"x,z": ["YYYY-MM-DD"]}}; anything else is left alone."""
    return {name: ({key: [day] if valid_day(day) else day for key, day in done.items()} if name != NO_ROUTE_KEY and isinstance(done, dict) else done)
            for name, done in state.items()}


def valid_no_route(memory):
    return isinstance(memory, dict) and all(
        isinstance(entry, dict) and isinstance(entry.get("list"), str) and valid_dates(entry.get("areas")) for entry in memory.values())


def valid_state(state):
    return isinstance(state, dict) and all(
        valid_no_route(done) if name == NO_ROUTE_KEY else valid_history(done) for name, done in state.items())


def load_state(path):
    """{game: {"cx,cz": ["YYYY-MM-DD", ...]}} (the last HISTORY clean nights, newest last; the old one-date shape is migrated);
    a missing or corrupt file means start over, which is logged."""
    try:
        state = json.loads(Path(path).read_text(encoding="utf-8"))
    except FileNotFoundError:
        print(f"No state file {path}: starting the rotation over.")
        return {}
    except (OSError, ValueError) as error:
        print(f"The state file {path} is corrupt ({type(error).__name__}): starting the rotation over.")
        return {}
    state = migrated(state) if isinstance(state, dict) else state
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


def list_digest(keys):
    """A short fingerprint of an area list: it changes with every added, removed or moved area."""
    return hashlib.sha1("\n".join(keys).encode("utf-8")).hexdigest()[:12]


def no_route_keys(state, game, keys):
    """The areas of `keys` the page found no route for, as long as the area list is the one that was tried (#2794)."""
    entry = (state.get(NO_ROUTE_KEY) or {}).get(game)
    if not entry or entry["list"] != list_digest(keys):
        return set()
    return set(entry["areas"]) & set(keys)


def mark_no_route(state, game, results, keys, day):
    """Remember the areas of `results` without a route for this list; a different list than the remembered one starts the memory over."""
    found = [result["centre"] for result in results if result.get("status") == "noroute" and result["centre"] in keys]
    if not found:
        return
    memory = state.setdefault(NO_ROUTE_KEY, {})
    entry = memory.get(game)
    if not entry or entry["list"] != list_digest(keys):
        entry = memory[game] = {"list": list_digest(keys), "areas": {}}
    for centre in found:
        entry["areas"][centre] = day.isoformat()


def pick(keys, done, count, skip=()):
    """Tonight's areas: never patrolled first, then the longest ago; equal dates keep the file order (deterministic).
    `skip` are areas without a route (#2794): they are never picked."""
    order = sorted((index for index in range(len(keys)) if keys[index] not in skip), key=lambda index: (done.get(keys[index], [""])[-1], index))
    return [keys[index] for index in order[:count]]


def coverage(keys, done, skip=()):
    """(areas of the list patrolled at least once, areas in the list that can be patrolled: those without a route are left out)."""
    return sum(1 for key in keys if key in done and key not in skip), sum(1 for key in keys if key not in skip)


def mode_of(day):
    """One Zürich facade mode per night, rotating, so a defect of one mode only is still caught now and then."""
    return MODES[day.toordinal() % len(MODES)]


def dispatch_fields(plan, day):
    """The workflow inputs for tonight's plan {game: [keys] or None}; a game without a list keeps the workflow's default."""
    fields = {f"{game}_centres": ";".join(keys) for game, keys in plan.items() if keys}
    # budget 28: three Zürich areas of 11 to 13 km take about 450 s each plus 100 s of page load; the job's limit is 45 min
    return {**fields, "modes": mode_of(day), "budget": NIGHTLY_BUDGET}


def black_counts(summary):
    """(black shots, shots) over every mode of an area's summary.json; (0, 0) from an older patrol_shots.py that did not count."""
    records = (summary or {}).values()
    return sum(record.get("black_shots") or 0 for record in records), sum(record.get("shots") or 0 for record in records)


def black_session(summary):
    """True when a mode of the area rendered mostly black pictures (patrol_shots.py counts them, #2794)."""
    return any((record.get("shots") or 0) and (record.get("black_shots") or 0) / record["shots"] >= BLACK_SHARE for record in (summary or {}).values())


def area_ok(code, summary):
    """An area counts as patrolled when its process ended well, the pictures are not black and the car drove the route (or most of it)."""
    if code != 0 or not summary or black_session(summary):
        return False
    # a route of 0 m is no patrol (the page found no road), even though its run "completed" at once
    return all(record.get("route_m") and (record.get("completed") or (record.get("reached_m") or 0) >= MIN_SHARE * record["route_m"])
               for record in summary.values())


def area_status(code, summary):
    """ok, noroute (the page found no road to drive from the centre), black (the pictures say nothing), incomplete (the budget ended
    before most of the route) or failed (#2794)."""
    if code == NO_ROUTE_EXIT:
        return "noroute"
    if code == BLACK_EXIT or (code == 0 and black_session(summary)):
        return "black"
    if code != 0 or not summary:
        return "failed"
    return "ok" if area_ok(code, summary) else "incomplete"   # incomplete: the car did not drive enough of the route; repeated, not a fault


def mark_done(state, game, results, keys, day):
    """Record `day` for every good area of `results` that is in the list; a failed area stays as it was."""
    for result in results:
        if result["ok"] and result["centre"] in keys:
            days = state.setdefault(game, {}).setdefault(result["centre"], [])
            if day.isoformat() not in days:
                days.append(day.isoformat())
            del days[:-HISTORY]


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


def read_trace(folder):
    """The driven segments of every findings.json below `folder`; an unreadable one is left out."""
    segments = []
    for path in sorted(folder.rglob("findings.json")):
        try:
            trace = json.loads(path.read_text(encoding="utf-8")).get("trace")
        except (OSError, ValueError, AttributeError) as error:
            print(f"No trace from {path.name}: {type(error).__name__}")
            continue
        segments.extend(trace if isinstance(trace, list) else [])
    return segments


def job_results(run_id, game, shard):
    """One job's areas from its artifact: [{centre, ok, summary, trace}]. No artifact (or no areas.json) gives []."""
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
            results.append({"centre": entry["centre"] or None, "ok": area_ok(entry["exit"], summary), "code": entry["exit"],
                            "status": area_status(entry["exit"], summary), "summary": summary,
                            "trace": read_trace(listing.parent / entry["dir"])})
        return results


EXIT_WHY = {3: "Seite nicht bereit oder Software-Renderer"}


def status_of(result):
    """A result's status; one without (an older caller) is ok or failed by its `ok`."""
    return result.get("status") or ("ok" if result.get("ok") else "incomplete")


def area_notes(results):
    """One line for every area that did not end well, saying which area and why (#2794): no route, black pictures, a failure."""
    notes = []
    for result in results:
        status, centre = status_of(result), result.get("centre") or "Standardstart"
        if status == "noroute":
            notes.append(f"Gebiet {centre}: keine Strecke, wird übersprungen bis sich die Liste ändert")
        elif status == "black":
            black, shots = black_counts(result.get("summary"))
            notes.append(f"Gebiet {centre}: Bilder schwarz ({black} von {shots}), gilt als nicht geprüft")
        elif status == "failed":
            code = result.get("code")
            notes.append(f"Gebiet {centre}: fehlgeschlagen (Exit {code}{': ' + EXIT_WHY[code] if code in EXIT_WHY else ''})")
    return notes


def findings_text(new, total):
    """"2 neue Funde (9 insgesamt auf der Strecke)"; `new` None when the anomaly service could not be read."""
    if new is None:
        head = "neue Funde unbekannt, Anomalie-Dienst nicht lesbar"
    else:
        head = "1 neuer Fund" if new == 1 else f"{new} neue Funde"
    return f"{head} ({total} insgesamt auf der Strecke)"


def game_line(game, conclusion, results, before, after, progress):
    """One line of the push for one game, and whether the game is fine. `progress` is coverage()'s answer or None.

    A failed area is named but does not hide the findings of the night's other areas (2026-12-29: one Zürich area
    without a route turned the whole line into "fehlgeschlagen")."""
    name = GAMES[game]
    summaries = [result["summary"] for result in results if result["summary"]]
    if not summaries and not any(status_of(result) == "noroute" for result in results):
        return f"{name}: fehlgeschlagen, kein Ergebnis ({conclusion or 'kein Job'})", False
    # Zürich drives the same route once per facade mode: the fullest mode counts per area, not the sum of the modes
    total = sum(max(sum((record.get("counts") or {}).values()) for record in summary.values()) for summary in summaries)
    readable = before is not None and after is not None
    parts = [f"{name}: {findings_text(len(after - before) if readable else None, total)}"]
    if not all(record.get("completed") for summary in summaries for record in summary.values()):
        parts.append("Strecke nicht ganz abgefahren")
    good = sum(1 for result in results if result["ok"])
    parts.append(f"heute {good} von {len(results)} Gebieten geschafft" + (f", bisher {progress[0]} von {progress[1]}" if progress else ""))
    failed = [result["centre"] or "Startpunkt" for result in results if not result["ok"]]
    if failed:
        parts.append("nicht geschafft: " + "; ".join(failed))
    elif conclusion != "success":
        parts.append(f"Job: {conclusion or 'kein Ergebnis'}")
    return " · ".join(parts), readable and conclusion == "success"


def game_problem(jobs, game, results_of):
    """The conclusion that makes the game a failure, or "success". A failed job whose areas explain it (no route, black pictures,
    a failed area: area_notes says which) is not a failure of its own; one that left nothing behind is. `results_of` maps a shard to its results."""
    for job in jobs:
        ident = job_ident(job["name"])
        if not ident or ident[0] != game or job["conclusion"] == "success":
            continue
        if not any(status_of(result) in ("noroute", "black", "failed") for result in results_of[ident[1]]):
            return job["conclusion"]
    return "success"


def report(run_id, jobs, before, games, areas, state, day):
    """The push (title, text, priority, tags) and the results per game. Marks the night's good areas in `state` (the caller saves it).
    New findings are named even when an area failed: the title then says "Problem" as well (#2794)."""
    lines, fine, new, results_by_game = [], True, 0, {}
    for game in games:
        results_of = {ident[1]: job_results(run_id, game, ident[1]) for job in jobs if (ident := job_ident(job["name"])) and ident[0] == game}
        results = results_by_game[game] = [result for shard in sorted(results_of) for result in results_of[shard]]
        keys = areas.get(game)
        if keys:
            mark_done(state, game, results, keys, day)
            mark_no_route(state, game, results, keys, day)
        after = fingerprints(game)
        skipped = no_route_keys(state, game, keys) if keys else set()
        conclusion = game_problem(jobs, game, results_of) if game_conclusion(jobs, game) else None
        line, ok = game_line(game, conclusion, results, before[game], after, coverage(keys, state.get(game, {}), skipped) if keys else None)
        notes = area_notes(results)
        lines.append("\n".join([line, *notes]))
        fine = fine and ok and not any(status_of(result) in ("black", "failed") for result in results)
        new += len(after - before[game]) if after is not None and before[game] is not None else 0
    text = "\n".join(lines)
    if not fine:
        return (f"Patrouille: {new} neue Funde, Problem" if new else "Patrouille: Problem"), text, 4, ["warning"], results_by_game
    if new:
        return f"Patrouille: {new} neue Funde", text, 3, ["mag"], results_by_game
    return "Patrouille: nichts Neues", text, 2, ["white_check_mark"], results_by_game


def automation_module():
    """anomaly_automation.py, installed next to this script (both are copied to ~/bin/)."""
    folder = str(Path(__file__).resolve().parent)
    if folder not in sys.path:
        sys.path.insert(0, folder)
    import anomaly_automation
    return anomaly_automation


def automation_lines(games, state, day, dry_run):
    """The anomaly automation's summary lines for the push (stage A); any failure becomes one line, it never stops the push."""
    try:
        return automation_module().run(games, state, day, dry_run, command=GH)
    except Exception as error:   # deliberate: whatever the automation does wrong, the morning push still goes out
        reason = (str(error).strip().splitlines() or [type(error).__name__])[0][:120]
        print(f"The anomaly automation failed: {type(error).__name__}: {reason}")
        return [f"Automatik fehlgeschlagen: {reason}"]


# --- the overview: drive history, explanations, page and preview --------------------------------------------------------

def short(error):
    return (str(error).strip().splitlines() or [type(error).__name__])[0][:120]


def add_once(entries, entry):
    if entry not in entries:
        entries.append(entry)


def night_records(game):
    """Every patrol record of the game, the fixed and verifying ones included; None when the service cannot be read."""
    try:
        return [record for record in reports(game) if record.get("source") == "patrol" and record.get("fingerprint")]
    except (OSError, ValueError, KeyError, TypeError, AttributeError) as error:
        print(f"No findings of {game}: {type(error).__name__}")
        return None


def seen_since(record, start):
    try:
        return datetime.fromisoformat(str(record.get("last_seen"))) >= start
    except (ValueError, TypeError):
        return False


def found_tonight(records, before, start):
    """The fingerprints seen since `start` that are new or came back; only the latter when `before` is unknown."""
    return {record["fingerprint"] for record in records if seen_since(record, start)
            and (record.get("status") == "regressed" or (before is not None and record["fingerprint"] not in before))}


def unknown_areas(done, drives, radius):
    """The centres of visited areas with no trace point within `radius`."""
    cells = {}
    for x, z in (point for segments in drives.values() for segment in segments for point in segment):
        cells.setdefault((x // radius, z // radius), []).append((x, z))
    centres = (tuple(map(float, key.split(","))) for key in done)
    return [(x, z) for x, z in centres
            if not any((px - x) ** 2 + (pz - z) ** 2 <= radius ** 2
                       for i in (-1, 0, 1) for j in (-1, 0, 1) for px, pz in cells.get((x // radius + i, z // radius + j), ()))]


def keep_drive(history, game, day, results):
    """Add the night's trace to the history; the reason when that was not possible, else None."""
    segments = [segment for result in results for segment in result.get("trace") or []]
    if not segments:
        return "keine Spur"
    try:
        patrol_coverage.save_drive(history, game, day, segments)
    except (OSError, ValueError, TypeError) as error:
        return f"Spur nicht gespeichert ({short(error)})"
    return None


def road_view(game, history, day):
    """(the map's road pieces, coverage() of the drive history over them)."""
    pieces = patrol_coverage.split_roads(json.loads((ROADS_DIR / f"roads-{game}.json").read_text(encoding="utf-8")))
    return pieces, patrol_coverage.coverage(pieces, patrol_coverage.load_drives(history, game), day.isoformat())


def ground(game):
    """The map's water, woods and fields; {} without a readable file, because the map works without them."""
    try:
        return json.loads((ROADS_DIR / f"ground-{game}.json").read_text(encoding="utf-8"))
    except (OSError, ValueError) as error:
        print(f"The map of {game} has no ground colours: {type(error).__name__}")
        return {}


def game_night(game, records, results, state, keys, before, start, day, history):
    """One game's GameNight; `records` None means the anomaly service could not be read."""
    missing = [keep_drive(history, game, day, results)]
    if records is None:
        missing.append("Anomalie-Dienst nicht lesbar")
    elif before is None:
        missing.append("neue Funde unbekannt")
    if not keys:
        missing.append("Gebietsliste nicht lesbar")
    pieces, cov = road_view(game, history, day)
    drives = patrol_coverage.load_drives(history, game)
    done = state.get(game, {})
    areas_done, areas_total = coverage(keys, done, no_route_keys(state, game, keys)) if keys else (0, 0)
    tonight = found_tonight(records or [], before, start)
    regressed = {r["fingerprint"] for r in records or [] if r.get("status") == "regressed" and r["fingerprint"] in tonight}
    return patrol_page.GameNight(game, GAMES[game], pieces, cov, [],
                                 tonight, regressed, areas_done, areas_total,
                                 unknown_areas(done, drives, AREA_RADIUS[game]), AREA_RADIUS[game],
                                 [reason for reason in missing if reason], ground(game))


class Screenshots:
    """fetch_png for the night: notes when the service cannot be reached and stops asking it then."""

    def __init__(self, nights, missing):
        self.night_of = {record["fingerprint"]: night for night in nights for members in night.groups for record in members}
        self.missing, self.failures = missing, 0

    def __call__(self, fingerprint):
        if self.failures >= FETCH_TRIES:
            self.note(fingerprint)
            raise OSError("the anomaly service is down")
        try:
            data = fetch_png(fingerprint)
        except HTTPError as error:
            if error.code != 404:      # 404: this finding has no screenshot, the service is fine
                self.failed(fingerprint)
            raise
        except Exception:
            self.failed(fingerprint)
            raise
        self.failures = 0
        return data

    def failed(self, fingerprint):
        self.failures += 1
        self.note(fingerprint)

    def note(self, fingerprint):
        reason = "Screenshots nicht abrufbar (Anomalie-Dienst)"
        add_once(self.missing, reason)
        add_once(self.night_of[fingerprint].missing, reason)


def explain_findings(nights, shots, store_path, day, missing):
    """The night's explanations; returns (what is stored, the groups queued for the model), ({}, []) when the store cannot be
    read. A failure is named, never raised.
    The store is saved every night (queue() updates it even with nothing to explain), but only after it was read."""
    store, due = {}, []
    try:
        store = patrol_explain.load_store(store_path)
        groups = [members for night in nights for members in night.groups]
        tonight = set().union(*(night.tonight for night in nights))
        try:
            due = patrol_explain.queue(groups, tonight, store)
            patrol_explain.explain(due, shots, day.isoformat(), store, run=patrol_explain.ask_model)
        finally:
            patrol_explain.save_store(store_path, store)
    except Exception as error:   # deliberate: the page is written with or without new explanations
        print(f"The explanations failed: {type(error).__name__}: {short(error)}")
        reason = f"Erklärungen ({short(error)})"
        missing.append(reason)
        for night in nights:
            night.missing.append(reason)
        return store, due
    note_unexplained(nights, due, store, day, missing)
    return store, due


def unexplained(groups, store, day):
    """The groups (lists of fingerprints) that got no text for the night of `day`."""
    return [members for members in groups if not any(store.get(fp, {}).get("day") == day.isoformat() for fp in members)]


def fingerprints_of(members):
    return [record["fingerprint"] for record in members]


def note_unexplained(nights, due, store, day, missing):
    """Name the queued groups that got no text tonight."""
    open_groups = [members for members in due if unexplained([fingerprints_of(members)], store, day)]
    for night in nights:
        count = sum(members[0].get("game") == night.game for members in open_groups)
        if count:
            night.missing.append(f"Erklärungen für {count} Fundgruppen")
    if open_groups:
        missing.append(f"Erklärungen für {len(open_groups)} Fundgruppen")


def make_readable(root, day):
    """The receiver (uid 1000) reads what is served, whatever the umask."""
    folder = root / day.isoformat()
    for path in (root, folder, *root.glob("*.*"), *folder.glob("*")):
        if path.exists():
            path.chmod(path.stat().st_mode | (0o755 if path.is_dir() else 0o644))


def assign_groups(nights, records):
    groups = patrol_explain.group([record for found in records.values() for record in found or []])
    for night in nights:
        night.groups = [members for members in groups if members[0].get("game") == night.game]


def write_page(nights, store, shots, day, root, run_url):
    """The page in the served folder; True when there is a preview image."""
    try:
        return patrol_page.write_night(root, day, nights, store, shots, run_url=run_url)
    finally:
        make_readable(root, day)


# --- what the later run needs: <state folder>/night.json ----------------------------------------------------------------

def night_inputs(night, records, missing):
    """What of one game's page cannot be computed again later; `missing` are its reasons before the explanations."""
    return {"records": [record["fingerprint"] for record in records or []], "tonight": sorted(night.tonight),
            "regressed": sorted(night.regressed), "areas_done": night.areas_done, "areas_total": night.areas_total,
            "unknown_areas": night.unknown_areas, "missing": missing}


def save_night(path, day, root, run_url, games, due):
    """Never raises: the page is written with or without it."""
    document = {"day": day.isoformat(), "root": str(Path(root).resolve()), "run_url": run_url, "games": games,
                "queued": [fingerprints_of(members) for members in due]}
    try:
        patrol_coverage.write_atomically(Path(path), json.dumps(document, ensure_ascii=False))
    except (OSError, ValueError) as error:
        print(f"The night was not saved, a later run cannot explain it: {short(error)}")


def load_night(path):
    """The last night, or None when there is none or it cannot be read."""
    try:
        return json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, ValueError) as error:
        print(f"No night to explain in {path}: {type(error).__name__}")
        return None


def saved_night(game, saved, records, history, day):
    pieces, cov = road_view(game, history, day)
    return patrol_page.GameNight(game, GAMES[game], pieces, cov, [], set(saved["tonight"]), set(saved["regressed"]),
                                 saved["areas_done"], saved["areas_total"], [tuple(area) for area in saved["unknown_areas"]],
                                 AREA_RADIUS[game], list(saved["missing"]), ground(game))


def late_records(saved_games):
    """The night's records as the service has them now; None when it cannot be read."""
    records = {}
    for game, saved in saved_games.items():
        found, known = night_records(game), set(saved["records"])
        if found is None:
            return None
        records[game] = [record for record in found if record["fingerprint"] in known]
    return records


def explain_late(night, waiting, store, folder):
    """Explain the `waiting` groups of the saved night and rebuild its page when a text came in; True when none is left."""
    day, records = date.fromisoformat(night["day"]), late_records(night["games"])
    if records is None:
        return False
    nights = [saved_night(game, saved, records[game], folder / "drives", day) for game, saved in night["games"].items()]
    assign_groups(nights, records)
    by_fingerprint = {record["fingerprint"]: record for found in records.values() for record in found}
    due = [members for group in waiting if (members := [by_fingerprint[fp] for fp in group if fp in by_fingerprint])]
    shots = Screenshots(nights, [])
    patrol_explain.explain(due, shots, day.isoformat(), store, run=patrol_explain.ask_model)
    left = [members for members in due if unexplained([fingerprints_of(members)], store, day)]
    if len(left) < len(due):
        patrol_explain.save_store(folder / "explanations.json", store)
        note_unexplained(nights, due, store, day, [])
        write_page(nights, store, shots, day, Path(night["root"]), night["run_url"])
    print(f"Explained {len(due) - len(left)} finding groups of {day}, {len(left)} still without explanation.")
    return not left


def late_explanations(folder):
    """The run after the night (rhyflitzer-patrol-explain.timer): it asks nothing when nothing is missing. No push."""
    night = load_night(folder / "night.json")
    if night is None:
        return 0
    store = patrol_explain.load_store(folder / "explanations.json")
    waiting = unexplained(night["queued"], store, date.fromisoformat(night["day"]))
    if not waiting:
        print(f"No explanation of {night['day']} is missing.")
        return 0
    return 0 if explain_late(night, waiting, store, folder) else 1


def publish(nights, records, day, root, history, run_url, missing):
    """Explain the findings and write the page; True when there is a preview image."""
    assign_groups(nights, records)
    inputs = {night.game: night_inputs(night, records[night.game], list(night.missing)) for night in nights}
    shots = Screenshots(nights, missing)
    store, due = explain_findings(nights, shots, history.parent / "explanations.json", day, missing)
    save_night(history.parent / "night.json", day, root, run_url, inputs, due)
    previewed = write_page(nights, store, shots, day, root, run_url)
    if any("Vorschaubild" in night.missing for night in nights):
        add_once(missing, "Vorschaubild")
    return previewed


def overview(games, results_by_game, state, areas, before, started: str, day, root: Path, history: Path, run_url=None) -> dict:
    """The night's drive history, explanations, page and preview: {"lines": {game: progress}, "url", "preview", "missing"}.
    A failure never raises; "missing" names it, and without "url" there is no page of this night."""
    lines, missing, nights = {}, [], []
    records = {game: night_records(game) for game in games}
    for game in games:
        try:
            night = game_night(game, records[game], results_by_game.get(game, []), state, areas.get(game), before.get(game),
                               datetime.fromisoformat(started), day, history)
            lines[game] = patrol_page.progress_line(night.cov, night.areas_done, night.areas_total)
        except Exception as error:   # deliberate: one game's broken data never takes the other one's page
            missing.append(f"{GAMES[game]}: {short(error)}")
            continue
        missing.extend(f"{night.name}: {reason}" for reason in night.missing)
        nights.append(night)
    made = {"lines": lines, "url": None, "preview": None, "missing": missing}
    if not nights:
        return made
    try:
        previewed = publish(nights, records, day, root, history, run_url, missing)
    except Exception as error:   # deliberate: the text push goes out whatever the overview does wrong
        print(f"The overview failed: {type(error).__name__}: {short(error)}")
        missing.append(short(error))
        return made
    base = OVERVIEW_URL.format(day=day.isoformat())
    made.update(url=base + "index.html", preview=base + "preview.jpg" if previewed else None)
    return made


def overview_root(args):
    if args.overview:
        return args.overview
    return SERVED if args.state.resolve() == STATE.resolve() else args.state.parent / "overview"


def touches_real_data(args, root):
    """True for a trial (--no-push or an own --state) that would write the real history, explanations or served folder."""
    real_history = args.state.parent.resolve() == STATE.parent.resolve()
    if args.no_push:
        return real_history or root.resolve() == SERVED.resolve()
    return real_history and args.state.resolve() != STATE.resolve()


def night_overview(args, games, results_by_game, state, areas, before, started, day, root, run_url):
    """overview() for main: never raises, and a trial never writes the real data."""
    none = {"lines": {}, "url": None, "preview": None}
    if touches_real_data(args, root):
        return none | {"missing": ["Probelauf würde echte Daten schreiben (eigenes --state und --overview nötig)"]}
    try:
        return overview(games, results_by_game, state, areas, before, started, day, root, args.state.parent / "drives",
                        run_url=run_url)
    except Exception as error:   # deliberate: the text push goes out whatever the overview does wrong
        print(f"The overview failed: {type(error).__name__}: {short(error)}")
        return none | {"missing": [short(error)]}


def with_progress(text, lines):
    """The progress of each game at the end of its line."""
    starts = {f"{GAMES[game]}: ": line for game, line in lines.items()}
    return "\n".join(next((f"{row} · {line}" for start, line in starts.items() if row.startswith(start)), row)
                     for row in text.split("\n"))


def overview_note(made, served, root):
    """The push's last line about the overview, or None when all of it is there."""
    missing = "; ".join(made["missing"])
    if not made["url"]:
        return f"Übersicht fehlt: {missing or 'unbekannt'}"
    local = None if served else f"Übersicht nur lokal: {root}"
    partly = f"In der Übersicht fehlt: {missing}" if missing else None
    return "\n".join(note for note in (local, partly) if note) or None


def parse_args(argv):
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("-f", dest="fields", action="append", default=[], metavar="KEY=VALUE", help="an input for `gh workflow run`")
    ap.add_argument("--ref", default="main", help="the branch whose workflow and area lists are used (default main)")
    ap.add_argument("--state", type=Path, default=STATE, help=f"the state file (default {STATE})")
    ap.add_argument("--overview", type=Path, help=f"where the night's page goes (default {SERVED}; with another --state, overview/ beside it)")
    ap.add_argument("--title-prefix", default="", help='put this before the push title, e.g. "Probelauf · " (trials)')
    ap.add_argument("--explain-only", action="store_true",
                    help="only add the explanations the last night lacks and rebuild its page (--state names the night)")
    ap.add_argument("--no-push", action="store_true", help="print the push instead of sending it (trials)")
    for game in GAMES:
        ap.add_argument(f"--{game}-areas", type=int, default=AREAS_PER_NIGHT[game], help=f"areas of {game} tonight")
    return ap.parse_args(argv)


def main(argv):
    args = parse_args(argv)
    if args.explain_only:
        return late_explanations(args.state.parent)
    extra = args.fields
    game = dict(pair.split("=", 1) for pair in extra).get("game", "both")
    games = list(GAMES) if game == "both" else [game]
    day = date.today()
    state = load_state(args.state)
    areas = {name: load_areas(name, args.ref) for name in games}
    plan = {name: pick(keys, state.get(name, {}), getattr(args, f"{name}_areas"), no_route_keys(state, name, keys)) if keys else None
            for name, keys in areas.items()}
    before = {name: fingerprints(name) for name in games}
    print(f"Starting the patrol for {', '.join(games)}: " + "; ".join(f"{name} {';'.join(keys or ['fixed centre'])}" for name, keys in plan.items()))
    send = (lambda title, text, priority, tags, link=None, attach=None: print(f"[no push] {title}\n{text}\n{link or ''} {attach or ''}")) if args.no_push else push
    started = datetime.now(timezone.utc).isoformat(timespec="seconds")
    try:
        run_id = start([f"{k}={v}" for k, v in dispatch_fields(plan, day).items()] + extra, args.ref)
    except (RuntimeError, ValueError, OSError, subprocess.TimeoutExpired) as error:
        send(args.title_prefix + "Patrouille: nicht gestartet", str(error), 4, ["warning"])
        return 1
    link = f"https://github.com/{REPO}/actions/runs/{run_id}"
    print(f"Started: {link}")
    jobs = wait(run_id)
    if jobs is None:
        send(args.title_prefix + "Patrouille: hängt", "Nach 4,5 Stunden noch nicht fertig.", 4, ["warning"], link)
        return 1
    title, text, priority, tags, results_by_game = report(run_id, jobs, before, games, areas, state, day)
    save_state(args.state, state)   # before the push: a failed push must not repeat tonight's areas
    automation = automation_lines(games, state, day, dry_run=args.no_push)   # a trial only prints what it would do
    root = overview_root(args)
    made = night_overview(args, games, results_by_game, state, areas, before, started, day, root, link)
    served = root.resolve() == SERVED.resolve()
    note = overview_note(made, served, root)
    text = "\n".join([with_progress(text, made["lines"]), *automation, *([note] if note else [])])
    send(args.title_prefix + title, text, priority, tags, made["url"] if served and made["url"] else link,
         made["preview"] if served else None)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
