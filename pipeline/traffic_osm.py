"""#1578: the traffic lights of the Zürich PoC frame -> data/traffic.json (TRF1): signal sets with their car and
pedestrian heads, the stop lines before the car heads and the junction discs.

OSM `highway=traffic_signals` nodes (and `highway=crossing` + `crossing=traffic_signals`) on the roads the game draws at
ground level or on a bridge deck. A signal within 30 m along the road of a junction (a node of three or more road arms)
belongs to that junction's set, any other one is a set of its own (a mid-block crossing). Heads stand at the right-hand
kerb of the inbound traffic and face it. Zebra stripes are *not* part of this file: they are `crossings_osm.py`'s (#1902).
The phases the page switches are invented (the City of Zürich publishes no signal plans); nothing about timing is read here.

Input: a regional cut of the Swiss extract (`osmium extract -b ... -s simple`) and `data/meta.json` for the origin; with
`--tiles` every mast is checked against what the tiles draw (a mast never stands on a carriageway, a tram way, in a
building or in the water: it is moved to the nearest free spot on the sidewalk or kerb, or dropped), with `--crossings`
stop lines keep clear of the zebra stripes.

    python pipeline/traffic_osm.py --pbf build/cut.osm.pbf --meta build/meta.json --out poc/webgpu-zuerich/data/traffic.json \\
        --tiles poc/webgpu-zuerich/data --crossings poc/webgpu-zuerich/data/crossings.json
"""
from __future__ import annotations

import argparse
import json
import math
import sys
from pathlib import Path

import world_roads
from stations_osm import to_world

REACH = 30.0            # m along the road: a signal this close to a junction belongs to it
HEAD_OFFSET = 0.6       # m: a mast stands this far beyond the carriageway edge
JUNCTION_HEAD = 1.0     # m: a head of a signal on the junction node stands this far beyond the disc
STOP_BEFORE = 1.5       # m: the stop line lies this far before its head, along the approach
STOP_MAX_WIDTH = 6.5    # m: a stop line is never longer than two lanes plus a bit; wide carriageways carry tram lanes and islands
STOP_DEPTH = 0.35       # m: the stop line's depth along the road
AXIS_TOL = 45.0         # deg: arms within this of the main road's line are on axis 0
PED_JOIN = 40.0         # m: a signalled crossing joins a set this close
DECK_INSET = 0.25       # m: a mast on a deck stands this far inside the parapet line
ZEBRA_CLEAR = 0.4       # m: a stop line keeps this far from the stripes
GROUP_REACH = 40.0      # m: sets this close (chained) belong to one junction area and share one signal offset
GROUP_EXTENT = 150.0    # m: the longest diagonal of a group's bounding box, so a whole street does not become one group
DUPLICATE = 1.0         # m: two heads of one set this close are one
DUPLICATE_PARALLEL = 2.5  # m: two heads facing the same way this close are one, even from two sets (one OSM node per lane)
SEARCH_LATERAL = 4.5    # m: a blocked mast looks this far beyond its edge for a free spot
SEARCH_ALONG = (0.0, 1.5, -1.5, 3.0, -3.0, 4.5, -4.5)
WALK_PENALTY = 3.0      # cost of a spot that is no sidewalk, in m of moving
DISC_MIN_ARMS = 3
# the arms of a signalled junction that get a head even where OSM maps none: streets cars queue on, not service ways
SIGNALLED_ARMS = world_roads.MAIN | {"unclassified", "residential"}
SOURCE = "© OpenStreetMap contributors, ODbL"
FORMAT = "TRF1"

JUNCTION, CROSSING = 0, 1


def drivable(tags) -> bool:
    """A way the game draws as a car road at ground level or on a deck: no footway, no tunnel."""
    return world_roads.keep(tags) and tags.get("highway") in world_roads.DRIVE


def _bridge(tags) -> bool:
    return tags.get("bridge", "no") != "no"


def _layer(tags) -> int:
    value = tags.get("layer", "0")
    return int(value) if value.lstrip("-").isdigit() else 0


