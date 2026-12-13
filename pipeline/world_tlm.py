#!/usr/bin/env python3
"""#1151: bridge and underpass heights from swissTLM3D. Matches the committed CH-wide structures extract
(tlm_structures.json.gz) to a world's rail decks (`railBridges`) and road bridges (`roads` with `bridge`) and writes

    "tlm":      [[t, y], ...]            the deck profile: t = metres from the piece start (0.1), y = game height (0.01)
    "tlmUnder": [[x, z, y, kind], ...]   what passes under the deck: kind "road" | "rail", y = its game height

onto each matched piece. Pieces with no match get no key and keep today's heights in the game.

    python pipeline/world_tlm.py --world data/world_hochrhein.json --mmh data/terrain_hochrhein.mmh [--structures PATH]

Patches the world in place; running it twice gives the same file (stale keys are dropped first).
Data: swissTLM3D (c) swisstopo, Open Government Data.
"""
from __future__ import annotations

import argparse
import json
import math
import sys
from pathlib import Path

import shapely
from shapely.geometry import LineString, Point
from shapely.strtree import STRtree

import mmh
import tlm_structures

SOURCE = "Bridge heights: swissTLM3D © swisstopo"
BRIDGE_KINDS = {"Bruecke", "Gedeckte Bruecke", "Bruecke mit Treppe", "Bruecke mit Galerie", "Steg"}
SAMPLE = 2.0          # m between the samples of a piece
MATCH_DIST = 8.0      # m: a sample matches an axis this near ...
MATCH_COS = 0.9       # ... that runs this parallel (|cos|)
MATCH_SHARE = 0.5     # a piece is matched when this share of its samples match
JUMP_WEIGHT = 2.0     # cost per metre of height jump between two samples of a piece (#1789, see _match_chain)
MAX_RISE = 1.0        # m of height per metre along a piece: a steeper step is a deck change, not a slope (_runs, _one_deck)
UNDER_DROP = 2.5      # m: a line this far below the deck axis passes under it
HERO_DIST = 15.0      # m: a piece this near a hero bridge landmark (index.html:1496-1497) never gets TLM
JOIN = 0.5            # m: pieces whose ends are this near belong to one chain (world.js bridgeChain)
END_SLACK = 3.0       # m: a sample may overshoot an axis end this far and still match
MARGIN = 100.0        # m: structures this far outside the road extent are not read
HEROES = ("holzbruecke", "fridolinsbruecke")
KEYS = ("tlm", "tlmUnder")


def _unit(a, b):
    d = math.hypot(b[0] - a[0], b[1] - a[1])
    return ((b[0] - a[0]) / d, (b[1] - a[1]) / d) if d else (0.0, 0.0)


def _direction(line: LineString, s: float):
    """Unit tangent of `line` at arc length s, taken over +-0.5 m (clamped at the ends)."""
    a = line.interpolate(max(s - 0.5, 0.0))
    b = line.interpolate(min(s + 0.5, line.length))
    return _unit((a.x, a.y), (b.x, b.y))


def _pieces(world: dict):
    for i, rb in enumerate(world.get("railBridges", [])):
        yield rb, "rail", rb["pts"]
    for r in world.get("roads", []):
        if r.get("bridge"):
            yield r, "road", r["pts"]


def _near_polyline(pts, x, z) -> float:
    return LineString(pts).distance(Point(x, z)) if len(pts) > 1 else math.inf


def _hero_ids(world: dict) -> set[int]:
    """ids (python `id`) of the pieces that are hero bridges: near a landmark, plus the chain of same-named generic
    roads touching them (mirrors index.html:1496-1497 and world.js bridgeChain, #78)."""
    marks = (world.get("anchors") or {}).get("landmarks") or {}
    pieces = list(_pieces(world))
    seeds = [k for k, (_, _, pts) in enumerate(pieces)
             if any(m in marks and _near_polyline(pts, marks[m]["x"], marks[m]["z"]) < HERO_DIST for m in HEROES)]
    chain = set(seeds)

    def ends(k):
        pts = pieces[k][2]
        return pts[0], pts[-1]

    def touches(k):
        return any(math.hypot(e[0] - q[0], e[1] - q[1]) <= JOIN for e in ends(k) for j in chain for q in ends(j))

    for seed in seeds:
        name = pieces[seed][0].get("n")
        if not name or pieces[seed][1] != "road":
            continue
        grew = True
        while grew:
            grew = False
            for k, (p, layer, _) in enumerate(pieces):
                if k in chain or layer != "road" or p.get("n") != name or not touches(k):
                    continue
                chain.add(k)
                grew = True
    return {id(pieces[k][0]) for k in chain}


