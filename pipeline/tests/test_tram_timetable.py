"""#2723: the Zürich tram timetable cut out of the Swiss GTFS, on a synthetic feed."""
import csv
import datetime as dt
import io
import json
import zipfile
from pathlib import Path

import tram_timetable as T

MONDAY = dt.date(2027, 1, 11)

AGENCY = [["agency_id", "agency_name"], ["849", "Verkehrsbetriebe Zürich"], ["41", "Aargau Verkehr AG"],
          ["7", "Other AG"]]
GTFS_ROUTES = [["route_id", "agency_id", "route_short_name", "route_type"],
               ["TRAM2", "849", "2", "900"],
               ["BUS2", "849", "2", "700"],
               ["OTHER2", "7", "2", "900"],
               ["AV2", "41", "2", "900"],
               ["AV20", "41", "20", "900"]]
FEED_INFO = [["feed_publisher_name", "feed_publisher_url", "feed_lang", "feed_version",
              "feed_start_date", "feed_end_date"],
             ["Synth", "https://example.invalid", "de", "20261219", "20261220", "20271211"]]
STOPS = [["stop_id", "stop_name", "parent_station"]] + [
    [f"ch:1:sloid:{n}:0:{n}1", f"Stop {n}", f"Parentch:1:sloid:{n}"] for n in (1, 2, 3, 4, 9)]
CAL_HEAD = ["service_id", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday",
            "start_date", "end_date"]
CALENDAR = [CAL_HEAD,
            ["MT", "1", "1", "1", "1", "0", "0", "0", "20261220", "20271211"],
            ["FR", "0", "0", "0", "0", "1", "0", "0", "20261220", "20271211"],
            ["SA", "0", "0", "0", "0", "0", "1", "0", "20261220", "20271211"],
            ["SU", "0", "0", "0", "0", "0", "0", "1", "20261220", "20271211"]]

LINES = {"format": "TRL1", "lines": [
    {"id": 10, "ref": "2", "stops": [{"uic": f"850000{n}"} for n in (1, 2, 2, 3, 4)]},
    {"id": 11, "ref": "2", "stops": [{"uic": f"850000{n}"} for n in (4, 3, 2, 1)]}]}


def _csv(rows) -> str:
    buf = io.StringIO()
    csv.writer(buf, lineterminator="\n").writerows(rows)
    return buf.getvalue()


def _zip(tmp_path, trips) -> Path:
    """trips: (trip_id, route_id, service_id, [sloid, ...], first "HH:MM", step in minutes)."""
    trip_rows = [["route_id", "service_id", "trip_id", "trip_headsign"]]
    time_rows = [["trip_id", "arrival_time", "departure_time", "stop_id", "stop_sequence"]]
    for trip_id, route, service, sloids, first, step in trips:
        trip_rows.append([route, service, trip_id, "X"])
        hours, minutes = (int(v) for v in first.split(":"))
        for seq, sloid in enumerate(sloids, start=1):
            total = hours * 60 + minutes + (seq - 1) * step
            hms = f"{total // 60:02d}:{total % 60:02d}:00"
            time_rows.append([trip_id, hms, hms, f"ch:1:sloid:{sloid}:0:{sloid}1", str(seq)])
    tables = {"agency.txt": AGENCY, "routes.txt": GTFS_ROUTES, "stops.txt": STOPS, "calendar.txt": CALENDAR,
              "calendar_dates.txt": [["service_id", "date", "exception_type"]], "trips.txt": trip_rows,
              "stop_times.txt": time_rows, "feed_info.txt": FEED_INFO}
    path = Path(tmp_path) / "gtfs_fp2027_20261219.zip"
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        for name, rows in tables.items():
            z.writestr(name, _csv(rows))
    return path


def test_longest_block_collapses_double_stops():
    calls = [(1, "8500001", 0, 0), (2, "8500002", 60, 60), (3, "8500003", 120, 120)]
    stops = [{"uic": u} for u in ("8500001", "8500002", "8500002", "8500003", "8500004")]
    assert T.longest_block(calls, stops) == (3, 0, 0)


def test_longest_block_breaks_at_a_sequence_gap():
    # call 3 is outside the map, so 1-2 and 4 are two blocks
    calls = [(1, "8500001", 0, 0), (2, "8500002", 60, 60), (4, "8500003", 180, 180)]
    stops = [{"uic": u} for u in ("8500001", "8500002", "8500003")]
    assert T.longest_block(calls, stops)[0] == 2


def test_tram_routes_takes_only_type_900_of_the_two_agencies(tmp_path):
    with zipfile.ZipFile(_zip(tmp_path, [])) as z:
        assert T.tram_routes(z, {"2", "20"}) == {"TRAM2": "2", "AV20": "20"}


