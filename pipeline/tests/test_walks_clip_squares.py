"""#2680: where an AV sidewalk / traffic island polygon (#1634) overlaps a square (#1719), the square wins -- the walk
piece is cut by the square's ring (holes respected) and slivers under 0.5 m2 are dropped."""
import json

import walks_clip_squares as W


def box(x0, z0, x1, z1):
    return [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]


def walk(id, ring, holes=()):
    return {"id": id, "kind": "trottoir", "ring": ring, "holes": list(holes)}


def square(ring, holes=()):
    return {"id": "s", "ways": [], "tone": "slabs", "ring": ring, "holes": list(holes)}


def area(w):
    import shapely
    return shapely.Polygon(w["ring"], w["holes"]).area


def test_clip_walks_walkCrossingASquare_isCutAtTheSquaresEdge():
    out = W.clip_walks([walk("a", box(0, 0, 20, 4))], [square(box(10, -5, 30, 10))])
    assert len(out) == 1
    xs = [p[0] for p in out[0]["ring"]]
    assert max(xs) == 10 and min(xs) == 0
    assert abs(area(out[0]) - 40) < 1e-6


def test_clip_walks_walkWhollyInsideASquare_isDropped():
    assert W.clip_walks([walk("a", box(2, 2, 6, 4))], [square(box(0, 0, 10, 10))]) == []


def test_clip_walks_walkOutsideEverySquare_isUntouched():
    original = walk("a", box(0, 0, 20, 4))
    assert W.clip_walks([original], [square(box(50, 50, 60, 60))]) == [original]


def test_clip_walks_squareHole_leavesTheWalkInsideTheHole():
    sq = square(box(0, 0, 10, 10), [box(4, 4, 6, 6)])
    out = W.clip_walks([walk("a", box(3, 3, 7, 7))], [sq])
    assert len(out) == 1
    assert abs(area(out[0]) - 4) < 1e-6   # the 2x2 hole


def test_clip_walks_walkSplitBySquare_becomesOneRecordPerPart():
    out = W.clip_walks([walk("a", box(0, 0, 30, 4))], [square(box(10, -1, 20, 5))])
    assert sorted(w["id"] for w in out) == ["a.0", "a.1"]


def test_clip_walks_sliverUnderHalfASquareMetre_isDropped():
    assert W.clip_walks([walk("a", box(0, 0, 10, 4))], [square(box(0, -1, 10, 3.96))]) == []   # 0.04 x 10 = 0.4 m2


def test_clip_walks_remainderOverHalfASquareMetre_stays():
    assert len(W.clip_walks([walk("a", box(0, 0, 10, 4))], [square(box(0, -1, 10, 3.9))])) == 1   # 1 m2


def test_clip_walks_walkHole_staysAHole():
    out = W.clip_walks([walk("a", box(0, 0, 10, 10), [box(4, 4, 6, 6)])], [square(box(8, -1, 12, 11))])
    assert len(out) == 1 and len(out[0]["holes"]) == 1
    assert abs(area(out[0]) - (80 - 4)) < 1e-6


def test_patch_tiles_clipsEachTileAndIsIdempotent(tmp_path):
    tile = {"box": {"x0": 0, "x1": 30, "z0": 0, "z1": 30}, "walks": [walk("a", box(0, 0, 20, 4))],
            "squares": [square(box(10, -5, 30, 10))]}
    (tmp_path / "0_0.json").write_text(json.dumps(tile))
    (tmp_path / "1_0.json").write_text(json.dumps({"box": {"x0": 30, "x1": 60, "z0": 0, "z1": 30}}))
    first = W.patch_tiles(tmp_path)
    again = W.patch_tiles(tmp_path)
    assert first["walks"] == again["walks"] == 1
    walks = json.loads((tmp_path / "0_0.json").read_text())["walks"]
    assert len(walks) == 1 and abs(area(walks[0]) - 40) < 1e-6


def test_committedTiles_walksOverlapSquaresUnderOnePercent():
    import shapely
    from pathlib import Path
    tiles = Path(__file__).resolve().parents[2] / "poc" / "webgpu-zuerich" / "data" / "tiles"
    overlap = area_of_squares = 0.0
    for file in tiles.glob("*.json"):
        tile = json.loads(file.read_text())
        if not tile.get("squares"):
            continue
        covered = shapely.union_all([_poly(s) for s in tile["squares"]])
        area_of_squares += covered.area
        overlap += sum(_poly(w).intersection(covered).area for w in tile.get("walks", []))
    assert area_of_squares > 0 and overlap / area_of_squares < 0.01


def _poly(record):
    import shapely
    return shapely.make_valid(shapely.Polygon(record["ring"], record["holes"]))