def _lines(doc: dict, frame_e: float, frame_n: float, bounds):
    """Every TLM part in game coordinates: dicts {layer, kind, structure, line (3D)}, those meeting `bounds` only."""
    out = []
    for group, structure in (("structures", True), ("partners", False)):
        for f in doc.get(group, []):
            for part in f["p"]:
                pts = [(e - frame_e, frame_n - n, z) for e, n, z in part]
                if len(pts) < 2:
                    continue
                xs, zs = [p[0] for p in pts], [p[1] for p in pts]
                if max(xs) < bounds[0] or min(xs) > bounds[2] or max(zs) < bounds[1] or min(zs) > bounds[3]:
                    continue
                out.append({"layer": f["l"], "kind": f["k"], "structure": structure, "line": LineString(pts)})
    return out


def _sample_distances(length: float):
    n = int(length // SAMPLE)
    ds = [i * SAMPLE for i in range(n + 1)]
    if length - ds[-1] > 1e-6:
        ds.append(length)
    return ds


def _candidates(piece: LineString, s: float, axes, tree: STRtree):
    """Every parallel bridge axis within MATCH_DIST of the sample at arc length s: [(dist, axis index, TLM z, d)] with d
    the arc length of the sample's foot point on the axis. A sample past the end of an axis does not match it: an axis
    covering 40 % of a piece must not match 60 % of it."""
    p = piece.interpolate(s)
    u = _direction(piece, s)
    out = []
    for k in tree.query(p.buffer(MATCH_DIST)):
        axis = axes[k]
        d = axis.project(p)
        q = axis.interpolate(d)
        dist = p.distance(q)
        if dist > MATCH_DIST:
            continue
        v = _direction(axis, d)
        if abs(u[0] * v[0] + u[1] * v[1]) < MATCH_COS:
            continue
        if d <= 0.0 or d >= axis.length:
            overshoot = (p.x - q.x) * v[0] + (p.y - q.y) * v[1]
            if (overshoot if d > 0 else -overshoot) > END_SLACK:
                continue
        out.append((dist, int(k), q.z, d))
    return out


def _best_chain(runs: list) -> list:
    """The index into each sample's candidate list on the cheapest chain through them (Viterbi): the sum of the
    candidates' lateral distances plus JUMP_WEIGHT per metre of height jump between consecutive samples. Candidate
    lists come sorted by axis index, so a tie goes to the lower index and the chain is the same on every run."""
    costs = [c[0] for c in runs[0]]
    steps = []
    for before, here in zip(runs, runs[1:]):
        step = [min(range(len(before)), key=lambda k: costs[k] + JUMP_WEIGHT * abs(c[2] - before[k][2])) for c in here]
        costs = [c[0] + costs[k] + JUMP_WEIGHT * abs(c[2] - before[k][2]) for c, k in zip(here, step)]
        steps.append(step)
    chain = [min(range(len(costs)), key=lambda k: costs[k])]
    for step in reversed(steps):
        chain.append(step[chain[-1]])
    return chain[::-1]


def _match_chain(piece: LineString, samples: list, axes, tree: STRtree, skip=frozenset()) -> list:
    """(axis index, TLM z) per sample of the piece, or None where the sample matches no axis; axes in `skip` (owned by
    another piece) are ignored. #1789: the readings are one chain over the whole piece rather than the nearest axis per
    sample, so a deck running close and parallel to another one (the Brunau ramps, 8.5 m apart in height) keeps its own
    height instead of dipping onto its neighbour wherever that axis is a little nearer. A sample with no candidate does
    not break the chain -- a piece that turns off-parallel for a few metres is still one deck -- so the jump is paid
    between consecutive matched samples."""
    cands = [sorted((c for c in _candidates(piece, s, axes, tree) if c[1] not in skip), key=lambda c: c[1])
             for s in samples]
    matched = [i for i, c in enumerate(cands) if c]
    if not matched:
        return [None] * len(samples)
    out = [None] * len(samples)
    for i, k in zip(matched, _best_chain([cands[i] for i in matched])):
        out[i] = (cands[i][k][1], cands[i][k][2])
    return out


def _runs(samples: list, chain: list) -> list:
    """The chain's matched samples (indices) split wherever the height steps over MAX_RISE per metre along the piece:
    each run reads one deck."""
    runs, run = [], []
    for i in (i for i, m in enumerate(chain) if m is not None):
        if run and abs(chain[i][1] - chain[run[-1]][1]) > MAX_RISE * (samples[i] - samples[run[-1]]):
            runs.append(run)
            run = []
        run.append(i)
    return [*runs, run] if run else runs


def _within(axis: LineString, d: float) -> bool:
    return 0.0 < d < axis.length


def _stacked(piece: LineString, samples: list, run: list, chain: list, axes, tree: STRtree) -> bool:
    """True when, at a sample of the run, another axis runs parallel UNDER_DROP or more above or below the one the run
    reads, both beside the sample rather than past an end: the run reads one of two decks stacked over each other.
    Axes that only meet end to end (collinear bridges at different heights) give no such sample."""
    for i in run:
        k, z = chain[i]
        cands = [c for c in _candidates(piece, samples[i], axes, tree) if _within(axes[c[1]], c[3])]
        if any(c[1] == k for c in cands) and any(c[1] != k and abs(c[2] - z) >= UNDER_DROP for c in cands):
            return True
    return False


def _at_end(piece: LineString, s: float, axis: LineString) -> bool:
    """True when the sample at arc length s lies within END_SLACK of an end of the axis."""
    d = axis.project(piece.interpolate(s))
    return d <= END_SLACK or d >= axis.length - END_SLACK


def _end_to_end(piece: LineString, samples: list, chain: list, i: int, j: int, axes) -> bool:
    """True when samples i and j (consecutive matched ones) read two axes that meet end to end there: two bridges in a
    row at different heights, each read up to its end."""
    a, b = chain[i][0], chain[j][0]
    return a != b and _at_end(piece, samples[i], axes[a]) and _at_end(piece, samples[j], axes[b])


def _kept_runs(piece: LineString, samples: list, chain: list, runs: list, axes) -> list:
    """The longest run, and the runs joined to it end to end (_end_to_end) on either side; the others read a deck the
    piece does not run on (a stray axis near a piece end, or a TLM axis vertex that steps several metres) and go."""
    at = max(range(len(runs)), key=lambda r: len(runs[r]))
    lo, hi = at, at
    while lo > 0 and _end_to_end(piece, samples, chain, runs[lo - 1][-1], runs[lo][0], axes):
        lo -= 1
    while hi < len(runs) - 1 and _end_to_end(piece, samples, chain, runs[hi][-1], runs[hi + 1][0], axes):
        hi += 1
    return [i for run in runs[lo:hi + 1] for i in run]


def _one_deck(piece: LineString, samples: list, axes, tree: STRtree, skip=frozenset()) -> list:
    """_match_chain cut down to one deck. #1789: a chain whose height steps over MAX_RISE per metre reads more than one
    deck. Where a shorter run reads a deck stacked over or under another candidate (_stacked) -- the Brunau ramp 30166658
    runs 46 m right under the layer-3 decks, its OSM line nearer their axes than its own -- those axes are the
    neighbour's, and the chain is solved again without them, so the piece reads its own axis there. Of what is left, the
    longest run is kept with the runs that meet it end to end (_kept_runs); the readings of the others are dropped."""
    skip = set(skip)
    while True:
        chain = _match_chain(piece, samples, axes, tree, skip)
        runs = _runs(samples, chain)
        if len(runs) < 2:
            return chain
        keep = max(runs, key=len)
        mine = {chain[i][0] for i in keep}
        foreign = {chain[i][0] for run in runs if run is not keep and _stacked(piece, samples, run, chain, axes, tree)
                   for i in run} - mine - skip
        if not foreign:
            break
        skip |= foreign
    kept = set(_kept_runs(piece, samples, chain, runs, axes))
    return [m if i in kept else None for i, m in enumerate(chain)]


def _claims(line: LineString, axes, tree: STRtree) -> dict:
    """{axis index: (first d, last d)}: where along each axis the piece's samples fall, each sample counted for its
    nearest axis only (the one it would read)."""
    spans = {}
    for s in _sample_distances(line.length):
        cands = _candidates(line, s, axes, tree)
        if cands:
            _, k, _, d = min(cands, key=lambda c: c[0])
            lo, hi = spans.get(k, (d, d))
            spans[k] = (min(lo, d), max(hi, d))
    return spans


def _foreign_axes(claims: list, widths: list) -> list:
    """Per piece, the axes it must not read (#1326). A piece whose stretch of an axis lies inside the stretch of a longer
    and wider piece (plus END_SLACK) is only running under that deck, e.g. a footbridge leg skewed 8 degrees beneath a
    motorway, and the axis is the wider deck's. Pieces that meet end to end along one axis cover disjoint stretches and
    keep it, and so do equally wide neighbours (parallel tracks or carriageways, which share a bank height)."""
    skip = [set() for _ in claims]
    for i, mine in enumerate(claims):
        for k, (lo, hi) in mine.items():
            for j, theirs in enumerate(claims):
                if j == i or k not in theirs:
                    continue
                t_lo, t_hi = theirs[k]
                if widths[j] > widths[i] and t_hi - t_lo > hi - lo and t_lo - END_SLACK <= lo and hi <= t_hi + END_SLACK:
                    skip[i].add(k)
    return skip


def _under(piece: LineString, matched_axes, all_lines, all_tree: STRtree, base: float) -> list:
    reach = piece.buffer(MATCH_DIST)
    found = set()
    for axis in matched_axes:
        for k in all_tree.query(axis):
            other = all_lines[k]
            if other["line"] is axis or not axis.crosses(other["line"]):
                continue
            for x, z in shapely.get_coordinates(axis.intersection(other["line"])):
                pt = Point(x, z)
                if not reach.contains(pt):
                    continue
                z_deck = axis.interpolate(axis.project(pt)).z
                z_other = other["line"].interpolate(other["line"].project(pt)).z
                if z_deck - z_other >= UNDER_DROP:
                    found.add((round(float(x), 1), round(float(z), 1), round(float(z_other) - base, 2), other["layer"]))
    return [list(f) for f in sorted(found)]


def apply(world: dict, doc: dict, base: float) -> dict:
    """Write tlm / tlmUnder onto the world's matched rail decks and road bridges; stats {rail, road, under}."""
    for piece, _, _ in _pieces(world):
        for key in KEYS:
            piece.pop(key, None)
    world["sources"] = [s for s in world.get("sources", []) if s != SOURCE]
    stats = {"rail": 0, "road": 0, "under": 0}
    pieces = [p for p in _pieces(world) if len(p[2]) > 1]
    if not pieces:
        return stats
    xs = [pt[0] for _, _, pts in pieces for pt in pts] + [pt[0] for r in world.get("roads", []) for pt in r["pts"]]
    zs = [pt[1] for _, _, pts in pieces for pt in pts] + [pt[1] for r in world.get("roads", []) for pt in r["pts"]]
    bounds = (min(xs) - MARGIN, min(zs) - MARGIN, max(xs) + MARGIN, max(zs) + MARGIN)
    all_lines = _lines(doc, world["origin"]["E"], world["origin"]["N"], bounds)
    if not all_lines:
        return stats
    all_tree = STRtree([ln["line"] for ln in all_lines])
    bridge_axes = {}
    for layer in ("rail", "road"):
        axes = [ln["line"] for ln in all_lines if ln["structure"] and ln["layer"] == layer and ln["kind"] in BRIDGE_KINDS]
        bridge_axes[layer] = (axes, STRtree(axes) if axes else None)
    hero = _hero_ids(world)
    lines = [LineString(pts) for _, _, pts in pieces]
    skips = {}
    for layer in ("rail", "road"):
        axes, tree = bridge_axes[layer]
        idx = [i for i, (_, lay, _) in enumerate(pieces) if lay == layer and tree is not None and lines[i].length > 0]
        claims = [_claims(lines[i], axes, tree) for i in idx]
        for i, skip in zip(idx, _foreign_axes(claims, [pieces[i][0].get("w", 0.0) for i in idx])):
            skips[i] = skip
    for i, (piece, layer, pts) in enumerate(pieces):
        axes, tree = bridge_axes[layer]
        line = lines[i]
        if tree is None or line.length == 0 or id(piece) in hero:
            continue
        samples = _sample_distances(line.length)
        chain = _one_deck(line, samples, axes, tree, skips[i])
        hits = [(s, m) for s, m in zip(samples, chain) if m is not None]
        if len(hits) < MATCH_SHARE * len(samples):
            continue
        piece["tlm"] = [[round(s, 1), round(z - base, 2)] for s, (_, z) in hits]
        under = _under(line, [axes[k] for k in sorted({m[0] for _, m in hits})], all_lines, all_tree, base)
        if under:
            piece["tlmUnder"] = under
        stats[layer] += 1
        stats["under"] += len(under)
    if stats["rail"] or stats["road"]:
        world["sources"].append(SOURCE)
    return stats


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--world", required=True, type=Path, help="the world json to patch in place")
    ap.add_argument("--mmh", required=True, type=Path, help="the world's terrain (its base: game y = Z - base)")
    ap.add_argument("--structures", type=Path, default=tlm_structures.DEFAULT)
    a = ap.parse_args(argv)
    doc = tlm_structures.load(a.structures)
    if doc is None:
        print(f"world_tlm: {a.structures} not found", file=sys.stderr)
        return 2
    hdr, _ = mmh.read_mmh(a.mmh)
    world = json.loads(a.world.read_text(encoding="utf-8"))
    stats = apply(world, doc, hdr["base"])
    a.world.write_text(json.dumps(world, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"world_tlm: {stats}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
