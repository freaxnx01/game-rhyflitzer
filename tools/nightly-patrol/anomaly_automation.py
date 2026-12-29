#!/usr/bin/env python3
"""Anomaly automation, stage A (docs/superpowers/specs/2026-12-29-anomaly-automation-design.md): no AI, no new issues.

Runs after the nightly patrol (imported by nightly_patrol.py, installed next to it in ~/bin/) or by hand:

    anomaly_automation.py --dry-run --game zuerich     prints the planned actions, changes nothing
    anomaly_automation.py                              applies them to the service (both games)

1. link repeats    an open patrol finding next to a finding of the same game and kind that has an issue/PR link takes that
                   link (in-progress), or is marked "again near ..., fixed by ..." (stays open: a regression for a human)
2. notice fixes    in-progress findings whose link is a merged PR / closed issue become `verifying` (not planned: wontfix)
3. confirm fixes   `verifying` findings whose area had CONFIRM_NIGHTS clean patrols since, and were not seen, become `fixed`

The pure planning functions are tested in tests/test_anomaly_automation.py; the I/O (service, gh) is at the bottom.
The token comes from $ANOMALY_TOKEN or ~/services/anomaly-receiver/.env and is never printed or logged.
"""
import argparse
import json
import math
import os
import re
import shlex
import subprocess
import sys
import urllib.parse
import urllib.request
from collections import Counter
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

LINK_RADIUS = 40        # m: a finding this close to a linked one of the same game and kind is the same defect
CONFIRM_NIGHTS = 2      # clean patrols of the finding's area after "verifying" before it counts as fixed

REPO = "freaxnx01/game-rhyflitzer"
GAMES = {"zuerich": "Zürich", "hochrhein": "Hochrhein"}
SERVICE = os.environ.get("ANOMALY_SERVICE", "http://127.0.0.1:8788")
ENV_FILE = Path.home() / "services/anomaly-receiver/.env"
STATE = Path.home() / ".local/state/rhyflitzer-patrol/areas.json"
AREAS_PATH = "tools/nightly-patrol/areas-{game}.json"
AREAS_DIR_ENV = "PATROL_AREAS_DIR"   # same switch as nightly_patrol.py: a folder with the area files instead of the main branch
LINK_URL = re.compile(r"^https://github\.com/[^/]+/[^/]+/(pull|issues)/\d+$")
# what a line of the summary says, in this order: (action tag, the words after the count)
PARTS = (("linked", "zugeordnet"), ("verifying", "in Prüfung"), ("confirmed", "behoben bestätigt"),
         ("wontfix", "nicht geplant"), ("again", "wieder da"))


# --- pure: geometry and small helpers -----------------------------------------------------------------------------------

def area_of(pose, areas):
    """The "cx,cz" key of the area centre nearest to the pose within the area list's radius, None outside all
    (the same rule as area_of in .claude/skills/anomaly-service/scripts/anomaly.py)."""
    radius = areas["radius_m"]
    best = min(areas["areas"], key=lambda a: (a["cx"] - pose["x"]) ** 2 + (a["cz"] - pose["z"]) ** 2, default=None)
    if best is None or (best["cx"] - pose["x"]) ** 2 + (best["cz"] - pose["z"]) ** 2 > radius ** 2:
        return None
    return f"{best['cx']},{best['cz']}"


def distance(a, b):
    return math.hypot(a["pose"]["x"] - b["pose"]["x"], a["pose"]["z"] - b["pose"]["z"])


def resolution_of(record):
    return record.get("resolution") or {}


def day_of(stamp):
    return (stamp or "")[:10]


def action(record, status, cause, tag, fix="", link=""):
    return {"fingerprint": record["fingerprint"], "game": record["game"], "status": status, "cause": cause,
            "fix": fix, "link": link, "tag": tag}


# --- pure: the three steps ----------------------------------------------------------------------------------------------

def link_repeats(records):
    """Step 1. Open patrol findings within LINK_RADIUS of a linked finding (same game and kind, in-progress or fixed):
    the nearest one decides. Manual reports are never touched. A finding already marked "again near" is not marked twice."""
    linked = [r for r in records if r["status"] in ("in-progress", "fixed") and resolution_of(r).get("link")]
    actions = []
    for record in sorted((r for r in records if r["status"] == "open" and r.get("source") == "patrol"), key=lambda r: r["fingerprint"]):
        near = [(distance(record, other), other["fingerprint"], other) for other in linked
                if other["game"] == record["game"] and other["kind"] == record["kind"]]
        near = sorted(item for item in near if item[0] <= LINK_RADIUS)
        if near:
            planned = link_action(record, near[0][2])
            if resolution_of(record).get("cause") != planned["cause"] or planned["status"] != "open":
                actions.append(planned)
    return actions


