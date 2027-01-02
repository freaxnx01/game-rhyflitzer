#!/usr/bin/env python3
"""#2645: the nightly patrol's area lists (areas-zuerich.json, areas-hochrhein.json), made from the shipped road data.

    make_areas.py zuerich   > tools/nightly-patrol/areas-zuerich.json
    make_areas.py hochrhein > tools/nightly-patrol/areas-hochrhein.json

The map is cut into square cells (Zürich 600 m for a patrol radius of 400, Hochrhein 400 m for 200). A cell becomes an area when
it holds at least MIN_METRES of drivable road. The area's centre is the point of a drivable road closest to the cell's middle
(a bridge, a tunnel or a motorway only when the cell has nothing else), because the game puts the car there. The list is
sorted by distance from the game's usual start, so the first nights patrol where the game is played most. Stdlib only.

Each run also writes roads-<game>.json next to this script: the drivable roads as flat [x0, z0, x1, z1, ...] lists in whole
metres. The nightly job fetches it (it has no checkout) to count the km of road a patrol has driven.
And it writes ground-<game>.json: the water, woods, meadows and fields the overview's map draws below the roads, as flat rings
with few points (an outer ring runs the other way round than a hole), and the streams as flat lines.
"""
import json
import math
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
ZUERICH_DATA = ROOT / "poc/webgpu-zuerich/data"
HOCHRHEIN_WORLD = ROOT / "data/world_hochrhein.json"
# what the patrol's own road graph leaves out: poc/webgpu-zuerich/js/zuerich-patrol-route.js (UNDRIVABLE, MIN_WIDTH)
# and route.js (NOT_ROUTABLE) of the game
ZUERICH = {"cell": 600, "radius": 400, "min_metres": 1000, "start": (16, -125), "min_width": 3,
           "skip": {"footway", "steps", "path", "cycleway"}}
HOCHRHEIN = {"cell": 400, "radius": 200, "min_metres": 400, "start": (1722, -442), "min_width": 0,
             "skip": {"footway", "path", "steps", "cycleway", "pedestrian"}}


def zuerich_roads():
    return [road for tile in sorted((ZUERICH_DATA / "tiles").glob("*.json")) for road in json.loads(tile.read_text(encoding="utf-8"))["roads"]]


def hochrhein_roads():
    return json.loads(HOCHRHEIN_WORLD.read_text(encoding="utf-8"))["roads"]


def zuerich_world():
    """The land use as in Hochrhein's world file; the city's parks count as meadows."""
    world = json.loads((ZUERICH_DATA / "global.json").read_text(encoding="utf-8"))
    parks = json.loads((ZUERICH_DATA / "map.json").read_text(encoding="utf-8"))["green"]["park"]
    green = [{"kind": "meadow", "ring": list(zip(rings[0][::2], rings[0][1::2]))} for rings in parks]
    return {**world, "fields": world["fields"] + green}


def hochrhein_world():
    return json.loads(HOCHRHEIN_WORLD.read_text(encoding="utf-8"))


def drivable(road, config):
    return (road["cls"] not in config["skip"] and len(road["pts"]) >= 2
            and (road.get("w") if road.get("w") is not None else config["min_width"]) >= config["min_width"])


def awkward(road):
    """A bridge, a tunnel or a motorway: a poor place to put the car, fine as the last choice."""
    return bool(road.get("bridge") or road.get("tlmUnder") or road["cls"].startswith("motorway"))


def nearest_on_segment(a, b, p):
    dx, dz = b[0] - a[0], b[1] - a[1]
    length2 = dx * dx + dz * dz
    t = 0 if length2 == 0 else max(0, min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / length2))
    return a[0] + t * dx, a[1] + t * dz


def build_areas(roads, config):
    """The areas of a game's roads: [{cx, cz, metres}] sorted by distance from the game's start."""
    cell = config["cell"]
    cells = {}
    for road in roads:
        if not drivable(road, config):
            continue
        for a, b in zip(road["pts"], road["pts"][1:]):
            middle = ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
            entry = cells.setdefault((math.floor(middle[0] / cell), math.floor(middle[1] / cell)), {"metres": 0.0, "best": {}})
            entry["metres"] += math.hypot(b[0] - a[0], b[1] - a[1])
            heart = ((math.floor(middle[0] / cell) + 0.5) * cell, (math.floor(middle[1] / cell) + 0.5) * cell)
            point = nearest_on_segment(a, b, heart)
            kind = awkward(road)
            distance = math.hypot(point[0] - heart[0], point[1] - heart[1])
            if kind not in entry["best"] or distance < entry["best"][kind][0]:
                entry["best"][kind] = (distance, point)
    areas = []
    for entry in cells.values():
        if entry["metres"] < config["min_metres"]:
            continue
        point = entry["best"].get(False) or entry["best"][True]
        areas.append({"cx": round(point[1][0]), "cz": round(point[1][1]), "metres": round(entry["metres"])})
    start = config["start"]
    areas.sort(key=lambda a: (math.hypot(a["cx"] - start[0], a["cz"] - start[1]), a["cx"], a["cz"]))
    return areas


