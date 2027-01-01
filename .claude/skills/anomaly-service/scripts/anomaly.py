#!/usr/bin/env python3
"""The anomaly service from the command line: stats, list, show, png, resolve, health, stale, aftershot.

The token is read from ~/services/anomaly-receiver/.env (or $ANOMALY_TOKEN) into memory only and never printed.
Pure parts (area_of, matches, stats, stale, list_line, public_repro) are tested in tests/test_anomaly_skill.py.
"""
import argparse
import hashlib
import json
import os
import re
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter
from datetime import date
from pathlib import Path

SERVICE = os.environ.get("ANOMALY_SERVICE", "https://anomaly.home.freaxnx01.ch")
ENV_FILE = Path.home() / "services/anomaly-receiver/.env"
STATE = Path.home() / ".local/state/rhyflitzer-patrol/areas.json"
LIVE = "https://freax.games/game-rhyflitzer/"
REPO = "freaxnx01/game-rhyflitzer"
OPEN = {"open", "regressed", "in-progress"}
STATUSES = ("open", "in-progress", "verifying", "fixed", "wontfix", "duplicate")


# --- pure ---------------------------------------------------------------------------------------------------------

def area_of(pose, areas):
    """The "cx,cz" key of the area centre nearest to the pose within the area list's radius, None outside all."""
    radius = areas["radius_m"]
    best = min(areas["areas"], key=lambda a: (a["cx"] - pose["x"]) ** 2 + (a["cz"] - pose["z"]) ** 2, default=None)
    if best is None or (best["cx"] - pose["x"]) ** 2 + (best["cz"] - pose["z"]) ** 2 > radius ** 2:
        return None
    return f"{best['cx']},{best['cz']}"


def stats(records):
    """{game: {status: count}}, both sorted."""
    counts = {}
    for item in records:
        counts.setdefault(item["game"], Counter())[item["status"]] += 1
    return {game: dict(sorted(counts[game].items())) for game in sorted(counts)}


def newest_night(nights):
    """The newest clean night of a state entry: a list of dates (oldest first) or, in an old file, one date."""
    if isinstance(nights, list):
        return nights[-1] if nights else None
    return nights


def stale(records, areas_by_game, state):
    """Open patrol findings whose area the nightly patrol drove cleanly on a later day than the finding's last sighting:
    candidates for "not seen again". Each: the record plus `area` and `patrolled` (the area's last clean night)."""
    found = []
    for item in records:
        if item["status"] not in OPEN or item.get("source") != "patrol" or item["game"] not in areas_by_game:
            continue
        area = area_of(item["pose"], areas_by_game[item["game"]])
        patrolled = newest_night(state.get(item["game"], {}).get(area)) if area else None
        if patrolled and patrolled > item["last_seen"][:10]:
            found.append({**item, "area": area, "patrolled": patrolled})
    return found


def matches(reference, fingerprints):
    """The fingerprints whose sha256 hex starts with the reference, the 8-hex "Fund" key of the patrol page (its first 16 hex).
    A leading `#` and `f-` are dropped, case is ignored. ValueError unless 4 to 16 hex digits remain."""
    digits = re.sub(r"^#?(f-)?", "", reference.strip().lower())
    if not re.fullmatch(r"[0-9a-f]{4,16}", digits):
        raise ValueError(f"'{reference}' is neither a fingerprint nor a reference of 4 to 16 hex digits")
    return [f for f in fingerprints if hashlib.sha256(f.encode("utf-8", "replace")).hexdigest().startswith(digits)]


def list_line(item):
    """One record as `list` prints it. A finding may come without a text (null)."""
    return (f"{item['fingerprint']}\t{item['status']}\tseen {item['seen']}\tlast {item['last_seen'][:16]}"
            f"\t{(item['text'] or '')[:80]}")


def public_repro(item):
    """The record's repro link on the live site (the patrol's links point at its runner's random local port)."""
    if not item.get("repro"):
        return None
    url = urllib.parse.urlsplit(item["repro"])
    page = "poc/webgpu-zuerich/" if "/poc/webgpu-zuerich/" in url.path else "index.html"
    return f"{LIVE}{page}?{url.query}"


