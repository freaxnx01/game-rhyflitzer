#!/usr/bin/env python3
"""#2763: bakes data/church-index.json, the churches the Brunnen-Sammler counts (62 of assets/landmarks/churches plus
six landmark churches of assets/landmarks/index.json), so the page loads one small file and no GLB.

Each row: [id, name or null, cx, cz, kreis, x0, z0, x1, z1, footprint]. Coordinates are world metres (the page's frame:
x = E - e, z = -(N - n), origin from data/index.json). `name` is null where the data only has a placeholder ("Kirche
<OSM number>"). `footprint` is the OSM outline from landmarks-churches.yaml as a flat [x, z, x, z, ...] ring (simplified to
0.3 m, rounded to 0.1 m) or 0 for the landmark churches, whose model bounds box is the footprint. No year is baked: the
index's `year` is the GWR construction year, which is not reliably the building year.

    python3 poc/webgpu-zuerich/tools/church_index.py
"""
import json
import math
import re
import sys
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[1]
LANDMARK_CHURCHES = ['grossmuenster', 'fraumuenster', 'st-peter', 'wasserkirche', 'kirche-enge', 'liebfrauenkirche']
PLACEHOLDER = re.compile(r'^Kirche \d+$')
SIMPLIFY_M = 0.3


def simplify(ring, tolerance):
    """Douglas-Peucker on a closed ring (without the repeated last point)."""
    def distance(p, a, b):
        dx, dz = b[0] - a[0], b[1] - a[1]
        length = math.hypot(dx, dz)
        if length == 0:
            return math.hypot(p[0] - a[0], p[1] - a[1])
        return abs(dx * (a[1] - p[1]) - (a[0] - p[0]) * dz) / length

    def reduce(points):
        if len(points) < 3:
            return points
        worst, at = 0, 0
        for k in range(1, len(points) - 1):
            d = distance(points[k], points[0], points[-1])
            if d > worst:
                worst, at = d, k
        if worst <= tolerance:
            return [points[0], points[-1]]
        return reduce(points[:at + 1])[:-1] + reduce(points[at:])

    half = len(ring) // 2
    return reduce(ring[:half + 1])[:-1] + reduce(ring[half:] + [ring[0]])[:-1]


def centroid(ring):
    area = cx = cz = 0.0
    for (x0, z0), (x1, z1) in zip(ring, ring[1:] + ring[:1]):
        cross = x0 * z1 - x1 * z0
        area += cross
        cx += (x0 + x1) * cross
        cz += (z0 + z1) * cross
    if area == 0:
        return ring[0]
    return cx / (3 * area), cz / (3 * area)


def inside_ring(x, z, ring):
    inside = False
    j = len(ring) - 1
    for i in range(len(ring)):
        xi, zi = ring[i]
        xj, zj = ring[j]
        if (zi > z) != (zj > z) and x < (xj - xi) * (z - zi) / (zj - zi) + xi:
            inside = not inside
        j = i
    return inside


def kreis_of(x, z, kreise):
    for district in kreise:
        for outer, *holes in district['polys']:
            if inside_ring(x, z, outer) and not any(inside_ring(x, z, hole) for hole in holes):
                return district['number']
    return 0


def main():
    index = json.loads((ROOT / 'data/index.json').read_text())
    origin = index['origin']
    kreise = json.loads((ROOT / 'data/jump.json').read_text())['districts']['kreise']
    footprints = {}
    for entry in yaml.safe_load((ROOT / 'landmarks-churches.yaml').read_text())['landmarks']:
        ring = [[E - origin['E'], -(N - origin['N'])] for E, N in entry['select']['polygon']]
        if ring[0] == ring[-1]:
            ring.pop()
        footprints[entry['id']] = ring

    rows = []
    churches = json.loads((ROOT / 'assets/landmarks/churches/index.json').read_text())['landmarks']
    for key, entry in churches.items():
        ring = [[round(x, 1), round(z, 1)] for x, z in simplify(footprints[key], SIMPLIFY_M)]
        xs, zs = [p[0] for p in ring], [p[1] for p in ring]
        cx, cz = centroid(ring)
        name = None if PLACEHOLDER.match(entry['name']) else entry['name']
        flat = [v for p in ring for v in p]
        rows.append([key, name, round(cx, 1), round(cz, 1), kreis_of(cx, cz, kreise), min(xs), min(zs), max(xs), max(zs), flat])
    landmarks = json.loads((ROOT / 'assets/landmarks/index.json').read_text())['landmarks']
    for key in LANDMARK_CHURCHES:
        bounds = landmarks[key]['bounds']
        x0, z0, x1, z1 = bounds['min'][0], bounds['min'][2], bounds['max'][0], bounds['max'][2]
        cx, cz = (x0 + x1) / 2, (z0 + z1) / 2
        rows.append([key, landmarks[key]['name'], round(cx, 1), round(cz, 1), kreis_of(cx, cz, kreise), x0, z0, x1, z1, 0])
    out = ROOT / 'data/church-index.json'
    out.write_text(json.dumps({'format': 'CHI1', 'churches': rows}, separators=(',', ':'), ensure_ascii=False))
    placeholders = sum(1 for row in rows if row[1] is None)
    print(f'{len(rows)} churches, {placeholders} unnamed, {sum(1 for r in rows if r[4] == 0)} in no Kreis, {out.stat().st_size} bytes')


if __name__ == '__main__':
    sys.exit(main())