def test_cut_picks_the_direction_and_the_first_of_a_double_stop(tmp_path):
    zip_path = _zip(tmp_path, [("t1", "TRAM2", "MT", [1, 2, 3, 4], "08:00", 2),
                               ("t2", "TRAM2", "MT", [4, 3, 2, 1], "09:00", 2)])
    out = T.cut(zip_path, LINES, MONDAY)
    by_id = {line["id"]: line for line in out["lines"]}
    assert by_id[10]["patterns"][0]["stops"] == [0, 1, 3, 4]
    assert by_id[11]["patterns"][0]["stops"] == [0, 1, 2, 3]
    assert by_id[10]["uics"] == ["8500001", "8500002", "8500002", "8500003", "8500004"]


def test_cut_marks_trips_from_and_to_beyond_the_line(tmp_path):
    zip_path = _zip(tmp_path, [("t1", "TRAM2", "MT", [9, 1, 2, 3, 4, 9], "08:00", 2),
                               ("t2", "TRAM2", "MT", [1, 2], "09:00", 2),
                               ("t3", "TRAM2", "MT", [9, 2, 3], "10:00", 2)])
    patterns = T.cut(zip_path, LINES, MONDAY)["lines"][0]["patterns"]
    seen = {tuple(p["stops"]): (p["in"], p["out"]) for p in patterns}
    assert seen[(0, 1, 3, 4)] == (1, 1)
    assert seen[(0, 1)] == (0, 0)
    assert seen[(1, 3)] == (0, 0)      # its block does not start at the first stop


def test_cut_groups_equal_trips_and_delta_encodes_starts(tmp_path):
    zip_path = _zip(tmp_path, [("t1", "TRAM2", "MT", [1, 2, 3], "08:00", 5),
                               ("t2", "TRAM2", "MT", [1, 2, 3], "08:07", 5),
                               ("t3", "TRAM2", "MT", [1, 2, 3], "24:10", 5)])
    patterns = T.cut(zip_path, LINES, MONDAY)["lines"][0]["patterns"]
    assert len(patterns) == 1
    assert patterns[0]["gaps"] == [5, 5]
    assert patterns[0]["starts"] == [[480, 7, 963], [], [], []]


def test_cut_keeps_four_day_types(tmp_path):
    out = T.cut(_zip(tmp_path, []), LINES, MONDAY)
    assert [d["iso"] for d in out["days"]] == [[1, 2, 3, 4], [5], [6], [7]]
    assert [d["date"] for d in out["days"]] == ["2027-01-12", "2027-01-15", "2027-01-16", "2027-01-17"]
    assert out["format"] == "TTT1" and out["source"] == "opentransportdata.swiss"
    assert out["feed"]["version"] == "20261219"


def test_cut_drops_trips_with_one_matching_call(tmp_path):
    zip_path = _zip(tmp_path, [("t1", "TRAM2", "MT", [9, 1, 9], "08:00", 2),
                               ("t2", "TRAM2", "SA", [1, 2], "09:00", 2),
                               ("t3", "BUS2", "MT", [1, 2], "10:00", 2)])
    patterns = T.cut(zip_path, LINES, MONDAY)["lines"][0]["patterns"]
    assert [p["starts"] for p in patterns] == [[[], [], [540], []]]


def _lines_file(tmp_path) -> Path:
    path = Path(tmp_path) / "tram-lines.json"
    path.write_text(json.dumps(LINES, indent=1) + "\n")
    return path


def test_main_announces_the_timetable_in_the_lines_file(tmp_path):
    zip_path = _zip(tmp_path, [("t1", "TRAM2", "MT", [1, 2, 3], "08:00", 5)])
    lines_path = _lines_file(tmp_path)
    out = Path(tmp_path) / "tram-timetable.json"
    code = T.main(["--gtfs", str(zip_path), "--lines", str(lines_path), "--monday", "2027-01-11", "--out", str(out)])
    assert code == 0
    lines = json.loads(lines_path.read_text())
    assert list(lines) == ["format", "timetable", "lines"]
    assert lines["timetable"] == "tram-timetable.json" and lines["lines"] == LINES["lines"]
    assert lines_path.read_text().endswith("\n")
    assert json.loads(out.read_text())["format"] == "TTT1" and " " not in out.read_text().split('"source"')[0]


def test_main_rejects_a_date_that_is_not_a_monday(tmp_path):
    zip_path = _zip(tmp_path, [])
    lines_path = _lines_file(tmp_path)
    before = lines_path.read_text()
    out = Path(tmp_path) / "tram-timetable.json"
    code = T.main(["--gtfs", str(zip_path), "--lines", str(lines_path), "--monday", "2027-01-12", "--out", str(out)])
    assert code == 2 and not out.exists() and lines_path.read_text() == before
