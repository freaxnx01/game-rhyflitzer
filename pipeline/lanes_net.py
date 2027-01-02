"""#2783 (stage 1a of #2782): the lane network of the Zürich frame -> data/lanes.json (LAN1).

OSM ways that cars may drive become **edges** (way pieces between junction nodes), an edge carries **lanes** per direction, and
every junction **cluster** (one OSM node, or several nodes of a dual carriageway / tram median that belong together) lists its
**movements**: approach lane -> exit lane with a Bezier curve, the movements each one conflicts with, and the control of every
approach (signal group, stop, give way, priority to the right). `build` takes plain records (no osmium, no files): it is the contract.

Rules, in short (README "Lane network" has the long form):
- one-way: `oneway` yes/-1, roundabouts and motorways (OSM defaults); `oneway=reversible` is two-way; `oneway:psv` is ignored.
- cars only where `motor_vehicle`, else `vehicle`, else `access` allows them: no/private/permit/customers/agricultural/forestry/delivery
  keep them out; destination and permissive let them in. Lanes that `bus:lanes`/`psv:lanes`/`access:lanes`/`motor_vehicle:lanes` close to cars
  are dropped. Pedestrian streets, building passages and the ways the game does not draw are no roads.
- lanes: `lanes:forward/backward`, else `lanes` (odd: the extra lane is a middle turn lane, so each way gets `lanes // 2`), else 1 per
  direction (2 on a motorway/trunk). `turn:lanes` limits the movements of a lane; without it the leftmost lane of a multi-lane approach
  takes left turns, the rightmost right turns, all take straight on. No U-turns.
- the way ends at the frame edge: a lane leaving the frame is an **exit**, a lane coming in an **entry** (cars vanish and appear there).
  Dead ends and every lane that cannot drive on for ever are pruned (cul-de-sacs get no cars: simpler than a turning loop).
"""
from __future__ import annotations

import math
from collections import defaultdict

import lanes_geom as G

FORMAT = "LAN1"
SOURCE = "© OpenStreetMap contributors, ODbL"
Q = 0.1                    # m: every stored coordinate is a multiple of this
LINK = 25.0                # m: a link between two junction nodes this short is inside one junction
LINK_DIAG = 45.0           # m: a cluster merged from links never spans more than this
GROUP_DIAG = 90.0          # m: ... nor one merged from a signal group
GROUP_NODE_REACH = 25.0    # m: a signal set belongs to the junction node this close
INSIDE_PATH = 80.0         # m: the longest way through the inside of a cluster
CONFLICT_DIST = 2.0        # m: two movement curves this close conflict
SIGN_REACH = 25.0          # m: a stop or give-way sign this close to a junction end belongs to its approach
HEAD_BEHIND = 30.0         # m: a signal head this far before the end of an approach belongs to it
HEAD_BEYOND = 12.0
HEAD_SIDE = 10.0
THROUGH = math.radians(35)
UTURN = math.radians(150)
MIN_LANE = 1.0
MAX_CHORD = 40.0           # m: a movement whose curve would have to span more than this is dropped (a chain of staggered junctions)
FRAME_INSET = 4.0          # m: lanes end this far inside the frame (the drawn roads stop about 3 m inside it)
CAR_HALF = 0.9             # m: half the width of a car
LANE_COMFORT = 3.0         # m: a direction keeps a second lane only where the drawn carriageway gives each lane this much
FIT_SLACK = 0.3            # m: a lane may reach this far past the drawn carriageway edge
SERVICE_IN_BUILDING = 0.5  # a service way with this share of its length inside buildings is no road (garage, passage)

CLASS_CODE = {"motorway": 0, "motorway_link": 0, "trunk": 0, "trunk_link": 0, "primary": 1, "primary_link": 1, "secondary": 2,
              "secondary_link": 2, "tertiary": 3, "tertiary_link": 3, "unclassified": 4, "residential": 5, "living_street": 6,
              "service": 7}
# The width the page draws a way without a `width` tag (world_roads.WIDTH, kept equal by test_lanes_net): one carriageway of a
# motorway is 14 m wide without carriageways.py, which gives it the width of its own lanes (#2808). The lanes of the old table
# (7.5 m for the motorway) came out 2.2 to 2.5 m apart (#2787).
DRAWN_WIDTH = {"motorway": 14, "motorway_link": 7, "trunk": 9, "trunk_link": 7, "primary": 9, "primary_link": 7, "secondary": 8,
               "secondary_link": 6, "tertiary": 7, "tertiary_link": 6, "unclassified": 5.5, "residential": 5.5, "living_street": 5,
               "service": 4}
DEFAULT_SPEED = {0: 100, 1: 50, 2: 50, 3: 50, 4: 50, 5: 50, 6: 20, 7: 20}
MAIN_RANK = 3              # classes 0..3 (motorway to tertiary) have the right of way over the rest
NO_SERVICE = {"driveway", "parking_aisle", "drive-through"}
CAR_NO = {"no", "private", "permit", "customers", "agricultural", "forestry", "delivery"}
KIND_L, KIND_S, KIND_R = 0, 1, 2
CTL_FREE, CTL_SIGNAL, CTL_STOP, CTL_GIVE, CTL_RIGHT, CTL_MINOR = 0, 1, 2, 3, 4, 5
LEVEL_GROUND, LEVEL_BRIDGE, LEVEL_TUNNEL, LEVEL_UNDERPASS = 0, 1, 2, 3


def q(value: float) -> float:
    return round(round(value / Q) * Q, 1)


# ---------------------------------------------------------------------------------------------------------------- ways


def _int(value):
    return int(value) if isinstance(value, str) and value.isdigit() and int(value) >= 1 else None


def _allowed(tags) -> bool:
    for key in ("motor_vehicle", "vehicle", "access"):
        if key in tags:
            return tags[key] not in CAR_NO
    return True


def oneway_of(tags) -> int:
    """1 along the way, -1 against it, 0 two-way (OSM defaults for roundabouts and motorways)."""
    value = tags.get("oneway")
    if value in ("yes", "true", "1"):
        return 1
    if value in ("-1", "reverse"):
        return -1
    if value is not None:
        return 0
    if tags.get("junction") in ("roundabout", "circular") or tags.get("highway") in ("motorway", "motorway_link"):
        return 1
    return 0


def parse_speed(value):
    """km/h from an OSM `maxspeed` ('50', '30 km/h', '20 mph'); None for 'walk', zones and anything else."""
    if not isinstance(value, str):
        return None
    text = value.strip().lower()
    digits = ""
    for ch in text:
        if ch.isdigit():
            digits += ch
        else:
            break
    if not digits:
        return None
    speed = int(digits)
    if "mph" in text:
        speed = round(speed * 1.609)
    return speed if 5 <= speed <= 130 else None


