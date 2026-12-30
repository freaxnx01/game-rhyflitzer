"""The patrol's drive history and how much of the drivable road it has driven (stdlib only).

The history is one file per game and day, <folder>/<game>/<YYYY-MM-DD>.json, holding that day's trace segments
([[[x, z], ...], ...]). Road documents are tools/nightly-patrol/roads-<game>.json.
"""
import json
import math
import os
from collections import defaultdict
from datetime import date
from pathlib import Path

PIECE_M = 10
REACH_M = 8
CELL_M = 50


def is_point(point):
    return isinstance(point, list) and len(point) == 2 and all(isinstance(v, (int, float)) for v in point)


def read_drive(path):
    """The segments of one history file, or None (with a note) when it cannot be used."""
    try:
        segments = json.loads(path.read_text())
    except (OSError, ValueError) as error:
        print(f"drive file {path} skipped: {type(error).__name__}")
        return None
    if isinstance(segments, list) and all(isinstance(s, list) and all(map(is_point, s)) for s in segments):
        return segments
    print(f"drive file {path} skipped: not a list of segments")
    return None


def save_drive(folder: Path, game: str, day: date, segments: list) -> None:
    """Add the segments to the day's file; a segment the day already holds is not stored again."""
    path = Path(folder) / game / f"{day.isoformat()}.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    stored = (read_drive(path) if path.exists() else None) or []
    unique = {json.dumps(segment): segment for segment in [*stored, *segments]}
    partial = path.with_suffix(".tmp")
    partial.write_text(json.dumps(list(unique.values()), separators=(",", ":")))
    os.replace(partial, path)


def load_drives(folder, game) -> dict:
    drives = {path.stem: read_drive(path) for path in sorted((Path(folder) / game).glob("*.json"))}
    return {day: segments for day, segments in drives.items() if segments is not None}


def road_segments(document):
    """Every road segment once: the files repeat some, in either direction."""
    unique = {}
    for road in document["roads"]:
        points = list(zip(road[::2], road[1::2]))
        for a, b in zip(points, points[1:]):
            if a != b:
                unique[min(a, b), max(a, b)] = None
    return unique


def split_roads(document) -> list:
    pieces = []
    for (ax, az), (bx, bz) in road_segments(document):
        count = math.ceil(math.hypot(bx - ax, bz - az) / PIECE_M)
        xs = [ax + (bx - ax) * i / count for i in range(count)] + [bx]
        zs = [az + (bz - az) * i / count for i in range(count)] + [bz]
        pieces.extend(zip(xs, zs, xs[1:], zs[1:]))
    return pieces


def cells(low, high):
    return range(int((low - REACH_M) // CELL_M), int((high + REACH_M) // CELL_M) + 1)


def segment_grid(drives):
    """Cell -> the trace segments within reach of it, so a lookup reads one cell."""
    grid = defaultdict(list)
    for segments in drives:
        for points in segments:
            for (ax, az), (bx, bz) in zip(points, points[1:]):
                dx, dz = bx - ax, bz - az
                entry = (ax, az, dx, dz, dx * dx + dz * dz)
                for i in cells(min(ax, bx), max(ax, bx)):
                    for j in cells(min(az, bz), max(az, bz)):
                        grid[i, j].append(entry)
    return grid


def near(grid, x, z):
    for ax, az, dx, dz, squared in grid.get((int(x // CELL_M), int(z // CELL_M)), ()):
        px, pz = x - ax, z - az
        along = (px * dx + pz * dz) / squared if squared else 0.0
        along = 0.0 if along < 0 else 1.0 if along > 1 else along
        ex, ez = px - along * dx, pz - along * dz
        if ex * ex + ez * ez <= REACH_M * REACH_M:
            return True
    return False


def driven_pieces(pieces, grid, candidates):
    return {i for i in candidates
            if near(grid, (pieces[i][0] + pieces[i][2]) / 2, (pieces[i][1] + pieces[i][3]) / 2)}


def kilometres(pieces):
    return math.fsum(math.hypot(x1 - x0, z1 - z0) for x0, z0, x1, z1 in pieces) / 1000


def coverage(pieces, drives, day: str) -> dict:
    """What is driven as of `day`: "earlier" on the days before it, "tonight" for the first time on it."""
    before = segment_grid(segments for d, segments in drives.items() if d < day)
    earlier = driven_pieces(pieces, before, range(len(pieces)))
    rest = (i for i in range(len(pieces)) if i not in earlier)
    tonight = driven_pieces(pieces, segment_grid([drives.get(day, [])]), rest)
    return {"tonight": tonight, "earlier": earlier,
            "driven_km": kilometres(pieces[i] for i in tonight | earlier), "total_km": kilometres(pieces)}