def _unit(dx: float, dz: float):
    length = math.hypot(dx, dz)
    return (dx / length, dz / length) if length > 1e-9 else (1.0, 0.0)


def _right(t):
    """The right-hand side of travel direction `t` in world x/z (x east, z south)."""
    return (-t[1], t[0])


def _angle(v) -> float:
    return round(math.atan2(v[1], v[0]), 2)


def tangent_at(pts: list, k: int):
    """The way's unit direction (increasing index) at vertex k: the mean of the segments on both sides."""
    a = pts[k - 1] if k > 0 else pts[k]
    b = pts[k + 1] if k + 1 < len(pts) else pts[k]
    return _unit(b[0] - a[0], b[1] - a[1])


def point_along(pts: list, k: int, step: int, dist: float):
    """The point `dist` m from vertex k along the way in index direction `step` (+1/-1), and the unit direction of
    travel there (in that index direction). A way shorter than `dist` ends at its last vertex."""
    x, z = pts[k]
    i = k
    left = dist
    while 0 <= i + step < len(pts):
        nx, nz = pts[i + step]
        seg = math.hypot(nx - x, nz - z)
        if seg >= left and seg > 0:
            u = left / seg
            return (x + (nx - x) * u, z + (nz - z) * u), _unit(nx - x, nz - z)
        left -= seg
        x, z = nx, nz
        i += step
    prev = pts[i - step] if 0 <= i - step < len(pts) else pts[i]
    return (x, z), _unit(x - prev[0], z - prev[1])


class Junctions:
    """The nodes of three or more road arms, with the arms leaving each: `arms[node] = [(way, k, step)]`."""

    def __init__(self, ways: list):
        self.by_id = {w["id"]: w for w in ways}
        self.at: dict = {}
        for way in ways:
            last = len(way["refs"]) - 1
            for k, ref in enumerate(way["refs"]):
                if k > 0:
                    self.at.setdefault(ref, []).append((way, k, -1))
                if k < last:
                    self.at.setdefault(ref, []).append((way, k, 1))
        self.nodes = {ref for ref, arms in self.at.items() if len(arms) >= DISC_MIN_ARMS}

    def arms(self, ref):
        return self.at.get(ref, [])


def inbound(way: dict, step: int) -> bool:
    """Whether traffic comes in along an arm leaving a node in index direction `step` (the arm's far end to the node)."""
    direction = world_roads.oneway_dir(way["tags"])
    return direction == 0 or direction == -step


def heading_axis(main: float, angle: float) -> int:
    """0 when the line of `angle` lies within AXIS_TOL of the line of `main` (both radians), else 1."""
    gap = abs((math.degrees(angle) - math.degrees(main) + 90) % 180 - 90)
    return 0 if gap <= AXIS_TOL else 1


def main_heading(arms: list) -> float:
    """The direction of the widest arm (ties: the lower way id) leaving the node, in radians."""
    way, k, step = min(arms, key=lambda a: (-world_roads.width(a[0]["tags"]), a[0]["id"]))
    _, t = point_along(way["pts"], k, step, 5.0)
    return math.atan2(t[1], t[0])


def junction_in_reach(way: dict, k: int, junctions: Junctions):
    """(distance along the way, node id) of the nearest junction node within REACH of vertex k, or None."""
    best = None
    refs, pts = way["refs"], way["pts"]
    if refs[k] in junctions.nodes:
        return 0.0, refs[k]
    for step in (1, -1):
        dist = 0.0
        i = k
        while 0 <= i + step < len(refs):
            dist += math.hypot(pts[i + step][0] - pts[i][0], pts[i + step][1] - pts[i][1])
            i += step
            if dist > REACH:
                break
            if refs[i] in junctions.nodes:
                if best is None or dist < best[0]:
                    best = (dist, refs[i])
                break
    return best


