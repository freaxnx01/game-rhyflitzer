#!/usr/bin/env python3
"""#1590: the road and rail tunnels of a PoC frame, cut out of the committed swissTLM3D structure extract
(swissTLM3D (c) swisstopo, Open Government Data, Quellenangabe Pflicht) into a TUN1 tunnels.json in game coordinates.

    python pipeline/tunnels_tlm.py --meta poc/webgpu-zuerich/data/meta.json \
        --out poc/webgpu-zuerich/data/tunnels.json --list

TLM files a tunnel as one KUNSTBAUTE record per piece, so the pieces of one tunnel are chained end to end first and
the chain is clipped to the frame box afterwards: an end that survives the clip is a portal, an end the clip made is
an "edge" the view closes with a wall. The axes carry the tunnel floor height, which OSM does not have.

#2773: TLM files a street passing under a square or a railway as "Unterfuehrung", not as a tunnel. Those go to a file of
their own, so the tunnels keep their ids and everything baked from them stays as it is:

    python pipeline/tunnels_tlm.py --meta poc/webgpu-zuerich/data/meta.json --underpasses \
        --out poc/webgpu-zuerich/data/underpass-axes.json

Which of them the page gets is decided over the terrain by poc/webgpu-zuerich/tools/underpasses.mjs.
"""
from __future__ import annotations

import argparse
import json
import math
import sys
from collections import defaultdict
from pathlib import Path

import lanes_geom
import tlm_structures

FORMAT = "TUN1"
SOURCE = "swissTLM3D © swisstopo"
KINDS = {"Tunnel", "Galerie"}            # a Bruecke/Unterfuehrung is no tunnel; #1151 already models the decks
UNDERPASS_FORMAT = "UPA1"
UNDERPASS_KINDS = {"Unterfuehrung"}       # #2773: not "mit Treppe" -- no car takes the stairs
FOOTWAYS = {"1m Weg", "2m Weg", "1m Wegfragment", "2m Wegfragment"}   # narrower than any street the car drives
LAYERS = ("road", "rail")
JOIN = 0.5                               # two pieces of one tunnel, or a side tube and its main tube, meet this near
GRID = 100.0                             # cell size of the axis index the portal rule asks
MOTORWAY = "Autobahn"
RAIL_WIDTH = 5.0                         # one track
DEFAULT_WIDTH = 7.0
WIDTHS = {"Autobahn": 11.0, "Autostrasse": 10.0, "Einfahrt": 7.0, "Ausfahrt": 7.0, "6m Strasse": 8.0,
          "4m Strasse": 7.0, "3m Strasse": 6.0, "2m Weg": 3.0, "1m Weg": 3.0}


def _distance(a, b) -> float:
    return math.dist(a[:2], b[:2])


def _lerp(a, b, t):
    return [a[i] + (b[i] - a[i]) * t for i in range(3)]


def _point_to_segment(p, a, b) -> float:
    dx, dy = b[0] - a[0], b[1] - a[1]
    span = dx * dx + dy * dy
    if span < 1e-12:
        return _distance(p, a)
    t = max(0.0, min(1.0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / span))
    return math.dist(p[:2], (a[0] + dx * t, a[1] + dy * t))


