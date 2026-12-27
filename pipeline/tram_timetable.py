#!/usr/bin/env python3
"""Zürich PoC: the tram timetable of the TRL1 lines, cut out of the Swiss GTFS (#2723).

    systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 ./.venv/bin/python tram_timetable.py \
        --gtfs cache/gtfs/gtfs_fp2027_20261219.zip --monday 2027-01-11 \
        --lines ../poc/webgpu-zuerich/data/tram-lines.json --out ../poc/webgpu-zuerich/data/tram-timetable.json

Keeps the trips of the tram routes (route_type 900 of Verkehrsbetriebe Zürich, and Aargau Verkehr line 20) on the
four day types Monday-Thursday, Friday, Saturday and Sunday of the reference week, places each trip on the TRL1
line direction it fits best (its longest block of consecutive stops) and groups equal trips into patterns plus
start minutes (`TTT1`). It also writes `"timetable": "<name of --out>"` into the lines file, which is how the page
learns that the file exists. Re-baking the lines file drops that key again.

The zip (~140 MB, no access code) is downloaded by hand from https://data.opentransportdata.swiss/en/dataset/timetable-2027-gtfs2020
and read streaming, never unpacked. Run it under the memory cap; exit 137 means move the step to odroid-plus-pve,
never raise the cap.

Source: opentransportdata.swiss, terms of use https://opentransportdata.swiss/en/terms-of-use/ (clause 5.1
asks the URL to be cited as the source).
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import sys
import zipfile
from collections import Counter
from pathlib import Path

from timetable import (SOURCE, TERMS, _agency_ids, _calls, _feed, _stop_uics, _table, active_services, log)

FORMAT = "TTT1"
AGENCIES = {"Verkehrsbetriebe Zürich": None, "Aargau Verkehr AG": {"20"}}   # None = every line number in the file
TRAM_TYPE = "900"
DAY_TYPES = ((1, 2, 3, 4), (5,), (6,), (7,))
DAY_OFFSETS = (1, 4, 5, 6)      # Monday + n: a Tuesday, the Friday, the Saturday, the Sunday


def tram_routes(gtfs: zipfile.ZipFile, refs: set) -> dict:
    """GTFS route_id -> line number, for the tram routes (type 900) of the two agencies whose number is in `refs`."""
    allowed = {}
    for agency, only in AGENCIES.items():
        for agency_id in _agency_ids(gtfs, agency):
            allowed[agency_id] = only
    col, rows = _table(gtfs, "routes.txt")
    out = {}
    for row in rows:
        agency_id, ref = row[col["agency_id"]], row[col["route_short_name"]]
        if row[col["route_type"]] != TRAM_TYPE or agency_id not in allowed or ref not in refs:
            continue
        if allowed[agency_id] is None or ref in allowed[agency_id]:
            out[row[col["route_id"]]] = ref
    return out


def _collapse(stops: list) -> list:
    """(uic, index in `stops`) with consecutive stops of the same UIC counted once, the first one."""
    out: list = []
    for index, stop in enumerate(stops):
        if not out or out[-1][0] != stop["uic"]:
            out.append((stop["uic"], index))
    return out


def longest_block(calls: list, stops: list) -> tuple[int, int, int]:
    """(number of calls, index of the first call, position in the collapsed stop list) of the longest run of calls
    that are consecutive stops of the line. `calls` are (sequence, uic, arrival, departure), sorted; a gap in the
    sequence ends a block. Several equal blocks: the first."""
    collapsed = [uic for uic, _ in _collapse(stops)]
    best = (0, 0, 0)
    for first in range(len(calls)):
        for position in range(len(collapsed)):
            length = 0
            while (first + length < len(calls) and position + length < len(collapsed)
                   and calls[first + length][1] == collapsed[position + length]
                   and (length == 0 or calls[first + length][0] == calls[first + length - 1][0] + 1)):
                length += 1
            if length > best[0]:
                best = (length, first, position)
    return best


def _day_types(gtfs: zipfile.ZipFile, services: set, monday: dt.date) -> tuple[list, list]:
    """(dates, per day type the active services) of the reference week."""
    dates = [monday + dt.timedelta(days=offset) for offset in DAY_OFFSETS]
    return dates, [active_services(gtfs, services, date) for date in dates]


def _best_run(runs: list, calls: list) -> tuple | None:
    best, found = (0, 0, 0), None
    for run in runs:
        block = longest_block(calls, run["stops"])
        if block[0] > best[0]:
            best, found = block, run
    return None if found is None or best[0] < 2 else (found, best)


def _pattern_of(run: dict, block: tuple, calls: list, span: list) -> tuple[tuple, int]:
    """((stops, in, out, gaps), start minute) of one trip placed on `run`."""
    length, first, position = block
    shown = calls[first:first + length]
    collapsed = _collapse(run["stops"])
    stops = tuple(collapsed[position + k][1] for k in range(length))
    entering = int(position == 0 and shown[0][0] > span[0])
    leaving = int(position + length == len(collapsed) and shown[-1][0] < span[1])
    minutes = [departure // 60 for _, _, _, departure in shown]
    gaps = tuple(b - a for a, b in zip(minutes, minutes[1:]))
    return (run["id"], stops, entering, leaving, gaps), minutes[0]


def _patterns(tram_lines: dict, trips: dict, calls: dict, span: dict, trip_days: dict) -> tuple[dict, Counter]:
    by_ref: dict = {}
    for line in tram_lines["lines"]:
        by_ref.setdefault(line["ref"], []).append(line)
    grouped: dict = {}
    stats: Counter = Counter()
    for trip in sorted(trip_days):
        placed = _best_run(by_ref.get(trips[trip]["line"], []), sorted(calls.get(trip, [])))
        if placed is None:
            stats["dropped", tuple(sorted(trip_days[trip]))] += 1
            continue
        key, start = _pattern_of(placed[0], placed[1], sorted(calls[trip]), span[trip])
        for day in trip_days[trip]:
            grouped.setdefault(key, [[] for _ in DAY_TYPES])[day].append(start)
            stats["shown", day] += 1
    return grouped, stats


def _delta(starts: list) -> list:
    ordered = sorted(starts)
    return [ordered[0]] + [b - a for a, b in zip(ordered, ordered[1:])] if ordered else []


def _lines_out(tram_lines: dict, grouped: dict) -> list:
    out = []
    for line in tram_lines["lines"]:
        keys = sorted(key for key in grouped if key[0] == line["id"])
        if not keys:
            continue
        patterns = [{"stops": list(stops), "in": entering, "out": leaving, "gaps": list(gaps),
                     "starts": [_delta(starts) for starts in grouped[(lid, stops, entering, leaving, gaps)]]}
                    for lid, stops, entering, leaving, gaps in keys]
        out.append({"id": line["id"], "uics": [s["uic"] for s in line["stops"]], "patterns": patterns})
    return out


def cut(gtfs_path: Path, tram_lines: dict, monday: dt.date) -> dict:
    """The TTT1 timetable of the TRL1 tram lines in the week of `monday`, cut out of the GTFS zip."""
    gtfs_path = Path(gtfs_path)
    refs = {line["ref"] for line in tram_lines["lines"]}
    world_uics = {s["uic"] for line in tram_lines["lines"] for s in line["stops"]}
    log(f"cutting the tram timetable of week {monday} for line(s) {', '.join(sorted(refs))} from {gtfs_path.name}")
    with zipfile.ZipFile(gtfs_path) as gtfs:
        feed = _feed(gtfs, gtfs_path)
        route_lines = tram_routes(gtfs, refs)
        of_stop, _ = _stop_uics(gtfs, world_uics)
        col, rows = _table(gtfs, "trips.txt")
        trips = {row[col["trip_id"]]: {"line": route_lines[row[col["route_id"]]], "service": row[col["service_id"]]}
                 for row in rows if row[col["route_id"]] in route_lines}
        dates, active = _day_types(gtfs, {t["service"] for t in trips.values()}, monday)
        trip_days = {trip: [d for d in range(len(DAY_TYPES)) if meta["service"] in active[d]]
                     for trip, meta in trips.items()}
        trip_days = {trip: days for trip, days in trip_days.items() if days}
        calls, span = _calls(gtfs, set(trip_days), of_stop, world_uics)
    grouped, stats = _patterns(tram_lines, trips, calls, span, trip_days)
    for d, iso in enumerate(DAY_TYPES):
        dropped = sum(n for key, n in stats.items() if key[0] == "dropped" and d in key[1])
        log(f"day type {list(iso)} ({dates[d]}): {stats['shown', d]} trips shown, {dropped} dropped (fewer than 2 calls on a line)")
    return {"format": FORMAT, "source": SOURCE, "terms": TERMS, "feed": feed,
            "days": [{"iso": list(iso), "date": dates[d].isoformat()} for d, iso in enumerate(DAY_TYPES)],
            "lines": _lines_out(tram_lines, grouped)}


def _announce(lines_file: dict, name: str) -> dict:
    """The lines file with `"timetable": name` between `format` and `lines`."""
    rest = {k: v for k, v in lines_file.items() if k not in ("format", "timetable", "lines")}
    return {"format": lines_file["format"], "timetable": name, **rest, "lines": lines_file["lines"]}


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--gtfs", required=True, help="the GTFS zip from opentransportdata.swiss")
    ap.add_argument("--lines", required=True, help="data/tram-lines.json (TRL1); gets the timetable key")
    ap.add_argument("--monday", required=True, metavar="YYYY-MM-DD", help="the Monday of the reference week")
    ap.add_argument("--out", required=True)
    a = ap.parse_args(argv)
    monday = dt.date.fromisoformat(a.monday)
    if monday.weekday() != 0:
        log(f"--monday {monday} is not a Monday")
        return 2
    lines_path, out = Path(a.lines), Path(a.out)
    lines_file = json.loads(lines_path.read_text(encoding="utf-8"))
    timetable = cut(Path(a.gtfs), lines_file, monday)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(timetable, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    lines_path.write_text(json.dumps(_announce(lines_file, out.name), indent=1) + "\n", encoding="utf-8")
    log(f"wrote {out} ({out.stat().st_size / 1e3:.1f} kB) and the timetable key into {lines_path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