def direction_filter(tags, steps):
    """`steps` (+1/-1 travel along the way) restricted by traffic_signals:direction=forward|backward."""
    value = tags.get("traffic_signals:direction")
    if value == "forward":
        return [s for s in steps if s == 1]
    if value == "backward":
        return [s for s in steps if s == -1]
    return steps


def classify_zebra_signals(tags) -> bool:
    """A signalled pedestrian crossing: `highway=crossing` + `crossing=traffic_signals`, or a signal node with `crossing=*`."""
    if tags.get("crossing") == "traffic_signals":
        return True
    return tags.get("highway") == "traffic_signals" and "crossing" in tags and tags["crossing"] not in ("no", "unmarked")


class Open:
    """No obstacles: every spot is free, none is a sidewalk, no deck (the pure tests; real runs use Obstacles)."""

    def blocked(self, x, z, deck=False):
        return False

    def on_walk(self, x, z):
        return False

    def deck_half(self, x, z):
        return None


def place_mast(x, z, t, half, obstacles, deck_hint=False):
    """Where a mast wanted at (x, z) beside a road of half-width `half`, travel direction `t` (the road axis there),
    really stands: ((x, z), deck, moved) or None. `(x, z)` is the road's axis point; the wanted spot is `half + HEAD_OFFSET`
    to the right. On a deck it stands DECK_INSET inside the parapet; elsewhere on the nearest free spot (sidewalk first)."""
    r = _right(t)
    deck_half = obstacles.deck_half(x, z)
    if deck_half is not None or deck_hint:
        reach = (deck_half if deck_half is not None else half) - DECK_INSET
        spot = (x + r[0] * reach, z + r[1] * reach)
        return (spot, True, False) if not obstacles.blocked(*spot, deck=True) else None
    best = None
    lateral = half + HEAD_OFFSET
    steps = int(SEARCH_LATERAL / 0.3) + 1
    for along in SEARCH_ALONG:
        for n in range(steps):
            off = lateral + 0.3 * n
            spot = (x + r[0] * off + t[0] * along, z + r[1] * off + t[1] * along)
            cost = abs(along) + 0.3 * n + (0.0 if obstacles.on_walk(*spot) else WALK_PENALTY)
            if best is not None and cost >= best[0]:
                continue
            if not obstacles.blocked(*spot):
                best = (cost, spot, along, off)
    if best is None:
        return None
    _, spot, along, off = best
    return spot, False, abs(along) > 0.01 or abs(off - lateral) > 0.01


def _new_set(sets, set_id, x, z, kind):
    sets.setdefault(set_id, {"id": set_id, "x": round(x, 1), "z": round(z, 1), "kind": kind, "arms": set()})
    return sets[set_id]