def _lane_tokens(tags, key, forward: bool, oneway: int):
    suffixes = (":forward", "") if (forward and oneway == 1) else (":backward", "") if (not forward and oneway == -1) \
        else (":forward",) if forward else (":backward",)
    for suffix in suffixes:
        value = tags.get(key + suffix)
        if value is not None:
            return value.split("|")
    return None


def _turn_set(token: str):
    kinds = set()
    for part in token.split(";"):
        part = part.strip()
        if part in ("left", "sharp_left"):
            kinds.add(KIND_L)
        elif part == "slight_left":
            kinds.update((KIND_L, KIND_S))
        elif part in ("through", "merge_to_left", "merge_to_right"):
            kinds.add(KIND_S)
        elif part == "slight_right":
            kinds.update((KIND_R, KIND_S))
        elif part in ("right", "sharp_right"):
            kinds.add(KIND_R)
    return frozenset(kinds) if kinds else None


def lane_plan(tags, n: int, forward: bool, oneway: int, stats):
    """The lanes of one direction, leftmost first: [{turn: frozenset of KIND_* | None}] -- lanes closed to cars dropped."""
    if n <= 0:
        return []
    keep = [True] * n
    for key, closed in (("bus:lanes", ("designated", "yes")), ("psv:lanes", ("designated", "yes")), ("access:lanes", ("no", "designated")),
                        ("motor_vehicle:lanes", ("no",)), ("vehicle:lanes", ("no",))):
        tokens = _lane_tokens(tags, key, forward, oneway)
        if tokens is not None and len(tokens) == n:
            for i, token in enumerate(tokens):
                if token in closed or (key.startswith("bus") and token == "designated"):
                    keep[i] = False
    turn = None
    tokens = _lane_tokens(tags, "turn:lanes", forward, oneway)
    if tokens is not None:
        if len(tokens) == n:
            turn = [_turn_set(token) for token in tokens]
            stats["turnLanesRead"] += 1
        else:
            stats["turnLanesMismatch"] += 1
    plan = []
    for i in range(n):
        if keep[i]:
            plan.append({"turn": turn[i] if turn else None})
        else:
            stats["lanesClosed"] += 1
    return plan


def fit_lanes(n_this: int, n_other: int, w: float) -> int:
    """The most lanes (<= n_this) of one direction that stay on a carriageway `w` m wide: the OSM tag may name more lanes than
    the road the game draws has room for (its width comes from the class, not from `lanes`)."""
    span = w / 2 if n_other else w
    for n in range(n_this, 1, -1):
        if span / n < LANE_COMFORT:   # #2787: two lanes in 4.5 m put the cars 2.25 m apart, a car's width and a hand: one lane instead
            continue
        lw = G.lane_widths(w, n, n_other)
        outer = abs(G.lane_offset(n - 1, n, n_other, w)) if n_other else (n - 1) / 2 * lw
        if outer + CAR_HALF <= w / 2 + FIT_SLACK:
            return n
    return min(n_this, 1)


def cap_plan(plan, n: int):
    """`plan` reduced to `n` lanes: the extra lanes on the left merge into the first one, their turn sets united."""
    if len(plan) <= n:
        return plan
    head = plan[:len(plan) - n + 1]
    turns = [p["turn"] for p in head]
    merged = None if any(t is None for t in turns) else frozenset().union(*turns)
    return [{"turn": merged}] + plan[len(plan) - n + 1:]


