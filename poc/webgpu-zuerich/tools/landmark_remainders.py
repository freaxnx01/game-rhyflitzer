"""PoC Zürich: what is left of a replaced OSM outline beside its landmark model.

A landmark model can stand in for an OSM building that is larger than the model: OSM draws the Landesmuseum's castle and its
2016 wing as one outline, the swissBUILDINGS3D model is the castle alone. This writes assets/landmarks/remainders.json,
{ <landmark id>: [{ "of": <building id>, "ring": [[x, z], ...] }] }: the parts of each replaced outline outside the model,
150 m² or more each. The page draws them as buildings again (js/main.js), with the facade and height of the outline.

"Outside the model" is outside the convex hull of its footprint: the tiles keep only the outer ring of an OSM building, so
the castle's courtyard is part of the outline, and without the hull the courtyard would come back as a 14 m block. What the
model encloses is a courtyard; the price is that the part of a wing that reaches into the hull is not drawn.

    node landmark-replaces.mjs <repo>/poc/webgpu-zuerich <scratch>/footprints.json      (see that file's head)
    pipeline/.venv/bin/python poc/webgpu-zuerich/tools/landmark_remainders.py <scratch>/footprints.json

Needs shapely (in the pipeline's venv).
"""
import json
import sys
from pathlib import Path

from shapely.geometry import Polygon
from shapely.ops import unary_union

POC = Path(__file__).resolve().parents[1]
MODEL_MARGIN = 0.5    # m the model's footprint is grown by, so no sliver of wall is left along it
THIN = 1.5            # m: what is left is opened by this much, which drops strips thinner than 3 m
MIN_AREA = 150        # m²: a smaller rest is not worth a building


def model_footprint(triangles):
    faces = [Polygon([(t[0], t[1]), (t[2], t[3]), (t[4], t[5])]) for t in triangles]
    return unary_union([face for face in faces if face.is_valid and face.area > 1e-3]).convex_hull.buffer(MODEL_MARGIN)


def remainders(outline, footprint):
    rest = outline.difference(footprint).buffer(-THIN).buffer(THIN, join_style=2)
    parts = list(rest.geoms) if hasattr(rest, "geoms") else [rest]
    return [part.simplify(0.2) for part in parts if part.area >= MIN_AREA]


def main(footprints_path):
    footprints = json.loads(Path(footprints_path).read_text(encoding="utf-8"))
    replaces = json.loads((POC / "assets/landmarks/replaces.json").read_text(encoding="utf-8"))
    # #1551: the frame's buildings, each homed whole in one tile (data/tiles/*.json)
    rings = {b["id"]: b["ring"] for path in sorted((POC / "data/tiles").glob("*.json"))
             for b in json.loads(path.read_text(encoding="utf-8"))["buildings"]}
    out = {}
    for landmark, building_ids in replaces.items():
        footprint = model_footprint(footprints[landmark])
        for building_id in building_ids:
            for part in remainders(Polygon(rings[building_id]).buffer(0), footprint):
                ring = [[round(x, 2), round(z, 2)] for x, z in part.exterior.coords[:-1]]
                out.setdefault(landmark, []).append({"of": building_id, "ring": ring})
                print(f"{landmark}: {part.area:.0f} m² of building {building_id} left, {len(ring)} corners")
    (POC / "assets/landmarks/remainders.json").write_text(json.dumps(out, indent=1) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main(sys.argv[1])