# --- service ------------------------------------------------------------------------------------------------------

def token():
    if os.environ.get("ANOMALY_TOKEN"):
        return os.environ["ANOMALY_TOKEN"]
    for line in ENV_FILE.read_text().splitlines():
        if line.startswith("ANOMALY_TOKEN="):
            return line.split("=", 1)[1].strip()
    sys.exit(f"No ANOMALY_TOKEN in {ENV_FILE}")


def call(path, body=None, auth=True, raw=False):
    request = urllib.request.Request(SERVICE + path, data=None if body is None else json.dumps(body).encode(),
                                     method="GET" if body is None else "POST")
    if body is not None:
        request.add_header("Content-Type", "application/json")
    if auth:
        request.add_header("Authorization", f"Bearer {token()}")
    with urllib.request.urlopen(request, timeout=30) as response:
        data = response.read()
    return data if raw else json.loads(data)


def records(game=None, status=None):
    query = urllib.parse.urlencode({k: v for k, v in (("game", game), ("status", status)) if v})
    return call("/reports" + (f"?{query}" if query else ""))


def quoted(fingerprint):
    return urllib.parse.quote(fingerprint, safe="")


def area_lists():
    """{game: area list} from the repo's main branch (the nightly patrol's own lists)."""
    out = {}
    for game in ("zuerich", "hochrhein"):
        text = subprocess.run(["git", "show", f"origin/main:tools/nightly-patrol/areas-{game}.json"],
                              capture_output=True, text=True, check=True).stdout
        out[game] = json.loads(text)
    return out


# --- commands -----------------------------------------------------------------------------------------------------

def cmd_stats(args):
    table = stats(records(args.game))
    for game, counts in table.items():
        total = sum(counts.values())
        print(f"{game}: {total} · " + ", ".join(f"{status} {n}" for status, n in counts.items()))


def cmd_list(args):
    for item in records(args.game, args.status)[: args.limit]:
        print(list_line(item))


def fail(message):
    print(message, file=sys.stderr)
    sys.exit(1)


def resolve_fingerprint(given, list_fingerprints):
    """A fingerprint (contains `:`) as it is, a reference looked up in list_fingerprints(); else a message and exit 1."""
    if ":" in given:
        return given
    try:
        found = matches(given, list_fingerprints())
    except ValueError as error:
        fail(str(error))
    if not found:
        fail(f"No finding matches {given}.")
    if len(found) > 1:
        fail(f"{given} is ambiguous, {len(found)} findings match:\n" + "\n".join(found))
    return found[0]


def fingerprint_arg(args):
    return resolve_fingerprint(args.fingerprint, lambda: [item["fingerprint"] for item in records()])


def cmd_show(args):
    print(json.dumps(call(f"/reports/{quoted(fingerprint_arg(args))}"), indent=2, ensure_ascii=False))


def cmd_png(args):
    fingerprint = fingerprint_arg(args)
    try:
        data = call(f"/reports/{quoted(fingerprint)}/png", raw=True)
    except urllib.error.HTTPError as error:
        if error.code != 404:
            raise
        sys.exit(f"no picture stored for {fingerprint}")
    Path(args.out).write_bytes(data)
    print(args.out)


def cmd_resolve(args):
    body = {"status": args.status, "cause": args.cause or "", "fix": args.fix or "", "link": args.link or ""}
    for fingerprint in args.fingerprints:
        print(fingerprint, call(f"/reports/{quoted(fingerprint)}/resolution", body).get("status"))


def cmd_health(args):
    print("health:", call("/health", auth=False))
    try:
        call("/reports/check%3Atoken%3A0")
    except urllib.error.HTTPError as error:
        print("token:", {404: "ok", 401: "WRONG"}.get(error.code, f"HTTP {error.code}"))
    for origin in ("https://freax.games", "https://github.freaxnx01.ch", "https://rhyflitzer.ch"):
        request = urllib.request.Request(SERVICE + "/report", method="OPTIONS", headers={
            "Origin": origin, "Access-Control-Request-Method": "POST"})
        with urllib.request.urlopen(request, timeout=15) as response:
            print(f"CORS {origin}:", "ok" if response.headers.get("Access-Control-Allow-Origin") == origin else "BLOCKED")