def build(ways, signal_nodes, crossing_nodes, obstacles=None, zebras=(), frame=None, junction_discs=True):
    """The traffic document and its tally from plain records (no osmium).

    `ways`: `{id, refs, pts, tags}` (pts parallel to refs, world x/z) of the drivable ways; `signal_nodes`:
    `{id, x, z, tags}` of `highway=traffic_signals`; `crossing_nodes`: the same of `highway=crossing`; `obstacles`:
    what a mast must not stand on (place_mast); `zebras`: crossings.json rows `[x, z, deg, width, kind]` the stop
    lines keep clear of; `frame`: `{x0, x1, z0, z1}` everything outside is dropped.
    """
    obstacles = obstacles or Open()
    ways = [w for w in ways if drivable(w["tags"])]
    junctions = Junctions(ways)
    by_node: dict = {}
    for way in ways:
        for k, ref in enumerate(way["refs"]):
            by_node.setdefault(ref, []).append((way, k))
    sets: dict = {}
    heads: list = []
    stats = {"signals": 0, "moved": 0, "dropped": 0, "duplicates": 0}

    def inside(x, z):
        return frame is None or (frame["x0"] <= x <= frame["x1"] and frame["z0"] <= z <= frame["z1"])

    def add_head(set_id, axis_pos, t, half, axis, ped, way, face=None):
        """One head: its mast at the right-hand edge of `t` (car, facing back along -t) or at `face` side (ped)."""
        placed = place_mast(axis_pos[0], axis_pos[1], t, half, obstacles, deck_hint=_bridge(way["tags"]))
        if placed is None:
            stats["dropped"] += 1
            return
        (px, pz), deck, moved = placed
        stats["moved"] += 1 if moved else 0
        facing = face if face is not None else (-t[0], -t[1])
        heads.append({"set": set_id, "x": round(px, 1), "z": round(pz, 1), "th": _angle(facing), "axis": axis,
                      "ped": ped, "deck": deck, "_axis": axis_pos, "_t": t, "_half": half, "_way": way})

    # car heads of the signal nodes: a junction takes the signals within reach once it is clearly signalled, any other
    # signal is a crossing of its own
    near_junction: dict = {}
    for node in signal_nodes:
        if not inside(node["x"], node["z"]):
            continue
        host = by_node.get(node["id"], [])
        if not host:
            continue
        stats["signals"] += 1
        way, k = max(host, key=lambda hk: world_roads.width(hk[0]["tags"]))
        found = junction_in_reach(way, k, junctions)
        if found is None:
            _crossing_set_heads(node, way, k, sets, add_head)
        else:
            near_junction.setdefault(found[1], []).append((node, way, k, found[0]))
    for jref, members in near_junction.items():
        if not _signalled(members):
            for node, way, k, _ in members:
                _crossing_set_heads(node, way, k, sets, add_head)
            continue
        jx, jz = _junction_pos(junctions, jref)
        jset = _new_set(sets, jref, jx, jz, JUNCTION)
        jset["members"] = members
        _junction_heads(jset, junctions, add_head)

    # pedestrian heads of signalled crossings
    ped_nodes = [n for n in crossing_nodes if classify_zebra_signals(n["tags"])]
    ped_nodes += [n for n in signal_nodes if classify_zebra_signals(n["tags"])]
    seen = set()
    for node in ped_nodes:
        if node["id"] in seen or not inside(node["x"], node["z"]):
            continue
        seen.add(node["id"])
        host = by_node.get(node["id"], [])
        if not host:
            continue
        way, k = max(host, key=lambda hk: world_roads.width(hk[0]["tags"]))
        near = _nearest_set(sets, node["x"], node["z"], PED_JOIN)
        if near is None:
            near = _new_set(sets, node["id"], node["x"], node["z"], CROSSING)
            if node["id"] not in {n["id"] for n in signal_nodes}:
                stats["signals"] += 1
                _crossing_set_heads(node, way, k, sets, add_head)
        t = tangent_at(way["pts"], k)
        half = world_roads.width(way["tags"]) / 2
        for side in (1, -1):
            axis_pos = tuple(way["pts"][k])
            placed = place_mast(axis_pos[0], axis_pos[1], (t[0] * side, t[1] * side), half, obstacles, deck_hint=_bridge(way["tags"]))
            if placed is None:
                stats["dropped"] += 1
                continue
            (px, pz), deck, moved = placed
            stats["moved"] += 1 if moved else 0
            # the head faces across the road, at the people waiting on the other side
            face = _unit(axis_pos[0] - px, axis_pos[1] - pz)
            heads.append({"set": near["id"], "x": round(px, 1), "z": round(pz, 1), "th": _angle(face), "axis": 0,
                          "ped": True, "deck": deck, "_axis": axis_pos, "_t": t, "_half": half, "_way": way})

    heads = _without_duplicates(heads, stats)
    stop_lines = _stop_lines(heads, zebras)
    used = {h["set"] for h in heads}
    car_sets = {h["set"] for h in heads if not h["ped"]}
    out_sets = [s for s in sets.values() if s["id"] in used and (s["id"] in car_sets or s["kind"] == CROSSING)]
    out_ids = {s["id"] for s in out_sets}
    heads = [h for h in heads if h["set"] in out_ids]
    groups = _group_sets(out_sets)
    for s in out_sets:
        s["group"] = groups[s["id"]]
    _axes_by_group(heads, groups)
    discs = _discs(ways, junctions, by_node, frame) if junction_discs else []
    return _document(out_sets, heads, stop_lines, discs), _stats(stats, out_sets, heads, stop_lines, discs)