def _cells(a, b):
    for i in range(int(min(a[0], b[0]) // GRID), int(max(a[0], b[0]) // GRID) + 1):
        for j in range(int(min(a[1], b[1]) // GRID), int(max(a[1], b[1]) // GRID) + 1):
            yield i, j


class _Axes:
    """Every chain's axis segments in a GRID of cells, tagged with the chain they belong to."""

    def __init__(self, chains):
        self._cells = defaultdict(list)
        for chain, (pts, _members) in enumerate(chains):
            for a, b in zip(pts, pts[1:]):
                for cell in _cells(a, b):
                    self._cells[cell].append((chain, a, b))

    def touches_other_chain(self, p, chain: int) -> bool:
        i, j = int(p[0] // GRID), int(p[1] // GRID)
        for di in (-1, 0, 1):
            for dj in (-1, 0, 1):
                for other, a, b in self._cells.get((i + di, j + dj), ()):
                    if other != chain and _point_to_segment(p, a, b) <= JOIN:
                        return True
        return False


def _pieces(doc: dict, kinds):
    """One piece per part of every record of these kinds in the road and rail layer."""
    return [{"layer": r["l"], "kunstbaute": r["k"], "name": r["n"], "cls": r["o"], "pts": part}
            for r in doc["structures"] if r["k"] in kinds and r["l"] in LAYERS
            for part in r["p"] if len(part) >= 2]


def _endpoint_cells(group):
    cells = defaultdict(list)
    for index, piece in enumerate(group):
        for end in (0, -1):
            v = piece["pts"][end]
            cells[(int(v[0] // JOIN), int(v[1] // JOIN))].append((index, end))
    return cells


def _next_piece(cells, group, used, tail):
    """The unused piece of the group whose start or end meets `tail`, and which of its ends that is."""
    i, j = int(tail[0] // JOIN), int(tail[1] // JOIN)
    for di in (-1, 0, 1):
        for dj in (-1, 0, 1):
            for index, end in cells.get((i + di, j + dj), ()):
                if not used[index] and _distance(group[index]["pts"][end], tail) <= JOIN:
                    return index, end
    return None


def _grow(pts, members, cells, group, used):
    """Append the pieces that continue at the tail of `pts`; the shared vertex is kept once."""
    while True:
        found = _next_piece(cells, group, used, pts[-1])
        if found is None:
            return
        index, end = found
        used[index] = True
        members.append(group[index])
        more = list(group[index]["pts"])
        if end == -1:
            more.reverse()
        pts.extend(more[1:])


def _join(group):
    """One chain per run of pieces of this tunnel that meet end to end, as (points, members)."""
    cells, used, chains = _endpoint_cells(group), [False] * len(group), []
    for index, piece in enumerate(group):
        if used[index]:
            continue
        used[index] = True
        pts, members = list(piece["pts"]), [piece]
        _grow(pts, members, cells, group, used)
        pts.reverse()
        _grow(pts, members, cells, group, used)
        pts.reverse()
        chains.append((pts, members))
    return chains


def _chains(doc: dict, kinds):
    groups = defaultdict(list)
    for piece in _pieces(doc, kinds):
        groups[(piece["layer"], piece["kunstbaute"], piece["name"])].append(piece)
    return [chain for key in sorted(groups) for chain in _join(groups[key])]


def _span(a, b, box):
    """The part [t0, t1] of the segment ab inside the box, or None when it stays outside (Liang-Barsky)."""
    t0, t1 = 0.0, 1.0
    for axis, (lo, hi) in enumerate(((box[0], box[2]), (box[1], box[3]))):
        delta = b[axis] - a[axis]
        if abs(delta) < 1e-12:
            if not lo <= a[axis] <= hi:
                return None
            continue
        near, far = (lo - a[axis]) / delta, (hi - a[axis]) / delta
        if near > far:
            near, far = far, near
        t0, t1 = max(t0, near), min(t1, far)
        if t0 > t1:
            return None
    return t0, t1


def _clip(pts, box):
    """The runs of the polyline inside the box, with the y of a cut interpolated along the segment."""
    runs, run = [], None
    for a, b in zip(pts, pts[1:]):
        span = _span(a, b, box)
        if span is None:
            if run:
                runs.append(run)
            run = None
            continue
        t0, t1 = span
        if run is None:
            run = [_lerp(a, b, t0)]
        run.append(_lerp(a, b, t1))
        if t1 < 1.0:
            runs.append(run)
            run = None
    if run:
        runs.append(run)
    return runs


def _game_points(pts, meta):
    """LV95 metres to game coordinates, without the vertices the rounding collapses onto their neighbour."""
    origin, base = meta["origin"], meta["base"]
    out = []
    for v in pts:
        point = [round(v[0] - origin["E"], 1), round(origin["N"] - v[1], 1), round(v[2] - base, 2)]
        if not out or point[:2] != out[-1][:2]:
            out.append(point)
    return out


def _width(layer: str, cls: str) -> float:
    if layer == "rail":
        return RAIL_WIDTH
    return WIDTHS.get(cls, DEFAULT_WIDTH)


def _piece_length(piece) -> float:
    return sum(_distance(a, b) for a, b in zip(piece["pts"], piece["pts"][1:]))


def _leading_class(members) -> str:
    """The OBJEKTART of the longest piece of the chain: that is the tunnel's own class, not a short stub's."""
    return max(members, key=_piece_length)["cls"]


def _portal(end, chain_end, chain: int, axes: _Axes):
    """True at a real portal, "edge" where the box cut the chain, False where another tunnel continues."""
    if _distance(end, chain_end) > 1e-6:
        return "edge"
    return not axes.touches_other_chain(end, chain)


def length(tunnel: dict) -> float:
    """The axis length of a built tunnel, in metres."""
    return sum(math.dist(a, b) for a, b in zip(tunnel["pts"], tunnel["pts"][1:]))


def build(doc: dict, meta: dict, kinds=frozenset(KINDS)) -> dict:
    """The TUN1 document: every tunnel and gallery of the frame, in game coordinates, with its portals."""
    chains = _chains(doc, kinds)
    axes, box, tunnels = _Axes(chains), meta["bbox"]["lv95"], []
    for chain, (pts, members) in enumerate(chains):
        piece = members[0]
        for run in _clip(pts, box):
            game = _game_points(run, meta)
            if len(game) < 2:
                continue
            cls = _leading_class(members)
            tunnels.append({"id": 0, "kind": piece["layer"], "name": piece["name"], "cls": cls,
                            "gallery": piece["kunstbaute"] == "Galerie", "w": _width(piece["layer"], cls),
                            "pts": game, "portals": [_portal(run[0], pts[0], chain, axes),
                                                     _portal(run[-1], pts[-1], chain, axes)]})
    tunnels.sort(key=lambda t: (t["kind"], t["name"], t["pts"][0]))
    for index, tunnel in enumerate(tunnels):
        tunnel["id"] = index
    return {"format": FORMAT, "source": SOURCE, "tunnels": tunnels}


def beside_the_edge(doc: dict) -> dict:
    """#2808: TLM draws a motorway's axis along the inner edge of its carriageway (carriageways.py has the measure over the whole
    frame), in the direction of travel. A motorway tube is drawn around the middle of its floor, so it lies half its width to the
    right of that axis; around the axis itself the tubes of both directions lay on top of each other and the right lane ran
    through the tube's wall. Road tubes of every other class keep their axis, which runs down their middle."""
    for tunnel in doc["tunnels"]:
        if tunnel["kind"] == "road" and tunnel["cls"] == MOTORWAY:
            line = lanes_geom.offset_polyline([p[:2] for p in tunnel["pts"]], tunnel["w"] / 2)
            tunnel["pts"] = [[round(x, 1), round(z, 1), p[2]] for (x, z), p in zip(line, tunnel["pts"])]
    return doc


def build_underpasses(doc: dict, meta: dict) -> dict:
    """#2773: the UPA1 document: the axis of every street underpass of the frame, the footpaths left out."""
    streets = {**doc, "structures": [r for r in doc["structures"] if r["l"] == "road" and r["o"] not in FOOTWAYS]}
    return {"format": UNDERPASS_FORMAT, "source": SOURCE,
            "underpasses": build(streets, meta, UNDERPASS_KINDS)["tunnels"]}


def _lies_on(point, pts, tolerance: float) -> bool:
    for a, b in zip(pts, pts[1:]):
        dx, dz = b[0] - a[0], b[1] - a[1]
        span = dx * dx + dz * dz
        t = 0.0 if span == 0 else max(0.0, min(1.0, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dz) / span))
        if math.hypot(point[0] - (a[0] + t * dx), point[1] - (a[1] + t * dz)) <= tolerance:
            return True
    return False


def keep_ids(doc: dict, previous: dict, tolerance: float = 0.5) -> dict:
    """#1775: number the tunnels of a grown frame so that a tunnel of the previous document keeps its id (same kind, same name,
    every point of its axis on the new axis; of several candidates the first one not yet taken) and the new ones follow from len(previous). The tests and the baked sidecars
    name tunnels by id; with numbers in the sorted order every tunnel in a bigger frame would move. Two old pieces that a bigger frame joins into one tunnel
    share the id of the longer; the other id is not used again. The list is ordered by id."""
    tunnels, taken = doc["tunnels"], {}
    for old in sorted(previous["tunnels"], key=lambda o: -len(o["pts"])):   # the longest first: a short stub lies on a long axis too
        found = [t for t in tunnels if id(t) not in taken and t["kind"] == old["kind"] and t["name"] == old["name"]
                 and all(_lies_on(p, t["pts"], tolerance) for p in old["pts"])]
        if found:   # two pieces on one axis (a frame that holds both ends of a tunnel): the first in the sorted order
            taken[id(found[0])] = old["id"]
    following = max((old["id"] for old in previous["tunnels"]), default=-1) + 1
    for tunnel in tunnels:
        if id(tunnel) in taken:
            tunnel["id"] = taken[id(tunnel)]
        else:
            tunnel["id"], following = following, following + 1
    tunnels.sort(key=lambda t: t["id"])
    return doc


def write(doc: dict, path: Path) -> None:
    path.write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")


def report(doc: dict) -> None:
    """The tunnel list the README table is made of: name, kind, length, portals."""
    for tunnel in doc["tunnels"]:
        name = tunnel["name"] or "(unnamed)"
        portals = "/".join("portal" if p is True else "none" if p is False else p for p in tunnel["portals"])
        print(f"{name:28} {tunnel['kind']:5} {tunnel['cls']:12} {length(tunnel):7.0f} m  {portals}")


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--meta", type=Path, required=True, help="the frame's meta.json (origin, base, bbox)")
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--structures", type=Path, default=tlm_structures.DEFAULT)
    ap.add_argument("--list", action="store_true", dest="listing", help="print every tunnel of the frame")
    ap.add_argument("--keep-ids", type=Path, default=None, metavar="PREVIOUS",
                    help="#1775: a tunnels.json of a smaller frame: its tunnels keep their ids in this one")
    ap.add_argument("--underpasses", action="store_true", help="#2773: write the street underpasses instead of the tunnels")
    a = ap.parse_args(argv)
    print(f"reading the swissTLM3D structures of {a.structures}", file=sys.stderr, flush=True)
    doc = tlm_structures.load(a.structures)
    if doc is None:
        print(f"no structure extract at {a.structures}: run pipeline/tlm_structures.py first", file=sys.stderr)
        return 1
    meta = json.loads(a.meta.read_text(encoding="utf-8"))
    print(f"cutting the tunnels of {meta.get('name', a.meta)} out of {len(doc['structures'])} structures",
          file=sys.stderr, flush=True)
    if a.underpasses:
        out = build_underpasses(doc, meta)
        write(out, a.out)
        if a.listing:
            report({"tunnels": out["underpasses"]})
        print(f"wrote {a.out} ({a.out.stat().st_size / 1e3:.0f} KB): {len(out['underpasses'])} street underpasses")
        return 0
    out = beside_the_edge(build(doc, meta))
    if a.keep_ids:
        out = keep_ids(out, json.loads(a.keep_ids.read_text(encoding="utf-8")))
    write(out, a.out)
    if a.listing:
        report(out)
    road = sum(1 for t in out["tunnels"] if t["kind"] == "road")
    print(f"wrote {a.out} ({a.out.stat().st_size / 1e3:.0f} KB): {len(out['tunnels'])} tunnels, "
          f"{road} road, {len(out['tunnels']) - road} rail")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