def way_attrs(tags, stats, lane_span=None):
    """The car attributes of an OSM way, or None when cars do not drive on it (the reason is counted in `stats['skip']`).
    `lane_span` (#2808): the width its lanes take together where the bake knows it (a motorway, carriageways.py)."""
    highway = tags.get("highway")
    skip = stats["skip"]
    if highway not in CLASS_CODE:
        skip["not a car road"] += 1
        return None
    if highway == "service" and tags.get("service") in NO_SERVICE:
        skip["driveway or parking aisle"] += 1
        return None
    tunnel = tags.get("tunnel", "no")
    if tunnel in ("building_passage", "passage"):
        skip["building passage"] += 1
        return None
    if not _allowed(tags):
        skip["no car access"] += 1
        return None
    oneway = oneway_of(tags)
    cls = CLASS_CODE[highway]
    one = _int(tags.get("lanes"))
    fwd, bwd = _int(tags.get("lanes:forward")), _int(tags.get("lanes:backward"))
    default = 2 if cls == 0 else 1
    if oneway == 1:
        n_f, n_b = one or fwd or default, 0
    elif oneway == -1:
        n_f, n_b = 0, one or bwd or default
    elif fwd and bwd:
        n_f, n_b = fwd, bwd
    elif one:
        n_f = fwd or max(1, one // 2)
        n_b = bwd or max(1, one // 2)
    else:
        n_f = fwd or default
        n_b = bwd or default
    n_f, n_b = min(n_f, 4), min(n_b, 4)
    plan_f = lane_plan(tags, n_f, True, oneway, stats)
    plan_b = lane_plan(tags, n_b, False, oneway, stats)
    if not plan_f and not plan_b:
        skip["every lane closed to cars"] += 1
        return None
    width = tags.get("width", "")
    try:
        w = float(width.split()[0].replace(",", ".")) if width else None
    except ValueError:
        w = None
    w = round(w, 1) if w and 2.0 <= w <= 30 else DRAWN_WIDTH[highway]
    w = lane_span or w
    for side in ("f", "b"):
        plan, other = (plan_f, plan_b) if side == "f" else (plan_b, plan_f)
        fits = fit_lanes(len(plan), len(other), w)
        if fits < len(plan):
            stats["lanesCapped"] += len(plan) - fits
            capped = cap_plan(plan, fits)
            if side == "f":
                plan_f = capped
            else:
                plan_b = capped
    level = LEVEL_GROUND
    if tags.get("bridge", "no") != "no":
        level = LEVEL_BRIDGE
    elif tunnel not in ("no",):
        level = LEVEL_TUNNEL
    speed = parse_speed(tags.get("maxspeed")) or DEFAULT_SPEED[cls]
    return {"cls": cls, "level": level, "speed": speed, "w": w, "plan_f": plan_f, "plan_b": plan_b,
            "round": tags.get("junction") in ("roundabout", "circular")}


# ---------------------------------------------------------------------------------------------------------------- edges


def clip_run(pts, refs, frame, new_node):
    """The pieces of a way that lie inside `frame` ({x0, x1, z0, z1}): [(refs, pts, cut_start, cut_end)]; a piece that leaves the
    frame ends on its border at a synthetic node."""
    def inside(p):
        return frame["x0"] <= p[0] <= frame["x1"] and frame["z0"] <= p[1] <= frame["z1"]

    def border(a, b):
        """The point where the segment a (inside) -> b (outside) crosses the frame border."""
        lo = 0.0
        hi = 1.0
        for _ in range(30):
            mid = (lo + hi) / 2
            p = (a[0] + (b[0] - a[0]) * mid, a[1] + (b[1] - a[1]) * mid)
            lo, hi = (mid, hi) if inside(p) else (lo, mid)
        return (a[0] + (b[0] - a[0]) * lo, a[1] + (b[1] - a[1]) * lo)

    pieces, cur_refs, cur_pts, cut_start = [], [], [], False
    for i, p in enumerate(pts):
        if inside(p):
            if not cur_pts and i > 0 and not inside(pts[i - 1]):
                cur_refs, cur_pts, cut_start = [new_node()], [border(p, pts[i - 1])], True
            cur_refs.append(refs[i])
            cur_pts.append(p)
        elif cur_pts:
            cur_refs.append(new_node())
            cur_pts.append(border(pts[i - 1], p))
            pieces.append((cur_refs, cur_pts, cut_start, True))
            cur_refs, cur_pts, cut_start = [], [], False
    if len(cur_pts) >= 2:
        pieces.append((cur_refs, cur_pts, cut_start, False))
    return [piece for piece in pieces if len(piece[1]) >= 2]


def polyline_length(pts) -> float:
    return G.length_of(pts)


def make_edges(ways, frame, stats):
    """Edges: the pieces of the car ways between junction nodes. Returns (edges, cut_nodes)."""
    counter = [0]
    cut_nodes = set()
    stats["closedWays"] = closed = set()

    def new_node():
        counter[0] -= 1
        cut_nodes.add(counter[0])
        return counter[0]

    runs = []
    for way in ways:
        attrs = way_attrs(way["tags"], stats, way.get("laneWidth"))
        if attrs is None:
            closed.add(way["id"])
            continue
        stats["ways"] += 1
        pts = [(q(p[0]), q(p[1])) for p in way["pts"]]
        for refs, rpts, cut_s, cut_e in clip_run(pts, list(way["refs"]), frame, new_node):
            rpts = [(q(p[0]), q(p[1])) for p in rpts]
            runs.append({"way": way["id"], "refs": refs, "pts": rpts, "attrs": attrs, "cutS": cut_s, "cutE": cut_e})
    seen = defaultdict(int)
    for run in runs:
        last = len(run["refs"]) - 1
        for k, ref in enumerate(run["refs"]):
            seen[ref] += 2 if k in (0, last) else 1
    edges = []
    for run in runs:
        last = len(run["refs"]) - 1
        cuts = [k for k, ref in enumerate(run["refs"]) if k in (0, last) or seen[ref] >= 2]
        for a, b in zip(cuts, cuts[1:]):
            pts = run["pts"][a:b + 1]
            length = polyline_length(pts)
            if length < 0.2:
                stats["skip"]["zero-length piece"] += 1
                continue
            attrs = run["attrs"]
            edges.append({
                "refs": run["refs"][a:b + 1], "pts": pts, "cls": attrs["cls"], "level": attrs["level"], "speed": attrs["speed"],
                "w": attrs["w"], "round": attrs["round"], "plan_f": attrs["plan_f"], "plan_b": attrs["plan_b"],
                "startway": run["way"], "endway": run["way"], "ways": {run["way"]},
                "cutS": run["cutS"] and a == 0, "cutE": run["cutE"] and b == last, "dead": False})
    return edges, cut_nodes


def drop_service_in_buildings(edges, buildings, stats):
    """Service ways (garages, passages, courtyards) that run through houses are no roads for cars."""
    if not buildings:
        return edges
    import shapely
    tree = shapely.STRtree(buildings)
    kept = []
    for e in edges:
        if e["cls"] != CLASS_CODE["service"] or e["level"] != LEVEL_GROUND:
            kept.append(e)
            continue
        line = shapely.LineString(e["pts"])
        inside = 0.0
        for i in tree.query(line, predicate="intersects"):
            inside += shapely.intersection(line, buildings[i]).length
        if line.length > 0 and inside / line.length >= SERVICE_IN_BUILDING:
            stats["serviceInBuildingsDropped"] += 1
        else:
            kept.append(e)
    return kept


def flip(edge):
    edge["refs"].reverse()
    edge["pts"].reverse()
    edge["plan_f"], edge["plan_b"] = edge["plan_b"], edge["plan_f"]
    edge["startway"], edge["endway"] = edge["endway"], edge["startway"]
    edge["cutS"], edge["cutE"] = edge["cutE"], edge["cutS"]


def n_f(edge) -> int:
    return len(edge["plan_f"])


def n_b(edge) -> int:
    return len(edge["plan_b"])


def _same_road(a, b) -> bool:
    return (a["cls"], a["level"], a["speed"], round(a["w"]), a["round"], n_f(a), n_b(a)) == \
           (b["cls"], b["level"], b["speed"], round(b["w"]), b["round"], n_f(b), n_b(b))


def merge_through_nodes(edges, stats):
    """A node where exactly two edges meet and the road goes on unchanged is no junction: the two edges become one."""
    ends = defaultdict(list)
    for edge in edges:
        ends[edge["refs"][0]].append(edge)
        ends[edge["refs"][-1]].append(edge)
    for node in list(ends):
        items = ends[node]
        if len(items) != 2 or items[0] is items[1] or items[0]["dead"] or items[1]["dead"]:
            continue
        first, second = items
        if first["refs"][-1] != node:
            flip(first)
        if second["refs"][0] != node:
            flip(second)
        if first["refs"][0] == node or second["refs"][-1] == node or not _same_road(first, second):
            continue
        first["refs"] = first["refs"] + second["refs"][1:]
        first["pts"] = first["pts"] + second["pts"][1:]
        first["plan_f"] = second["plan_f"]            # the turn lanes of the end the cars arrive at
        first["endway"] = second["endway"]
        first["cutE"] = second["cutE"]
        first["ways"] = first["ways"] | second["ways"]
        second["dead"] = True
        far = first["refs"][-1]
        ends[far] = [first if item is second else item for item in ends[far]]
        ends[node] = []
        stats["mergedThrough"] += 1
    return [edge for edge in edges if not edge["dead"]]


# ---------------------------------------------------------------------------------------------------------------- clusters


class Clusters:
    def __init__(self, nodes_pos):
        self.parent = {n: n for n in nodes_pos}
        self.box = {n: [p[0], p[1], p[0], p[1]] for n, p in nodes_pos.items()}

    def find(self, n):
        while self.parent[n] != n:
            self.parent[n] = self.parent[self.parent[n]]
            n = self.parent[n]
        return n

    def union(self, a, b, diag):
        ra, rb = self.find(a), self.find(b)
        if ra == rb:
            return True
        ba, bb = self.box[ra], self.box[rb]
        box = [min(ba[0], bb[0]), min(ba[1], bb[1]), max(ba[2], bb[2]), max(ba[3], bb[3])]
        if math.hypot(box[2] - box[0], box[3] - box[1]) > diag:
            return False
        self.parent[rb] = ra
        self.box[ra] = box
        return True


def build_clusters(edges, signals, stats):
    pos = {}
    ends = defaultdict(list)
    for e in edges:
        pos[e["refs"][0]] = e["pts"][0]
        pos[e["refs"][-1]] = e["pts"][-1]
        ends[e["refs"][0]].append(e)
        ends[e["refs"][-1]].append(e)
    clusters = Clusters(pos)
    round_node = {n for n, es in ends.items() if any(e["round"] for e in es)}

    def levels(n):
        return {e["level"] for e in ends[n]}

    def mergeable(a, b):
        return a not in round_node and b not in round_node and levels(a) == levels(b) and len(levels(a)) == 1

    for e in edges:
        a, b = e["refs"][0], e["refs"][-1]
        if a != b and polyline_length(e["pts"]) <= LINK and len(ends[a]) >= 3 and len(ends[b]) >= 3 and mergeable(a, b):
            clusters.union(a, b, LINK_DIAG)
    if signals:
        by_group = defaultdict(list)
        for sid, x, z, kind, group in signals["sets"]:
            by_group[group].append((x, z))
        grid = defaultdict(list)
        for n, p in pos.items():
            if len(ends[n]) >= 3 and n not in round_node:
                grid[(int(p[0] // 30), int(p[1] // 30))].append(n)
        for group, spots in by_group.items():
            picked = []
            for x, z in spots:
                best, best_d = None, GROUP_NODE_REACH
                for gx in range(int(x // 30) - 1, int(x // 30) + 2):
                    for gz in range(int(z // 30) - 1, int(z // 30) + 2):
                        for n in grid.get((gx, gz), ()):
                            d = math.hypot(pos[n][0] - x, pos[n][1] - z)
                            if d < best_d:
                                best, best_d = n, d
                if best is not None and best not in picked:
                    picked.append(best)
            for n in picked[1:]:
                if mergeable(picked[0], n) and clusters.union(picked[0], n, GROUP_DIAG):
                    stats["signalGroupMerges"] += 1
    return clusters, ends, pos, round_node


# ---------------------------------------------------------------------------------------------------------------- movements


def classify(delta: float) -> int | None:
    """KIND_* of a heading change (right turns have a positive delta: z points south), None for a U-turn."""
    if abs(delta) <= THROUGH:
        return KIND_S
    if abs(delta) > UTURN:
        return None
    return KIND_R if delta > 0 else KIND_L


def allowed_lanes(plan, kind: int):
    """Indices of the approach lanes that may take a movement of `kind`: the tagged ones, else the default lanes (a kind that no
    tag lists goes from the default lane, so strict tags never close a road)."""
    n = len(plan)
    if any(p["turn"] is not None for p in plan):
        lanes = [i for i, p in enumerate(plan) if p["turn"] is None or kind in p["turn"]]
        if lanes:
            return lanes
    if n == 1 or kind == KIND_S:
        return list(range(n))
    return [0] if kind == KIND_L else [n - 1]


def exit_lanes(kind: int, rank: int, count: int, a_lanes, m: int):
    """The exit lanes the approach lane at position `rank` of `a_lanes` takes onto a road with `m` lanes."""
    if kind == KIND_L:
        return [min(rank, m - 1)]
    if kind == KIND_R:
        return [max(0, m - 1 - (len(a_lanes) - 1 - rank))]
    lo = rank * m // count
    hi = max(lo, -(-(rank + 1) * m // count) - 1)
    return list(range(lo, min(hi, m - 1) + 1))


def parse_restrictions(relations):
    """The car-relevant `type=restriction` relations as {kind, from, via, via_type, to}; plus the tally of those left out."""
    out, left = [], defaultdict(int)
    for rel in relations:
        tags = rel["tags"]
        kind = tags.get("restriction")
        if kind is None:
            left["no plain restriction key"] += 1
            continue
        except_ = set(tags.get("except", "").replace(",", ";").split(";"))
        if except_ & {"motorcar", "motor_vehicle", "vehicle", "destination"}:
            left["does not apply to cars"] += 1
            continue
        if kind == "no_entry" or kind == "no_exit":
            left["no_entry/no_exit"] += 1
            continue
        members = {m["role"]: m for m in rel["members"] if m["role"] in ("from", "via", "to")}
        if "from" not in members or "to" not in members or "via" not in members:
            left["member missing"] += 1
            continue
        out.append({"kind": kind, "from": members["from"]["ref"], "via": members["via"]["ref"], "via_type": members["via"]["type"],
                    "to": members["to"]["ref"], "id": rel.get("id")})
    return out, dict(left)


def build(ways, relations, signals, signs, frame, drawn=None, buildings=None, underpasses=()):
    """The lane network and its tally. `ways`: [{id, refs, pts, tags}] in world metres; `relations`: [{id, tags, members:[{type, ref,
    role}]}]; `signals`: the parsed traffic.json document (sets, heads) or None; `signs`: [{id, x, z, kind: 'stop'|'give_way'}]."""
    stats = defaultdict(int)
    stats["skip"] = defaultdict(int)
    inner = {"x0": frame["x0"] + FRAME_INSET, "x1": frame["x1"] - FRAME_INSET, "z0": frame["z0"] + FRAME_INSET, "z1": frame["z1"] - FRAME_INSET}
    edges, cut_nodes = make_edges(ways, inner, stats)
    edges = drop_service_in_buildings(edges, buildings, stats)
    stats["edgesBeforeMerge"] = len(edges)
    edges = merge_through_nodes(edges, stats)
    mark_underpasses(edges, underpasses, stats)
    clusters, ends, pos, round_node = build_clusters(edges, signals, stats)
    for i, e in enumerate(edges):
        e["id"] = i
        e["ca"] = clusters.find(e["refs"][0])
        e["cb"] = clusters.find(e["refs"][-1])
        e["length"] = polyline_length(e["pts"])
    root_edges = defaultdict(list)
    for e in edges:
        if e["ca"] != e["cb"]:
            root_edges[e["ca"]].append((e, 0))
            root_edges[e["cb"]].append((e, 1))
    internal = defaultdict(list)
    for e in edges:
        if e["ca"] == e["cb"]:
            internal[e["ca"]].append(e)
    stats["internalLinks"] = sum(len(v) for v in internal.values())
    set_trims(edges, root_edges, cut_nodes)
    lanes = make_lanes(edges)
    mov, restr_report = make_movements(edges, lanes, root_edges, internal, clusters, pos, cut_nodes, relations, stats)
    return finish(edges, lanes, mov, restr_report, clusters, root_edges, pos, cut_nodes, signals, signs, frame, drawn, buildings,
                  round_node, stats)


def mark_underpasses(edges, underpasses, stats):
    """A tunnel way that lies on a street underpass of swissTLM3D (data/underpasses.json) is level 3, not 2."""
    if not underpasses:
        return
    import shapely
    from shapely.strtree import STRtree
    lines = [shapely.LineString([(p[0], p[1]) for p in line]) for line in underpasses if len(line) >= 2]
    tree = STRtree(lines)
    for e in edges:
        if e["level"] != LEVEL_TUNNEL:
            continue
        mid = shapely.Point(*e["pts"][len(e["pts"]) // 2])
        near = tree.query(mid.buffer(8.0))
        if len(near):
            e["level"] = LEVEL_UNDERPASS
            stats["underpassEdges"] += 1


def set_trims(edges, root_edges, cut_nodes):
    """How far before its junction every edge end stops: the rails end here and the movement curves start."""
    half = {}
    for root, items in root_edges.items():
        half[root] = max(e["w"] for e, _ in items) / 2
    for e in edges:
        e["trim"] = [0.0, 0.0]
        if e["ca"] == e["cb"]:
            continue
        for end, root, ref in ((0, e["ca"], e["refs"][0]), (1, e["cb"], e["refs"][-1])):
            arms = len(root_edges[root])
            if ref in cut_nodes:
                t = 0.0
            elif arms <= 2:
                t = 0.6
            else:
                t = max(4.5, half[root] + 2.0)
            e["trim"][end] = t
        total = e["length"]
        room = total - MIN_LANE
        if e["trim"][0] + e["trim"][1] > room:
            scale = max(0.0, room) / (e["trim"][0] + e["trim"][1])
            e["trim"] = [e["trim"][0] * scale, e["trim"][1] * scale]
        e["trim"] = [round(t, 1) for t in e["trim"]]


class Lane:
    __slots__ = ("id", "edge", "fwd", "idx", "offset", "rail", "head0", "head1", "alive", "moves", "ins", "exit", "entry", "plan")

    def __init__(self, edge, fwd, idx, n_this, n_other, plan):
        self.edge, self.fwd, self.idx, self.plan = edge, fwd, idx, plan
        self.offset = G.lane_offset(idx, n_this, n_other, edge["w"])
        self.rail = G.lane_rail(edge["pts"], fwd, self.offset, edge["trim"][0], edge["trim"][1])
        self.head0 = G.heading_at_start(self.rail)
        self.head1 = G.heading_at_end(self.rail)
        self.alive = True
        self.moves, self.ins = [], []
        self.exit = self.entry = False


def make_lanes(edges):
    lanes = []
    for e in edges:
        if e["ca"] == e["cb"]:
            continue
        nf, nb = n_f(e), n_b(e)
        for idx, plan in enumerate(e["plan_f"]):
            lane = Lane(e, True, idx, nf, nb, plan)
            lane.exit = e["cutE"]
            lane.entry = e["cutS"]
            lanes.append(lane)
        for idx, plan in enumerate(e["plan_b"]):
            lane = Lane(e, False, idx, nb, nf, plan)
            lane.exit = e["cutS"]
            lane.entry = e["cutE"]
            lanes.append(lane)
    for i, lane in enumerate(lanes):
        lane.id = i
    return lanes


class Move:
    __slots__ = ("a", "b", "kind", "cluster", "curve", "path", "conf", "alive")

    def __init__(self, a, b, kind, cluster, path):
        self.a, self.b, self.kind, self.cluster, self.path = a, b, kind, cluster, path
        p0, p3 = a.rail[-1], b.rail[0]
        self.curve = G.bezier_points(p0, a.head1, p3, b.head0)
        self.conf = []
        self.alive = True


def make_movements(edges, lanes, root_edges, internal, clusters, pos, cut_nodes, relations, stats):
    by_edge = defaultdict(list)
    for lane in lanes:
        by_edge[lane.edge["id"]].append(lane)
    restrictions, left = parse_restrictions(relations)
    restr_state = [{"r": r, "status": None, "removed": 0} for r in restrictions]
    by_way = defaultdict(list)
    for st in restr_state:
        by_way[st["r"]["from"]].append(st)
    present_ways = set()
    for e in edges:
        present_ways |= e["ways"]
    moves = []
    for root, items in root_edges.items():
        if len(items) < 2:
            continue
        links = defaultdict(list)    # node -> [(node, edge)]
        for e in internal.get(root, ()):
            if n_f(e):
                links[e["refs"][0]].append((e["refs"][-1], e))
            if n_b(e):
                links[e["refs"][-1]].append((e["refs"][0], e))
        exits = defaultdict(list)    # node -> [(edge, fwd)] leaving the cluster at that node
        arrivals = []                # (edge, fwd, node)
        for e, end in items:
            node = e["refs"][0] if end == 0 else e["refs"][-1]
            if end == 0:
                if n_f(e):
                    exits[node].append((e, True))
                if n_b(e):
                    arrivals.append((e, False, node))
            else:
                if n_b(e):
                    exits[node].append((e, False))
                if n_f(e):
                    arrivals.append((e, True, node))
        for edge, fwd, node in arrivals:
            reach = {node: ([node], [], 0.0)}
            stack = [node]
            while stack:
                cur = stack.pop()
                path_nodes, path_edges, dist = reach[cur]
                for nxt, link in links.get(cur, ()):
                    cost = dist + link["length"]
                    if nxt in reach or cost > INSIDE_PATH:
                        continue
                    reach[nxt] = (path_nodes + [nxt], path_edges + [link], cost)
                    stack.append(nxt)
            candidates = {}
            for n, (path_nodes, path_edges, dist) in reach.items():
                for ex, ex_fwd in exits.get(n, ()):
                    if ex is edge:
                        continue
                    key = (ex["id"], ex_fwd)
                    if key not in candidates or candidates[key][2] > dist:
                        candidates[key] = (ex, ex_fwd, dist, path_nodes, path_edges)
            a_lanes = by_edge[edge["id"]]
            a_lanes = [ln for ln in a_lanes if ln.fwd == fwd]
            came_from = edge["ca"] if fwd else edge["cb"]
            if not a_lanes:
                continue
            a_head = a_lanes[0].head1
            pairs = []
            for ex, ex_fwd, dist, path_nodes, path_edges in candidates.values():
                b_lanes = [ln for ln in by_edge[ex["id"]] if ln.fwd == ex_fwd]
                if not b_lanes:
                    continue
                if (ex["cb"] if ex_fwd else ex["ca"]) == came_from:
                    stats["uturnsViaParallelEdge"] += 1      # back to the junction it came from along a second road: a U-turn too
                    continue
                kind = classify(G.wrap(b_lanes[0].head0 - a_head))
                if kind is None:
                    stats["uturnsSkipped"] += 1
                    continue
                p_a, p_b = a_lanes[0].rail[-1], b_lanes[0].rail[0]
                if math.hypot(p_a[0] - p_b[0], p_a[1] - p_b[1]) > MAX_CHORD:
                    stats["longMovementsDropped"] += 1
                    continue
                pairs.append({"edge": ex, "fwd": ex_fwd, "kind": kind, "nodes": path_nodes, "links": path_edges, "lanes": b_lanes})
            apply_restrictions(edge, fwd, node, pairs, restr_state, by_way, stats)
            made = 0
            for pair in pairs:
                kind = pair["kind"]
                lanes_a = allowed_lanes([ln.plan for ln in a_lanes], kind)
                for rank, ai in enumerate(lanes_a):
                    for bj in exit_lanes(kind, rank, len(lanes_a), lanes_a, len(pair["lanes"])):
                        mv = Move(a_lanes[ai], pair["lanes"][bj], kind, root, pair["nodes"])
                        a_lanes[ai].moves.append(mv)
                        pair["lanes"][bj].ins.append(mv)
                        moves.append(mv)
                        made += 1
            # a lane with no movement of its own borrows its neighbour's: strict turn:lanes tags must not close a lane for good
            if made:
                for ln in a_lanes:
                    if ln.moves:
                        continue
                    donor = min((o for o in a_lanes if o.moves), key=lambda o: abs(o.idx - ln.idx))
                    for mv in list(donor.moves):
                        nm = Move(ln, mv.b, mv.kind, root, mv.path)
                        ln.moves.append(nm)
                        mv.b.ins.append(nm)
                        moves.append(nm)
                        stats["laneBorrowed"] += 1
    report = restriction_report(restr_state, present_ways, left, stats["closedWays"])
    return moves, report


def _link_ways(pair):
    return {w for link in pair["links"] for w in link["ways"]}


def apply_restrictions(edge, fwd, node, pairs, restr_state, by_way, stats):
    """Drop the (approach edge -> exit edge) pairs a `no_*`/`only_*` restriction forbids; remember what each restriction did.
    A pair passes the ways of the approach edge and of the short links inside the cluster; the restriction's `from` is any of those
    and its `to` the way the exit edge leaves on or a link the pair passes."""
    arrive_way = edge["endway"] if fwd else edge["startway"]
    for pair in pairs:
        pair["passed"] = {arrive_way} | _link_ways(pair)
    seen = []
    for pair in pairs:
        for way in pair["passed"]:
            for st in by_way.get(way, ()):
                if st not in seen:
                    seen.append(st)
    for st in seen:
        r = st["r"]
        if r["via_type"] == "n":
            applies = [p for p in pairs if r["from"] in p["passed"] and r["via"] in p["nodes"]]
        elif r["via_type"] == "w":
            applies = [p for p in pairs if r["from"] in p["passed"] and r["via"] in _link_ways(p)]
        else:
            continue
        if not applies:
            continue
        st["touched"] = True
        hits = [p for p in applies if (p["edge"]["startway"] if p["fwd"] else p["edge"]["endway"]) == r["to"] or r["to"] in _link_ways(p)]
        if r["kind"] == "no_u_turn":
            drop = []     # cars never turn round at a junction
        elif r["kind"].startswith("only_"):
            drop = [p for p in applies if p not in hits] if hits else []
        else:
            drop = hits
        for p in drop:
            pairs.remove(p)
        st["removed"] += len(drop)
        st["status"] = "applied" if st["removed"] else (st["status"] or "noop")


def restriction_report(restr_state, present_ways, left, closed):
    rep = {"read": len(restr_state) + sum(left.values()), "carRelevant": len(restr_state), "leftOut": left,
           "applied": 0, "noop": 0, "unmatched": 0, "unmatchedBy": defaultdict(int), "examples": {}}
    for st in restr_state:
        r = st["r"]
        if st["status"] == "applied":
            rep["applied"] += 1
        elif st["status"] == "noop":
            rep["noop"] += 1
        else:
            rep["unmatched"] += 1
            if r["from"] in closed or r["to"] in closed:
                reason = "a way is closed to cars"
            elif r["from"] not in present_ways or r["to"] not in present_ways:
                reason = "a way is not in the cut or lies outside the frame"
            elif not st.get("touched"):
                reason = "not at a junction of the network"
            else:
                reason = "no movement matched"
            rep["unmatchedBy"][reason] += 1
            if len(rep["examples"].setdefault(reason, [])) < 6:
                rep["examples"][reason].append({"from": r["from"], "via": r["via"], "to": r["to"], "kind": r["kind"]})
    rep["unmatchedBy"] = dict(rep["unmatchedBy"])
    return rep


# ---------------------------------------------------------------------------------------------------------------- pruning


def prune(lanes, moves, stats):
    """Keep the largest strongly connected set of lanes. Exit lanes feed a virtual hub that feeds every entry lane."""
    n = len(lanes)
    hub = n
    adj = [[] for _ in range(n + 1)]
    for mv in moves:
        adj[mv.a.id].append(mv.b.id)
    for lane in lanes:
        if lane.exit:
            adj[lane.id].append(hub)
        if lane.entry:
            adj[hub].append(lane.id)
    stats["lanesBeforePrune"] = n
    if n == 0:
        return
    comp = scc(adj)
    sizes = defaultdict(int)
    for lane in lanes:
        sizes[comp[lane.id]] += 1
    main = max(sizes, key=sizes.get)
    for lane in lanes:
        lane.alive = comp[lane.id] == main
    stats["lanesBeforePrune"] = n
    stats["lanesPruned"] = sum(1 for lane in lanes if not lane.alive)
    stats["componentSizes"] = sorted(sizes.values(), reverse=True)[:5]
    for mv in moves:
        mv.alive = mv.a.alive and mv.b.alive


def scc(adj):
    """Tarjan, iterative: the component number of every node."""
    n = len(adj)
    index = [-1] * n
    low = [0] * n
    on = [False] * n
    comp = [-1] * n
    stack, counter, ncomp = [], 0, 0
    for root in range(n):
        if index[root] != -1:
            continue
        work = [(root, 0)]
        index[root] = low[root] = counter
        counter += 1
        stack.append(root)
        on[root] = True
        while work:
            v, i = work[-1]
            if i < len(adj[v]):
                work[-1] = (v, i + 1)
                w = adj[v][i]
                if index[w] == -1:
                    index[w] = low[w] = counter
                    counter += 1
                    stack.append(w)
                    on[w] = True
                    work.append((w, 0))
                elif on[w]:
                    low[v] = min(low[v], index[w])
            else:
                work.pop()
                if work:
                    low[work[-1][0]] = min(low[work[-1][0]], low[v])
                if low[v] == index[v]:
                    while True:
                        w = stack.pop()
                        on[w] = False
                        comp[w] = ncomp
                        if w == v:
                            break
                    ncomp += 1
    return comp


# ---------------------------------------------------------------------------------------------------------------- conflicts


def conflicts_of(cluster_moves):
    """Pairs of movements of one cluster whose curves come within CONFLICT_DIST (crossing = 1) or end in one lane (merge = 2)."""
    import shapely
    lines = [shapely.LineString(mv.curve) for mv in cluster_moves]
    out = []
    for i, a in enumerate(cluster_moves):
        for j in range(i + 1, len(cluster_moves)):
            b = cluster_moves[j]
            if a.a is b.a:
                continue
            if a.b is b.b:
                out.append((i, j, 2))
            elif lines[i].distance(lines[j]) < CONFLICT_DIST:
                out.append((i, j, 1))
    return out


# ---------------------------------------------------------------------------------------------------------------- controls


def controls(edges, root_edges, pos, signals, signs, ends_cut, stats):
    """The control of every approach end: {(edge id, end): (code, a, b)}; end 0 = first node (cars of the backward lanes arrive)."""
    ctl = {}
    heads = []
    sets = {}
    if signals:
        sets = {row[0]: row for row in signals["sets"]}
        heads = [h for h in signals["heads"] if h[5] == 0 and h[0] in sets]
    grid = defaultdict(list)
    for h in heads:
        grid[(int(h[1] // 30), int(h[2] // 30))].append(h)
    sign_at = defaultdict(list)
    for s in signs:
        sign_at[s["id"]].append(s)
    ref_edge = defaultdict(list)
    for e in edges:
        for k, ref in enumerate(e["refs"]):
            if ref in sign_at:
                ref_edge[ref].append((e, k))

    def head_for(e, end):
        pts = e["pts"] if end == 1 else list(reversed(e["pts"]))
        p = pts[-1]
        t = G.unit(pts[-1][0] - pts[-2][0], pts[-1][1] - pts[-2][1])
        th = math.atan2(t[1], t[0])
        best, best_d = None, 1e9
        gx, gz = int(p[0] // 30), int(p[1] // 30)
        for cx in range(gx - 1, gx + 2):
            for cz in range(gz - 1, gz + 2):
                for h in grid.get((cx, cz), ()):
                    dx, dz = h[1] - p[0], h[2] - p[1]
                    along = dx * t[0] + dz * t[1]
                    side = -dx * t[1] + dz * t[0]
                    if not (-HEAD_BEHIND <= along <= HEAD_BEYOND and abs(side) <= HEAD_SIDE):
                        continue
                    if abs(G.wrap(h[3] - (th + math.pi))) > math.radians(45):
                        continue
                    d = math.hypot(dx, dz)
                    if d < best_d:
                        best, best_d = h, d
        return best

    for root, items in root_edges.items():
        arms = len(items)
        if arms < 3:
            continue
        ranks = [e["cls"] for e, _ in items]
        best_rank = min(ranks)
        for e, end in items:
            arrive_fwd = end == 1
            if not (n_f(e) if arrive_fwd else n_b(e)):
                continue
            h = head_for(e, end)
            if h is not None:
                ctl[(e["id"], end)] = (CTL_SIGNAL, sets[h[0]][4], h[4])
                stats["controlSignal"] += 1
    # stop and give-way signs
    for ref, hits in ref_edge.items():
        for e, k in hits:
            if k == 0 or k == len(e["refs"]) - 1:
                continue
            along = G.length_of(e["pts"][:k + 1])
            total = e["length"]
            end = 0 if along <= total - along else 1
            dist = min(along, total - along)
            if dist > SIGN_REACH or len(root_edges[e["ca"] if end == 0 else e["cb"]]) < 3:
                stats["signsNoJunction"] += 1
                continue
            _put_sign(ctl, e, end, sign_at[ref][0]["kind"], stats)
    for ref, hits in ref_edge.items():
        for e, k in hits:
            if k in (0, len(e["refs"]) - 1):
                end = 0 if k == 0 else 1
                root = e["ca"] if end == 0 else e["cb"]
                items = root_edges.get(root, [])
                if len(items) < 3:
                    continue
                worst = max(x["cls"] for x, _ in items)
                best = min(x["cls"] for x, _ in items)
                if e["cls"] == worst and worst > best:
                    _put_sign(ctl, e, end, sign_at[ref][0]["kind"], stats)
    # priority to the right, minor roads, roundabout entries
    for root, items in root_edges.items():
        if len(items) < 3:
            continue
        best_rank = min(e["cls"] for e, _ in items)
        ring = any(e["round"] for e, _ in items)
        for e, end in items:
            key = (e["id"], end)
            if key in ctl:
                continue
            if ring:
                code = CTL_FREE if e["round"] else CTL_GIVE
            elif best_rank <= MAIN_RANK and e["cls"] > MAIN_RANK:
                code = CTL_MINOR
            elif e["cls"] > best_rank and e["cls"] >= best_rank + 1 and best_rank <= MAIN_RANK:
                code = CTL_MINOR
            elif best_rank == 0:
                code = CTL_FREE
            else:
                code = CTL_RIGHT
            ctl[key] = (code, 0, 0)
    return ctl


def _put_sign(ctl, e, end, kind, stats):
    key = (e["id"], end)
    if ctl.get(key, (0,))[0] == CTL_SIGNAL:
        return
    code = CTL_STOP if kind == "stop" else CTL_GIVE
    ctl[key] = (code, 0, 0)
    stats["controlStop" if code == CTL_STOP else "controlGive"] += 1


# ---------------------------------------------------------------------------------------------------------------- violations


def violations(lanes, moves, drawn, buildings, stats, limit=400):
    """Lanes that leave the drawn carriageway and curves that leave road or junction surface or run through a building."""
    out = []
    if drawn is None:
        return out
    import shapely
    if drawn.get("all") is not None:
        shapely.prepare(drawn["all"])
    tree = shapely.STRtree(buildings) if buildings else None

    def outside(line, level, tol):
        geom = drawn["all"]
        if geom is None or shapely.contains(geom, line):
            return 0.0, None
        diff = shapely.difference(line, geom)
        if diff.is_empty or diff.length <= tol:
            return 0.0, None
        c = diff.representative_point()
        return diff.length, (round(c.x, 1), round(c.y, 1))

    def in_building(line, level):
        if tree is None or level != LEVEL_GROUND:
            return 0.0, None
        total, spot = 0.0, None
        for i in tree.query(line, predicate="intersects"):
            part = shapely.intersection(line, buildings[i])
            if part.length > 0.5:
                total += part.length
                spot = spot or (round(part.representative_point().x, 1), round(part.representative_point().y, 1))
        return total, spot

    for lane in lanes:
        if not lane.alive or lane.edge["level"] in (LEVEL_TUNNEL, LEVEL_UNDERPASS):
            continue
        line = shapely.LineString(lane.rail)
        length, spot = outside(line, lane.edge["level"], 1.5)
        if spot:
            out.append(("lane off the drawn road", lane.id, spot, round(length, 1)))
        length, spot = in_building(line, lane.edge["level"])
        if spot:
            out.append(("lane in a building", lane.id, spot, round(length, 1)))
    for mv in moves:
        if not mv.alive or mv.a.edge["level"] in (LEVEL_TUNNEL, LEVEL_UNDERPASS) or mv.b.edge["level"] in (LEVEL_TUNNEL, LEVEL_UNDERPASS):
            continue
        line = shapely.LineString(mv.curve)
        level = mv.a.edge["level"]
        length, spot = outside(line, level, 2.0)
        if spot:
            out.append(("movement off road and junction", (mv.a.id, mv.b.id), spot, round(length, 1)))
        length, spot = in_building(line, level)
        if spot:
            out.append(("movement in a building", (mv.a.id, mv.b.id), spot, round(length, 1)))
    counts = defaultdict(int)
    for kind, *_ in out:
        counts[kind] += 1
    stats["violations"] = dict(counts)
    return out


# ---------------------------------------------------------------------------------------------------------------- output


def finish(edges, lanes, moves, restr_report, clusters, root_edges, pos, cut_nodes, signals, signs, frame, drawn, buildings,
           round_node, stats):
    prune(lanes, moves, stats)
    ctl = controls(edges, root_edges, pos, signals, signs, cut_nodes, stats)
    viol = violations(lanes, moves, drawn, buildings, stats)
    by_root = defaultdict(list)
    for mv in moves:
        if mv.alive:
            by_root[mv.cluster].append(mv)
    conflicts = {}
    for root, mvs in by_root.items():
        mvs.sort(key=lambda m: (m.a.id, m.b.id))
        conflicts[root] = conflicts_of(mvs)
    return {"edges": edges, "lanes": lanes, "moves": by_root, "conflicts": conflicts, "ctl": ctl, "violations": viol,
            "restrictions": restr_report, "stats": stats, "root_pos": pos, "frame": frame, "clusters": clusters, "sigs": [],
            "sig_index": {}}


# ---------------------------------------------------------------------------------------------------------------- encoding


def lane_mask(edge_lanes, fwd, n):
    mask = 0
    for lane in edge_lanes:
        if lane.fwd == fwd and lane.alive:
            mask |= 1 << lane.idx
    return mask


def encode(net):
    """The LAN1 document: edges (centre lines in decimetres, attributes packed into one int), movements and conflicts per junction."""
    edges = [e for e in net["edges"] if e["ca"] != e["cb"]]
    lanes_by_edge = defaultdict(list)
    for lane in net["lanes"]:
        lanes_by_edge[lane.edge["id"]].append(lane)
    keep = [e for e in edges if any(l.alive for l in lanes_by_edge[e["id"]])]
    lane_id = {}
    rows, pts_flat = [], []
    prev = [0, 0]
    next_id = 0
    for e in keep:
        mf, mb = lane_mask(lanes_by_edge[e["id"]], True, n_f(e)), lane_mask(lanes_by_edge[e["id"]], False, n_b(e))
        for lane in sorted(lanes_by_edge[e["id"]], key=lambda l: (not l.fwd, l.idx)):
            if lane.alive:
                lane_id[lane.id] = next_id
                next_id += 1
        flags = (1 if e["cutS"] else 0) | (2 if e["cutE"] else 0)
        attr = e["cls"] | (e["level"] << 3) | (flags << 5) | ((e["speed"] // 5) << 7) | (n_f(e) << 12) | (n_b(e) << 15) \
            | (mf << 18) | (mb << 22)
        c0, c1 = net["ctl"].get((e["id"], 0)), net["ctl"].get((e["id"], 1))
        rows.append([len(e["pts"]), attr, round(e["w"] * 10), round(e["trim"][0] * 10), round(e["trim"][1] * 10),
                     _ctl_code(c0, net), _ctl_code(c1, net)])
        for p in e["pts"]:
            dm = (round(p[0] * 10), round(p[1] * 10))
            pts_flat += [dm[0] - prev[0], dm[1] - prev[1]]
            prev = list(dm)
    movements, conflict_flat, junctions = [], [], []
    last_from = 0
    for root in sorted(net["moves"], key=lambda r: net["root_pos"][r][0]):
        mvs = net["moves"][root]
        base = len(movements) // 2
        for mv in mvs:
            frm = lane_id[mv.a.id]
            movements += [frm - last_from, lane_id[mv.b.id] * 4 + min(mv.kind, 3)]
            last_from = frm
        px, pz = net["root_pos"][root]
        confs = net["conflicts"].get(root, [])
        junctions.append([round(px * 10), round(pz * 10), len(mvs), len(confs)])
        for i, j, t in confs:
            conflict_flat.append((i * 1024 + j) * 2 + (t - 1))
    return {"format": FORMAT, "source": SOURCE, "q": Q, "frame": net["frame"], "lanes": next_id, "edges": rows, "pts": pts_flat,
            "sigs": net["sigs"], "junctions": junctions, "moves": movements, "conflicts": conflict_flat}, lane_id


def _ctl_code(c, net):
    if c is None:
        return 0
    if c[0] != CTL_SIGNAL:
        return c[0]
    key = (c[1], c[2])
    sigs = net.setdefault("sigs", [])
    index = net.setdefault("sig_index", {})
    if key not in index:
        index[key] = len(sigs)
        sigs.append([c[1], c[2]])
    return 8 + index[key]