def _group_sets(sets) -> dict:
    """set id -> group id (the lowest set id of its group). Sets within GROUP_REACH of each other, chained, are one junction
    area and run on one offset; a merge that would stretch the group's bounding box past GROUP_EXTENT is not made."""
    parent = {s["id"]: s["id"] for s in sets}
    box = {s["id"]: [s["x"], s["x"], s["z"], s["z"]] for s in sets}

    def root(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    pairs = sorted(((math.hypot(a["x"] - b["x"], a["z"] - b["z"]), a["id"], b["id"])
                    for i, a in enumerate(sets) for b in sets[i + 1:]
                    if abs(a["x"] - b["x"]) <= GROUP_REACH and abs(a["z"] - b["z"]) <= GROUP_REACH))
    for gap, a, b in pairs:
        if gap > GROUP_REACH:
            continue
        ra, rb = root(a), root(b)
        if ra == rb:
            continue
        merged = [min(box[ra][0], box[rb][0]), max(box[ra][1], box[rb][1]), min(box[ra][2], box[rb][2]), max(box[ra][3], box[rb][3])]
        if math.hypot(merged[1] - merged[0], merged[3] - merged[2]) > GROUP_EXTENT:
            continue
        low, high = (ra, rb) if ra < rb else (rb, ra)
        parent[high] = low
        box[low] = merged
    return {s["id"]: root(s["id"]) for s in sets}


def _axes_by_group(heads, groups) -> None:
    """Judge every car head's axis against its group's main road (the widest way of the group's car heads, ties: the lower way
    id): axis 0 within 45 degrees of that line, else 1. Heads for one direction of one street then show one colour across
    the group's sets, and a side street's heads are the cross axis."""
    main: dict = {}
    for head in heads:
        if head["ped"]:
            continue
        key = groups[head["set"]]
        rank = (-world_roads.width(head["_way"]["tags"]), head["_way"]["id"])
        if key not in main or rank < main[key][0]:
            main[key] = (rank, math.atan2(head["_t"][1], head["_t"][0]))
    for head in heads:
        if head["ped"]:
            continue
        head["axis"] = heading_axis(main[groups[head["set"]]][1], math.atan2(head["_t"][1], head["_t"][0]))


def _junction_pos(junctions: Junctions, ref):
    way, k, _ = junctions.arms(ref)[0]
    return tuple(way["pts"][k])


def _nearest_set(sets, x, z, reach):
    best = None
    for s in sets.values():
        d = math.hypot(s["x"] - x, s["z"] - z)
        if d <= reach and (best is None or d < best[0]):
            best = (d, s)
    return best[1] if best else None


def _crossing_set_heads(node, way, k, sets, add_head):
    """A signal with no junction near: its own set, one head per direction of travel (one on a one-way)."""
    cset = _new_set(sets, node["id"], node["x"], node["z"], CROSSING)
    tangent = tangent_at(way["pts"], k)
    direction = world_roads.oneway_dir(way["tags"])
    steps = [1, -1] if direction == 0 else [direction]
    half = world_roads.width(way["tags"]) / 2
    for step in direction_filter(node["tags"], steps):
        t = (tangent[0] * step, tangent[1] * step)
        add_head(node["id"], tuple(way["pts"][k]), t, half, 0, False, way)
    return cset


def _signalled(members) -> bool:
    """A junction is signalled when a signal sits on its node or two signal nodes lie within reach (a lone signal near a
    side street is a mid-block crossing, not that junction's)."""
    return any(dist < 0.5 for _, _, _, dist in members) or len({node["id"] for node, _, _, _ in members}) >= 2


def _junction_heads(jset, junctions, add_head):
    """One head per inbound arm of a signalled junction: where an arm carries a mapped signal node at its own spot,
    there; every other inbound arm of a street class (SIGNALLED_ARMS) at the disc's edge, as its traffic is held too."""
    ref = jset["id"]
    arms = junctions.arms(ref)
    main = main_heading(arms)
    radius = max(world_roads.width(a[0]["tags"]) for a in arms) / 2 + 0.3
    covered = set()
    for node, way, k, dist in jset["members"]:
        if dist < 0.5:
            continue
        tangent = tangent_at(way["pts"], k)
        direction = world_roads.oneway_dir(way["tags"])
        toward = _toward(way, k, ref)
        steps = [toward] if (direction == 0 or direction == toward) else []
        for s in direction_filter(node["tags"], steps):
            t = (tangent[0] * s, tangent[1] * s)
            axis = heading_axis(main, math.atan2(t[1], t[0]))
            add_head(ref, tuple(way["pts"][k]), t, world_roads.width(way["tags"]) / 2, axis, False, way)
            covered.add((way["id"], -s))
    for way, k, step in arms:
        if not inbound(way, step) or (way["id"], step) in covered or way["tags"].get("highway") not in SIGNALLED_ARMS:
            continue
        (px, pz), u = point_along(way["pts"], k, step, radius + JUNCTION_HEAD)
        t = (-u[0], -u[1])
        axis = heading_axis(main, math.atan2(t[1], t[0]))
        add_head(ref, (px, pz), t, world_roads.width(way["tags"]) / 2, axis, False, way)


def _toward(way, k, jref):
    """+1 when the junction node lies at a higher index than vertex k along the way, else -1."""
    refs = way["refs"]
    for i in range(k + 1, len(refs)):
        if refs[i] == jref:
            return 1
    return -1


def _twins(a, b) -> bool:
    gap = math.hypot(a["x"] - b["x"], a["z"] - b["z"])
    if a["set"] == b["set"] and gap < DUPLICATE:
        return True
    parallel = a["_t"][0] * b["_t"][0] + a["_t"][1] * b["_t"][1] > 0.94
    return gap < DUPLICATE_PARALLEL and parallel and not a["ped"]


def _without_duplicates(heads, stats):
    kept = []
    for head in heads:
        twin = next((o for o in kept if o["ped"] == head["ped"] and _twins(o, head)), None)
        if twin is not None:
            stats["duplicates"] += 1
            continue
        kept.append(head)
    return kept


def _zebra_box(zebra):
    from shapely import affinity
    from shapely.geometry import box
    x, z, deg, width = zebra[0], zebra[1], zebra[2], zebra[3]
    return affinity.rotate(box(x - 1.5, z - width / 2, x + 1.5, z + width / 2), deg, origin=(x, z))


def _stop_lines(heads, zebras):
    from shapely import affinity
    from shapely.geometry import box
    boxes = [_zebra_box(zb) for zb in zebras]
    lines = []
    for head in heads:
        if head["ped"]:
            continue
        t, half, way = head["_t"], head["_half"], head["_way"]
        oneway = world_roads.oneway_dir(way["tags"]) != 0
        ax, az = head["_axis"]
        lateral = _right(t)
        # the inbound lanes only (right of the axis on a two-way road, all of a one-way), at most STOP_MAX_WIDTH, hugging the right kerb
        width = min(half * 2 if oneway else half, STOP_MAX_WIDTH)
        shift = half - width / 2
        along = STOP_BEFORE
        for _ in range(14):
            cx = ax - t[0] * along + lateral[0] * shift
            cz = az - t[1] * along + lateral[1] * shift
            rect = affinity.rotate(box(cx - STOP_DEPTH / 2, cz - width / 2, cx + STOP_DEPTH / 2, cz + width / 2),
                                   math.degrees(math.atan2(t[1], t[0])), origin=(cx, cz))
            if not any(rect.distance(b) < ZEBRA_CLEAR for b in boxes):
                break
            along += 0.5
        lines.append({"x": round(cx, 1), "z": round(cz, 1), "th": _angle(t), "w": round(width, 1)})
    return lines


def _discs(ways, junctions: Junctions, by_node, frame):
    discs = []
    for ref in sorted(junctions.nodes):
        incident = {id(w): w for w, _ in by_node.get(ref, [])}.values()
        if any(_bridge(w["tags"]) or _layer(w["tags"]) != 0 for w in incident):
            continue
        x, z = _junction_pos(junctions, ref)
        if frame is not None and not (frame["x0"] <= x <= frame["x1"] and frame["z0"] <= z <= frame["z1"]):
            continue
        radius = max(world_roads.width(w["tags"]) for w in incident) / 2 + 0.3
        discs.append([round(x, 1), round(z, 1), round(radius, 2)])
    return discs


def _document(sets, heads, stop_lines, discs):
    ordered = sorted(sets, key=lambda s: (s["x"], s["z"], s["id"]))
    return {
        "format": FORMAT, "source": SOURCE,
        "junctions": discs,
        "sets": [[s["id"], s["x"], s["z"], s["kind"], s["group"]] for s in ordered],
        "heads": [[h["set"], h["x"], h["z"], h["th"], h["axis"], 1 if h["ped"] else 0, 1 if h["deck"] else 0]
                  for h in sorted(heads, key=lambda h: (h["x"], h["z"], h["set"]))],
        "stopLines": [[s["x"], s["z"], s["th"], s["w"]] for s in sorted(stop_lines, key=lambda s: (s["x"], s["z"]))],
    }


def _stats(stats, sets, heads, stop_lines, discs):
    return {**stats, "sets": len(sets), "junctionSets": sum(1 for s in sets if s["kind"] == JUNCTION),
            "crossingSets": sum(1 for s in sets if s["kind"] == CROSSING), "carHeads": sum(1 for h in heads if not h["ped"]),
            "pedHeads": sum(1 for h in heads if h["ped"]), "stopLines": len(stop_lines), "discs": len(discs)}


class Obstacles:
    """What the tiles draw, as shapely indexes: carriageways of ground roads, tram ways, buildings, water, sidewalks,
    bridge decks. A mast spot is blocked on the first four (a deck mast only by a building or the water)."""

    TRAM_HALF = 1.8     # m: a tram way's corridor

    def __init__(self, roads, trams, buildings, water, walks, decks):
        from shapely import STRtree
        from shapely.geometry import LineString, Polygon
        self._roads = [LineString(pts).buffer(half + 0.15, cap_style="flat") for pts, half in roads if len(pts) > 1]
        self._trams = [LineString(pts).buffer(self.TRAM_HALF, cap_style="flat") for pts in trams if len(pts) > 1]
        self._buildings = [Polygon(r).buffer(0.3) for r in buildings if len(r) > 2]
        self._water = [Polygon(r) for r in water if len(r) > 2]
        self._walks = [Polygon(r) for r in walks if len(r) > 2]
        self._decks = [LineString(pts).buffer(half + 0.3, cap_style="flat") for pts, half in decks if len(pts) > 1]
        self._deck_half = [half for pts, half in decks if len(pts) > 1]
        self._tree = {name: STRtree(getattr(self, "_" + name)) for name in
                      ("roads", "trams", "buildings", "water", "walks", "decks")}

    def _hits(self, name, x, z):
        from shapely.geometry import Point
        point = Point(x, z)
        geoms = getattr(self, "_" + name)
        return [i for i in self._tree[name].query(point, predicate="intersects")] if geoms else []

    def blocked(self, x, z, deck=False):
        if self._hits("buildings", x, z) or self._hits("water", x, z):
            return True
        if deck:
            return False
        return bool(self._hits("roads", x, z) or self._hits("trams", x, z) or self._hits("decks", x, z))

    def on_walk(self, x, z):
        return bool(self._hits("walks", x, z))

    def deck_half(self, x, z):
        hits = self._hits("decks", x, z)
        return max(self._deck_half[i] for i in hits) if hits else None

    @classmethod
    def from_files(cls, data_dir: Path, frame=None):
        roads, buildings, walks, decks = [], [], [], []
        for path in sorted((data_dir / "tiles").glob("*.json")):
            tile = json.loads(path.read_text(encoding="utf-8"))
            for road in tile.get("roads", []):
                if road.get("bridge"):
                    continue
                roads.append((road["pts"], max(road.get("w", 4), 2.5) / 2))
            buildings += [b["ring"] for b in tile.get("buildings", [])]
            walks += [w["ring"] for w in tile.get("walks", [])]
            for piece in tile.get("bridges", {}).get("pieces", []):
                decks.append((piece["pts"], piece["hw"]))
        trams = []
        tram_file = data_dir / "tram.json"
        if tram_file.exists():
            trams = json.loads(tram_file.read_text(encoding="utf-8")).get("ways", [])
        water = []
        global_file = data_dir / "global.json"
        if global_file.exists():
            for body in json.loads(global_file.read_text(encoding="utf-8")).get("water", []):
                water += body.get("rings", [])
        return cls(roads, trams, buildings, water, walks, decks)


def read(pbf: Path, meta: dict):
    """The extract's drivable ways and its signal and crossing nodes, in world metres."""
    import osmium
    from pyproj import Transformer

    transformer = Transformer.from_crs("EPSG:4326", "EPSG:2056", always_xy=True)
    origin = meta["origin"]
    ways, signals, crossings = [], [], []
    processor = osmium.FileProcessor(str(pbf)).with_locations().with_filter(osmium.filter.KeyFilter("highway"))
    for obj in processor:
        if obj.is_node():
            tags = dict(obj.tags)
            kind = tags.get("highway")
            if kind not in ("traffic_signals", "crossing"):
                continue
            x, z = to_world(obj.lon, obj.lat, origin, transformer)
            (signals if kind == "traffic_signals" else crossings).append({"id": obj.id, "x": x, "z": z, "tags": tags})
        elif obj.is_way():
            tags = dict(obj.tags)
            if not drivable(tags):
                continue
            pts = [to_world(n.location.lon, n.location.lat, origin, transformer) if n.location.valid() else None
                   for n in obj.nodes]
            if None in pts or len(pts) < 2:
                continue
            ways.append({"id": obj.id, "refs": [n.ref for n in obj.nodes], "pts": [list(p) for p in pts], "tags": tags})
    return ways, signals, crossings


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--pbf", required=True, type=Path)
    parser.add_argument("--meta", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    parser.add_argument("--tiles", type=Path, help="the PoC data dir: tiles/, tram.json, global.json for the mast checks")
    parser.add_argument("--crossings", type=Path, help="data/crossings.json: stop lines keep clear of its stripes")
    parser.add_argument("--no-discs", action="store_true")
    args = parser.parse_args(argv)
    meta = json.loads(args.meta.read_text(encoding="utf-8"))
    ways, signals, crossings = read(args.pbf, meta)
    frame = obstacles = None
    if args.tiles:
        frame = json.loads((args.tiles / "index.json").read_text(encoding="utf-8"))["frame"]
        obstacles = Obstacles.from_files(args.tiles)
    zebras = json.loads(args.crossings.read_text(encoding="utf-8"))["crossings"] if args.crossings else []
    doc, stats = build(ways, signals, crossings, obstacles, zebras, frame, junction_discs=not args.no_discs)
    args.out.write_text(json.dumps(doc, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"signals {stats['signals']}, sets {stats['sets']} ({stats['junctionSets']} junction / {stats['crossingSets']} crossing), "
          f"heads {stats['carHeads']} (+{stats['pedHeads']} ped), stopLines {stats['stopLines']}, discs {stats['discs']}; "
          f"masts moved {stats['moved']}, dropped {stats['dropped']}, duplicates {stats['duplicates']} -> {args.out}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
