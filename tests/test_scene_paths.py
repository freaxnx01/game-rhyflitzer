"""#536: every YouTube scene waypoint stays at least 1 m above the ground it flies over.
Real terrain (the clearance is measured against the measured ground) and the real layout; the campath
browser test's hand layout is not enough here -- the Holzbrücke deck and the hideout cut are in the game.
Slow (Playwright): run in the foreground."""

import json
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import shots  # noqa: E402

MANIFEST = ROOT / "marketing/youtube/scenes.json"


def scene_paths():
    """(id, waypoints) per scene, manifest order -- the paths are rhyflitzer-campath files."""
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    for scene in manifest["scenes"]:
        points = json.loads((MANIFEST.parent / scene["path"]).read_text(encoding="utf-8"))["points"]
        yield scene["id"], points


def test_every_scene_waypoint_is_above_the_ground(server):
    with sync_playwright() as p:
        b = p.chromium.launch(args=shots.ARGS)
        page = b.new_page(viewport={"width": 480, "height": 270})
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(f"{server}/index.html?region=hochrhein")
        page.wait_for_function(shots.READY, timeout=shots.T)
        page.click("#cruisebtn", timeout=shots.T)
        page.wait_for_function(shots.LOADED, arg=True, timeout=shots.T)
        failures = []
        for sid, points in scene_paths():
            for i, w in enumerate(points):
                g = page.evaluate("([x, z, y]) => __mm.ground(x, z, y)", [w["x"], w["z"], w["y"]])
                if w["y"] - g < 1.0:
                    failures.append(f"{sid} point {i}: {w['y'] - g:.2f} m")
        b.close()
    assert errors == []
    assert failures == [], "\n".join(failures)