def link_action(record, neighbour):
    link = resolution_of(neighbour)["link"]
    if neighbour["status"] == "in-progress":
        return action(record, "in-progress", f"same place and kind as {neighbour['fingerprint']}", "linked", link=link)
    return action(record, "open", f"again near {neighbour['fingerprint']}, fixed by {link}", "again")


def links_of(records):
    """The distinct issue/PR links of the in-progress findings (what `gh` has to read), in first-seen order."""
    return list(dict.fromkeys(resolution_of(r)["link"] for r in records if r["status"] == "in-progress" and resolution_of(r).get("link")))


def notice_fixes(records, link_state):
    """Step 2. `link_state` maps a link to merged / closed-completed / closed-not-planned / open."""
    actions = []
    for record in sorted((r for r in records if r["status"] == "in-progress"), key=lambda r: r["fingerprint"]):
        link = resolution_of(record).get("link")
        state = link_state.get(link)
        cause = resolution_of(record).get("cause", "")
        if state in ("merged", "closed-completed"):
            actions.append(action(record, "verifying", cause, "verifying", fix=link, link=link))
        elif state == "closed-not-planned":
            actions.append(action(record, "wontfix", cause, "wontfix", link=link))
    return actions


def clean_nights_after(nights, day):
    return sum(1 for night in nights if night > day) if isinstance(nights, list) else 0


def confirm_fixes(records, area_lists, state, today):
    """Step 3. A verifying finding becomes fixed when its area had CONFIRM_NIGHTS clean nights strictly after the day it went
    verifying (resolution.at) and the finding was not seen since. In doubt (no area, no list, old state shape) it stays."""
    actions = []
    for record in sorted((r for r in records if r["status"] == "verifying"), key=lambda r: r["fingerprint"]):
        since = day_of(resolution_of(record).get("at"))
        areas = area_lists.get(record["game"])
        area = area_of(record["pose"], areas) if areas else None
        nights = [n for n in (state.get(record["game"], {}).get(area) or []) if n <= today.isoformat()] if area and since else []
        if since and clean_nights_after(nights, since) >= CONFIRM_NIGHTS and day_of(record.get("last_seen")) <= since:
            resolution = resolution_of(record)
            actions.append(action(record, "fixed", f"not seen in {CONFIRM_NIGHTS} clean nights after {since}", "confirmed",
                                  fix=resolution.get("fix", ""), link=resolution.get("link", "")))
    return actions


def first_seen_within(record, now, window=timedelta(hours=24)):
    """True when the record's first_seen lies in the `window` before `now` (an unreadable or missing stamp is not)."""
    try:
        stamp = datetime.fromisoformat(record["first_seen"])
    except (KeyError, TypeError, ValueError):
        return False
    return stamp.tzinfo is not None and now - window <= stamp <= now


def unlinked(records, actions, now):
    """Open patrol findings without a link that this run did not touch and that the patrol first saw in the last 24 hours
    before `now`: tonight's new findings, not the whole backlog."""
    touched = {a["fingerprint"] for a in actions}
    return sum(1 for r in records if r["status"] == "open" and r.get("source") == "patrol" and not resolution_of(r).get("link")
               and r["fingerprint"] not in touched and first_seen_within(r, now))


def plan(records, link_state, area_lists, state, today, now):
    """(all planned actions, number of unlinked new findings) for one game's records, from one snapshot."""
    actions = link_repeats(records) + notice_fixes(records, link_state) + confirm_fixes(records, area_lists, state, today)
    return actions, unlinked(records, actions, now)


def summary_line(game_name, actions, new):
    counts = Counter(a["tag"] for a in actions)
    parts = [f"{counts[tag]} {words}" for tag, words in PARTS if counts[tag]]
    if new:
        parts.append(f"{new} neu")
    return f"{game_name}: " + (" · ".join(parts) if parts else "nichts zugeordnet")


def describe(act):
    return f"{act['fingerprint']}\t{act['tag']}\t-> {act['status']}\t{act['cause']}\t{act['link'] or act['fix']}".rstrip()


# --- I/O: the service ---------------------------------------------------------------------------------------------------

def token():
    if os.environ.get("ANOMALY_TOKEN"):
        return os.environ["ANOMALY_TOKEN"]
    for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
        if line.startswith("ANOMALY_TOKEN="):
            return line.split("=", 1)[1].strip()
    raise RuntimeError(f"no ANOMALY_TOKEN in {ENV_FILE}")


