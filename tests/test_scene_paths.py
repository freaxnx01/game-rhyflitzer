"""#536: the YouTube scene paths flown against the real terrain -- every waypoint stays at least a metre over the
ground it passes, so no scene video dips into the hill, the deck or the river bed. Needs the real world and terrain
(the heights are swisstopo's). Slow (Playwright): run in the foreground."""
import json
import sys
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import shots  # noqa: E402

MANIFEST = ROOT / "marketing" / "youtube" / "scenes.json"
WORLD = ROOT / "data" / "world_hochrhein.json"
MMH = ROOT / "data" / "terrain_hochrhein.mmh"
CLEARANCE_M = 1.0
needs_world = pytest.mark.skipif(not (WORLD.exists() and MMH.exists()), reason="run pipeline/osm.py build and terrain.py first")


def scene_waypoints():
    """(scene id, index, point) for every waypoint of every scene of the manifest."""
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    out = []
    for scene in manifest["scenes"]:
        path = json.loads((MANIFEST.parent / scene["path"]).read_text(encoding="utf-8"))
        out += [(scene["id"], i, point) for i, point in enumerate(path["points"])]
    return out


@needs_world
def test_every_scene_waypoint_is_above_the_ground(server):
    waypoints = scene_waypoints()
    with sync_playwright() as p:
        browser = p.chromium.launch(args=shots.ARGS)
        try:
            page = browser.new_page(viewport={"width": 480, "height": 270})
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(f"{server}/index.html?region=hochrhein")
            page.wait_for_function(shots.READY, timeout=shots.T)
            page.click("#cruisebtn", timeout=shots.T)
            page.wait_for_function(shots.LOADED, arg=True, timeout=shots.T)
            grounds = page.evaluate("(ps) => ps.map(([x, z, y]) => __mm.ground(x, z, y))",
                                    [[w[2]["x"], w[2]["z"], w[2]["y"]] for w in waypoints])
        finally:
            browser.close()
    too_low = [f"{sid} point {i}: {point['y'] - ground:.2f} m"
               for (sid, i, point), ground in zip(waypoints, grounds) if point["y"] - ground < CLEARANCE_M]
    assert not too_low, f"waypoints less than {CLEARANCE_M} m over the ground: {too_low}"
    assert not errors, errors
