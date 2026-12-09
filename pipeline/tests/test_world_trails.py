"""#388: the paved track the Königsweg runs into (w56451841) reaches the committed world as a trail."""
import json
import math
from pathlib import Path

import anchors
import world_trails

ROOT = Path(__file__).parents[2]
PIPE = Path(__file__).parents[1]


def _world():   # the real committed world, copied: origin + roads + junctions
    return json.loads((ROOT / "data" / "world_hochrhein.json").read_text(encoding="utf-8"))


def test_anchors_list_the_koenigsweg_track():
    assert 56451841 in anchors.trail_ids(anchors.load(PIPE / "anchors.json"))


def test_trail_roads_are_the_clipped_track():
    roads, junctions = world_trails.trail_roads(_world(), PIPE / "koenigsweg_trail.osm", {"trails": ["w56451841"]})
    assert {r["id"] for r in roads} == {56451841}
    r = roads[0]
    assert r["trail"] is True and r["w"] == 3.0 and r["cls"] == "track"
    assert math.dist(r["pts"][0], [4609.8, 5582.0]) < 1.0          # starts at the Königsweg's end node
    assert max(p[1] for p in r["pts"]) <= 5592.2 + 0.1              # clipped at the world's south edge
    assert any(math.dist(j[:2], [4609.8, 5582.0]) < 1.0 for j in junctions)


def test_merge_adds_only_the_trail():
    w = _world()
    w["roads"] = [r for r in w["roads"] if r["id"] != 56451841]     # start from the world before the trail was merged
    n0 = len(w["roads"])
    roads, junctions = world_trails.trail_roads(w, PIPE / "koenigsweg_trail.osm", {"trails": ["w56451841"]})
    added = world_trails.merge(w, roads, junctions)
    assert added[0] == len(roads) >= 1 and len(w["roads"]) == n0 + added[0]
    assert sum(1 for r in w["roads"] if r["id"] == 545663868) == sum(1 for r in _world()["roads"] if r["id"] == 545663868)


def test_merge_is_idempotent(tmp_path):
    p = tmp_path / "w.json"; p.write_text((ROOT / "data" / "world_hochrhein.json").read_text(encoding="utf-8"), encoding="utf-8")
    args = ["--world", str(p), "--osm", str(PIPE / "koenigsweg_trail.osm"), "--anchors", str(PIPE / "anchors.json")]
    world_trails.main(args); once = p.read_bytes(); world_trails.main(args)
    assert p.read_bytes() == once