def call(path, body=None):
    ask = urllib.request.Request(SERVICE + path, data=None if body is None else json.dumps(body).encode(),
                                 method="GET" if body is None else "POST", headers={"Authorization": f"Bearer {token()}"})
    if body is not None:
        ask.add_header("Content-Type", "application/json")
    with urllib.request.urlopen(ask, timeout=30) as answer:
        return json.load(answer)


def fetch_records(game):
    return call("/reports?" + urllib.parse.urlencode({"game": game}))


def apply(actions):
    """Post each action as the record's resolution; a refusal of one record does not stop the rest, the first error is raised at the end."""
    first = None
    for act in actions:
        body = {key: act[key] for key in ("status", "cause", "fix", "link")}
        try:
            call(f"/reports/{urllib.parse.quote(act['fingerprint'], safe='')}/resolution", body)
        except OSError as error:   # urllib's HTTPError and URLError are OSErrors
            first = first or error
    if first:
        raise first


# --- I/O: GitHub and the area lists -------------------------------------------------------------------------------------

def gh_command():
    return shlex.split(os.environ.get("PATROL_GH", "gh"))


def gh(args, command=None):
    done = subprocess.run([*(command or gh_command()), *args], capture_output=True, text=True, timeout=120, cwd=Path.home())
    if done.returncode:
        raise RuntimeError(done.stderr.strip().splitlines()[-1] if done.stderr.strip() else f"gh exit {done.returncode}")
    return done.stdout


def link_state(url, command=None):
    """merged / closed-completed / closed-not-planned / open for one issue or PR URL (anything unclear is `open`)."""
    match = LINK_URL.match(url or "")
    if not match:
        return "open"
    if match.group(1) == "pull":
        return "merged" if json.loads(gh(["pr", "view", url, "--json", "state"], command)).get("state") == "MERGED" else "open"
    issue = json.loads(gh(["issue", "view", url, "--json", "state,stateReason"], command))
    if issue.get("state") != "CLOSED":
        return "open"
    return {"COMPLETED": "closed-completed", "NOT_PLANNED": "closed-not-planned"}.get(issue.get("stateReason"), "open")


def link_states(urls, command=None):
    """{url: state}; an unreadable link is skipped, but a bad token (401) stops the whole step: GitHub auth has no fallback."""
    states = {}
    for url in urls:
        try:
            states[url] = link_state(url, command)
        except (RuntimeError, ValueError, subprocess.TimeoutExpired) as error:
            if "401" in str(error) or "Bad credentials" in str(error):
                raise RuntimeError(f"GitHub token rejected: {error}") from error
            print(f"Link {url} not readable, left as it is: {error}")
    return states


def load_area_list(game, command=None):
    folder = os.environ.get(AREAS_DIR_ENV)
    path = AREAS_PATH.format(game=game)
    if folder:
        return json.loads((Path(folder) / Path(path).name).read_text(encoding="utf-8"))
    return json.loads(gh(["api", "-H", "Accept: application/vnd.github.raw", f"repos/{REPO}/contents/{path}?ref=main"], command))


def read_state(path=STATE):
    """The patrol's state file; the old one-date shape is read as one-entry lists. Missing or unreadable means no history."""
    try:
        raw = json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return {game: {key: [days] if isinstance(days, str) else days for key, days in done.items()}
            for game, done in raw.items() if game in GAMES and isinstance(done, dict)}


# --- the run ------------------------------------------------------------------------------------------------------------

def run(games, state, today, dry_run, command=None, now=None):
    """Plan (and, unless dry_run, apply) the three steps for each game; the summary lines, one per game.
    A dry run prints every planned action and posts nothing."""
    lines = []
    for game in games:
        records = fetch_records(game)
        states = link_states(links_of(records), command)
        areas = {game: load_area_list(game, command)}
        actions, new = plan(records, states, areas, state, today, now or datetime.now(timezone.utc))
        if dry_run:
            print(f"== {game}: {len(records)} records, {len(actions)} planned actions")
            for act in actions:
                print(describe(act))
        else:
            apply(actions)
        lines.append(summary_line(GAMES[game], actions, new))
    return lines


def main(argv):
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--dry-run", action="store_true", help="print the planned actions, change nothing")
    ap.add_argument("--game", choices=[*GAMES, "both"], default="both")
    ap.add_argument("--state", type=Path, default=STATE, help=f"the patrol's state file (default {STATE})")
    args = ap.parse_args(argv)
    games = list(GAMES) if args.game == "both" else [args.game]
    for line in run(games, read_state(args.state), date.today(), args.dry_run):
        print(line)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
