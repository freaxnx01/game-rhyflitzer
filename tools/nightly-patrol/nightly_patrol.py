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
import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
import time
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from urllib import request as urlrequest
from urllib.parse import quote, urlencode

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


def post_text(title, text, priority, tags, link):
    body = {"topic": NTFY_TOPIC, "title": title, "message": text, "priority": priority, "tags": tags}
    if link:
        body["click"] = link
    ask = urlrequest.Request(NTFY, data=json.dumps(body).encode("utf-8"), headers={"Authorization": ntfy_login()})
    with urlrequest.urlopen(ask, timeout=20) as answer:
        print(f"Pushed to ntfy (HTTP {answer.status}): {title}")


def put_picture(title, text, priority, tags, link, image):
    """The push with the picture as ntfy attachment: PUT the JPEG, the texts as query parameters (umlauts arrive intact)."""
    query = {"title": title, "message": text, "priority": priority, "tags": ",".join(tags), "filename": "neue-funde.jpg"}
    if link:
        query["click"] = link
    ask = urlrequest.Request(f"{NTFY}{NTFY_TOPIC}?{urlencode(query)}", data=image, method="PUT",
                             headers={"Authorization": ntfy_login(), "Content-Type": "image/jpeg"})
    with urlrequest.urlopen(ask, timeout=60) as answer:
        print(f"Pushed to ntfy with a picture of {len(image) // 1024} KB (HTTP {answer.status}): {title}")


def push(title, text, priority, tags, link=None, image=None):
    """Send one push, trying three times; the last error is raised, so systemd marks the run as failed. A picture that
    cannot be sent (two tries) never stops the text: the push goes out without it."""
    for left in (2, 1, 0):
        try:
            if image and left:
                try:
                    return put_picture(title, text, priority, tags, link, image)
                except (OSError, ValueError, subprocess.SubprocessError) as error:
                    print(f"The picture push failed, {left - 1} tries left: {type(error).__name__} {getattr(error, 'code', '')}")
                    if left == 1:
                        image = None
                    else:
                        time.sleep(10)
                        continue
            return post_text(title, text, priority, tags, link)
        except (OSError, ValueError, subprocess.SubprocessError) as error:
            print(f"The push failed, {left} tries left: {type(error).__name__} {getattr(error, 'code', '')}")
            if not left:
                raise
            time.sleep(30)


# --- the picture of the night's new findings -----------------------------------------------------------------------------

TILES = 12
TILE_W, TILE_H, CAPTION_H, COLUMNS = 320, 180, 30, 3
KEEP_DAYS = 30


def caption(record):
    """"Zürich · road · Strasse 7 / Ecke": game, kind and a short place from the finding's text."""
    place = " ".join(str(record.get("text") or "").split())
    return f"{GAMES.get(record['game'], record['game'])} · {record['kind']}" + (f" · {place[:40]}" if place else "")


def pick_tiles(new, limit=TILES):
    """(records for the sheet, number of findings left out). `new` is {game: [records]}; the games take turns so one cannot fill the sheet,
    findings without a screenshot are only counted."""
    queues = [[r for r in sorted(records, key=lambda r: (r["kind"], r["fingerprint"])) if r.get("png")] for records in new.values()]
    total = sum(len(records) for records in new.values())
    tiles = []
    while any(queues) and len(tiles) < limit:
        for queue in queues:
            if queue and len(tiles) < limit:
                tiles.append(queue.pop(0))
    return tiles, total - len(tiles)


def is_black(data):
    """True for a (nearly) black screenshot, which says nothing on a phone; False when it cannot tell (no Pillow, not an image)."""
    try:
        from io import BytesIO
        from PIL import Image, ImageStat
        with Image.open(BytesIO(data)) as shot:
            return ImageStat.Stat(shot.convert("L").resize((64, 36))).mean[0] < 6
    except Exception:   # noqa: BLE001
        return False


def caption_font(size=13):
    """A font with umlauts: DejaVu or Liberation when installed, else Pillow's own."""
    from PIL import ImageFont
    for path in ("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf"):
        try:
            return ImageFont.truetype(path, size)
        except OSError:
            continue
    return ImageFont.load_default(size)


def sheet_with_pillow(items, more):
    from io import BytesIO
    from PIL import Image, ImageDraw
    rows = -(-len(items) // COLUMNS)
    footer = 28 if more else 0
    sheet = Image.new("RGB", (COLUMNS * TILE_W, rows * (TILE_H + CAPTION_H) + footer), (20, 22, 28))
    draw, font = ImageDraw.Draw(sheet), caption_font()
    for index, (record, data) in enumerate(items):
        x, y = index % COLUMNS * TILE_W, index // COLUMNS * (TILE_H + CAPTION_H)
        with Image.open(BytesIO(data)) as shot:
            shot = shot.convert("RGB")
            shot.thumbnail((TILE_W, TILE_H))
            sheet.paste(shot, (x, y))
        text = caption(record)
        while len(text) > 8 and draw.textlength(text, font=font) > TILE_W - 10:
            text = text[:-2].rstrip() + "…"
        draw.text((x + 4, y + TILE_H + 8), text, fill=(235, 235, 235), font=font)
    if more:
        draw.text((6, rows * (TILE_H + CAPTION_H) + 8), f"+{more} weitere", fill=(255, 200, 80), font=font)
    for quality in (85, 70, 55, 40):
        out = BytesIO()
        sheet.save(out, "JPEG", quality=quality)
        if out.tell() < 900_000:
            break
    return out.getvalue()


def sheet_with_ffmpeg(items):
    """Without Pillow: ffmpeg tiles the screenshots, without captions (the push text names the games)."""
    with tempfile.TemporaryDirectory() as folder:
        for index, (_, data) in enumerate(items):
            (Path(folder) / f"t{index:02d}.png").write_bytes(data)
        target = Path(folder) / "sheet.jpg"
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(Path(folder) / "t%02d.png"), "-vf",
                        f"scale={TILE_W}:{TILE_H}:force_original_aspect_ratio=decrease,pad={TILE_W}:{TILE_H}:(ow-iw)/2:(oh-ih)/2,tile={COLUMNS}x{-(-len(items) // COLUMNS)}",
                        "-frames:v", "1", "-q:v", "6", str(target)], check=True, capture_output=True, timeout=120)
        return target.read_bytes()