def cmd_stale(args):
    state = json.loads(STATE.read_text()) if STATE.is_file() else {}
    for item in stale(records(args.game), area_lists(), state):
        print(f"{item['fingerprint']}\tlast seen {item['last_seen'][:10]}\tarea {item['area']} clean on {item['patrolled']}"
              f"\t{public_repro(item) or ''}")


def gpu_browser_helper():
    """tests/gpu_browser.py of this checkout: the one way to a shared GPU browser."""
    tests = str(Path(__file__).resolve().parents[4] / "tests")
    if tests not in sys.path:
        sys.path.insert(0, tests)
    import gpu_browser
    return gpu_browser


def take_picture(chromium, link, path, wait_s):
    """One screenshot on the first free GPU browser (PW_CDP_ENDPOINT, then PW_CDP_FALLBACKS), leased for the whole shot (#2458)."""
    with gpu_browser_helper().leased_endpoint(os.environ) as endpoint:
        browser = chromium.connect_over_cdp(endpoint)
        page = browser.new_context(viewport={"width": 1920, "height": 1080}).new_page()
        page.goto(link, wait_until="load", timeout=120000)
        page.wait_for_timeout(wait_s * 1000)
        page.screenshot(path=str(path))
        page.context.close()


def cmd_aftershot(args):
    """Before (the stored PNG) and after (the live site at the repro pose, GPU browser) side by side in one JPEG."""
    from playwright.sync_api import sync_playwright   # the repo's test venv; only this command needs it
    item = call(f"/reports/{quoted(args.fingerprint)}")
    link = public_repro(item)
    if not link:
        sys.exit("The record has no repro link.")
    out = Path(args.out)
    before, after = out.with_suffix(".before.png"), out.with_suffix(".after.png")
    has_before = bool(item.get("png"))   # older findings were stored without a screenshot
    if has_before:
        before.write_bytes(call(f"/reports/{quoted(args.fingerprint)}/png", raw=True))
    with sync_playwright() as p:
        take_picture(p.chromium, link, after, args.wait)
    if has_before:
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(before), "-i", str(after), "-filter_complex",
                        "[0]scale=960:-1[a];[1]scale=960:-1[b];[a][b]hstack", "-q:v", "3", str(out)], check=True)
    else:
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(after), "-vf", "scale=960:-1", "-q:v", "3", str(out)], check=True)
    print(out, link, "" if has_before else "(no stored before picture: after only)")


def main(argv):
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    sub = ap.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("stats"); s.add_argument("--game"); s.set_defaults(run=cmd_stats)
    s = sub.add_parser("list"); s.add_argument("--game"); s.add_argument("--status"); s.add_argument("--limit", type=int, default=50); s.set_defaults(run=cmd_list)
    s = sub.add_parser("show"); s.add_argument("fingerprint", help="fingerprint or 4-16 hex reference"); s.set_defaults(run=cmd_show)
    s = sub.add_parser("png"); s.add_argument("fingerprint", help="fingerprint or 4-16 hex reference"); s.add_argument("out"); s.set_defaults(run=cmd_png)
    s = sub.add_parser("resolve"); s.add_argument("fingerprints", nargs="+"); s.add_argument("--status", required=True, choices=STATUSES)
    s.add_argument("--cause"); s.add_argument("--fix"); s.add_argument("--link"); s.set_defaults(run=cmd_resolve)
    s = sub.add_parser("health"); s.set_defaults(run=cmd_health)
    s = sub.add_parser("stale"); s.add_argument("--game"); s.set_defaults(run=cmd_stale)
    s = sub.add_parser("aftershot"); s.add_argument("fingerprint"); s.add_argument("out"); s.add_argument("--wait", type=int, default=40)
    s.set_defaults(run=cmd_aftershot)
    args = ap.parse_args(argv)
    args.run(args)


if __name__ == "__main__":
    main(sys.argv[1:])