def flatten(pts):
    """The points as [x0, z0, x1, z1, ...] in whole metres, without points that repeat the one before."""
    rounded = [(round(x), round(z)) for x, z, *_ in pts]
    return [value for i, point in enumerate(rounded) if i == 0 or point != rounded[i - 1] for value in point]


def road_document(game, roads, config):
    lines = (flatten(road["pts"]) for road in roads if drivable(road, config))
    return {"game": game, "roads": [line for line in lines if len(line) >= 4]}


def write_roads(game, roads, config):
    text = json.dumps(road_document(game, roads, config), separators=(",", ":"))
    (Path(__file__).parent / f"roads-{game}.json").write_text(text + "\n", encoding="utf-8")


# --- the ground below the roads on the overview's map ---------------------------------------------------------------------

GREEN = {"meadow", "meadowDry", "pasture", "orchard", "fallow"}     # every other kind of field is a crop
TOLERANCE = 4               # m a simplified line may lie beside the real one
MIN_RING = {"water": 200, "forest": 1500, "meadow": 1500, "crop": 1500}   # m2, smaller ones cannot be seen on the map


def simplify(pts, tolerance=TOLERANCE):
    """Douglas-Peucker: the points that keep the line within `tolerance` of the real one."""
    keep, spans = {0, len(pts) - 1}, [(0, len(pts) - 1)]
    while spans:
        first, last = spans.pop()
        far, at = tolerance, None
        for i in range(first + 1, last):
            away = math.dist(pts[i], nearest_on_segment(pts[first], pts[last], pts[i]))
            if away > far:
                far, at = away, i
        if at is not None:
            keep.add(at)
            spans += [(first, at), (at, last)]
    return [pts[i] for i in sorted(keep)]


def ring_area(ring):
    """Signed: the sign tells which way round the ring runs."""
    return sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(ring, ring[1:] + ring[:1])) / 2


def simple_ring(ring, hole=False):
    """The ring as [(x, z), ...] with few points, an outer one with a positive area and a hole with a negative one."""
    points = [(x, z) for x, z, *_ in ring]
    half = max(range(len(points)), key=lambda i: math.dist(points[0], points[i]))
    simple = simplify(points[:half + 1])[:-1] + simplify(points[half:] + points[:1])[:-1]
    return simple if (ring_area(simple) < 0) == hole else simple[::-1]


def ground_document(game, world):
    shapes = {"water": [body["rings"] for body in world["water"]], "forest": [[wood["ring"]] for wood in world["forests"]],
              "meadow": [[field["ring"]] for field in world["fields"] if field["kind"] in GREEN],
              "crop": [[field["ring"]] for field in world["fields"] if field["kind"] not in GREEN]}
    layers = {}
    for name, bodies in shapes.items():
        rings = (simple_ring(ring, hole=i > 0) for body in bodies for i, ring in enumerate(body) if len(ring) >= 3)
        flat = (flatten(ring) for ring in rings if abs(ring_area(ring)) >= MIN_RING[name])
        layers[name] = [ring for ring in flat if len(ring) >= 6]
    streams = (flatten(simplify([(x, z) for x, z, *_ in stream["pts"]])) for stream in world["streams"])
    return {"game": game, **layers, "stream": [line for line in streams if len(line) >= 4]}


def write_ground(game, world):
    text = json.dumps(ground_document(game, world), separators=(",", ":"))
    (Path(__file__).parent / f"ground-{game}.json").write_text(text + "\n", encoding="utf-8")


def document(game, roads):
    config = ZUERICH if game == "zuerich" else HOCHRHEIN
    return {"game": game, "cell_m": config["cell"], "radius_m": config["radius"], "areas": build_areas(roads, config)}


def render(result):
    """The document as JSON with one area per line."""
    head = json.dumps({key: value for key, value in result.items() if key != "areas"})[:-1]
    lines = ",\n".join("  " + json.dumps(area, separators=(",", ":")) for area in result["areas"])
    return f'{head}, "areas": [\n{lines}\n]}}'


def main(argv):
    if len(argv) != 2 or argv[1] not in ("zuerich", "hochrhein"):
        print(__doc__, file=sys.stderr)
        return 2
    roads = zuerich_roads() if argv[1] == "zuerich" else hochrhein_roads()
    result = document(argv[1], roads)
    print(render(result))
    write_roads(argv[1], roads, ZUERICH if argv[1] == "zuerich" else HOCHRHEIN)
    write_ground(argv[1], zuerich_world() if argv[1] == "zuerich" else hochrhein_world())
    print(f"{argv[1]}: {len(result['areas'])} areas, {sum(a['metres'] for a in result['areas']) / 1000:.0f} km of road", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