def make_sheet(items, more):
    """The sheet as JPEG bytes (Pillow, else ffmpeg), or None: a failed sheet never stops the push."""
    for build in (lambda: sheet_with_pillow(items, more), lambda: sheet_with_ffmpeg(items)):
        try:
            return build()
        except Exception as error:   # noqa: BLE001 - any failure of the picture is only logged
            print(f"No contact sheet this way: {type(error).__name__} {error}")
    return None


def night_sheet(before, after, folder, day):
    """The contact sheet of the night's new findings (all games), also kept in `folder` as <day>.jpg for KEEP_DAYS days; None when there is
    nothing new or no picture could be made. `before`/`after` are {game: fingerprint set or None}."""
    try:
        new = {}
        for game, was in before.items():
            now = after.get(game)
            if was is None or now is None:
                continue
            new[game] = [r for r in reports(game) if r["fingerprint"] in now - was]
        if not any(new.values()):
            return None
        candidates, _ = pick_tiles(new, 2 * TILES)   # spare ones: a black screenshot is skipped, not shown
        items = []
        for tile in candidates:
            if len(items) == TILES:
                break
            try:
                data = fetch_png(tile["fingerprint"])
            except (OSError, ValueError):
                continue
            if not is_black(data):
                items.append((tile, data))
        more = sum(len(records) for records in new.values()) - len(items)
        data = make_sheet(items, more) if items else None
        if data:
            folder.mkdir(parents=True, exist_ok=True)
            (folder / f"{day.isoformat()}.jpg").write_bytes(data)
            for old in folder.glob("*.jpg"):
                if old.stem < (day - timedelta(days=KEEP_DAYS)).isoformat():
                    old.unlink(missing_ok=True)
        return data
    except Exception as error:   # noqa: BLE001
        print(f"No picture of the new findings: {type(error).__name__} {error}")
        return None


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
            results.append({"centre": entry["centre"] or None, "ok": area_ok(entry["exit"], summary), "code": entry["exit"],
                            "status": area_status(entry["exit"], summary), "summary": summary})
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
    """The push (title, text, priority, tags). Marks the night's good areas in `state` (the caller saves it).
    New findings are named even when an area failed: the title then says "Problem" as well (#2794)."""
    lines, fine, new = [], True, 0
    for game in games:
        results_of = {ident[1]: job_results(run_id, game, ident[1]) for job in jobs if (ident := job_ident(job["name"])) and ident[0] == game}
        results = [result for shard in sorted(results_of) for result in results_of[shard]]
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
        return (f"Patrouille: {new} neue Funde, Problem" if new else "Patrouille: Problem"), text, 4, ["warning"]
    return (f"Patrouille: {new} neue Funde", text, 3, ["mag"]) if new else ("Patrouille: nichts Neues", text, 2, ["white_check_mark"])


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


def parse_args(argv):
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("-f", dest="fields", action="append", default=[], metavar="KEY=VALUE", help="an input for `gh workflow run`")
    ap.add_argument("--ref", default="main", help="the branch whose workflow and area lists are used (default main)")
    ap.add_argument("--state", type=Path, default=STATE, help=f"the state file (default {STATE})")
    ap.add_argument("--title-prefix", default="", help='put this before the push title, e.g. "Probelauf · " (trials)')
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
    plan = {name: pick(keys, state.get(name, {}), getattr(args, f"{name}_areas"), no_route_keys(state, name, keys)) if keys else None
            for name, keys in areas.items()}
    before = {name: fingerprints(name) for name in games}
    print(f"Starting the patrol for {', '.join(games)}: " + "; ".join(f"{name} {';'.join(keys or ['fixed centre'])}" for name, keys in plan.items()))
    send = (lambda title, text, priority, tags, link=None, image=None: print(f"[no push] {title}\n{text}\n{link or ''} picture: {len(image or b'')} bytes")) if args.no_push else push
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
    pushed = report(run_id, jobs, before, games, areas, state, day)
    save_state(args.state, state)   # before the push: a failed push must not repeat tonight's areas
    title, text, priority, tags = pushed
    text = "\n".join([text, *automation_lines(games, state, day, dry_run=args.no_push)])   # a trial only prints what it would do
    # the sheet of the new findings goes out whatever else the night had, a failed area included (#2794); with nothing new it is None
    image = night_sheet(before, {name: fingerprints(name) for name in games}, args.state.parent / "sheets", day)
    send(args.title_prefix + title, text, priority, tags, link, **({"image": image} if image else {}))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
