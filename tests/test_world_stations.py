"""#1619: a generated world's railway stations draw -- platform slab, canopy on posts, the blue name board.
Slow (Playwright): run in the foreground. Reuses the generated-world fixture of test_world.py (the Ehrendingen data)."""
import json

from playwright.sync_api import sync_playwright

from test_analytics import boot
from test_world import make_world, needs_ehr

WID = "001122334455"


@needs_ehr
def test_station_platform_canopy_and_board(server, world_host):
    url, root = world_host
    d = make_world(root, WID)
    w = json.loads((d / "world.json").read_text("utf-8"))
    x, z = w["roads"][0]["pts"][0]
    w["stations"] = [{"n": "Testhalt", "x": x, "z": z,
                      "platforms": [[[x - 30, z], [x + 30, z], [x + 30, z + 4], [x - 30, z + 4]]],
                      "roofs": [{"ring": [[x - 10, z], [x + 10, z], [x + 10, z + 6], [x - 10, z + 6]],
                                 "rect": [x, z + 3, 20.0, 6.0, 0.0]}],
                      "board": {"x": x, "z": z + 2, "rot": 0.0, "w": 9.0, "off": 0.0}}]
    (d / "world.json").write_text(json.dumps(w), "utf-8")
    with sync_playwright() as p:
        b, page, errors = boot(p, server, f"?worldhost={url}&world={WID}")
        counts = page.evaluate("() => window.__mm.counts.stations")
        signs = page.evaluate("() => window.__mm.stationSigns()")
        b.close()
    assert not errors
    assert counts == {"platforms": 1, "roofs": 1, "boards": 1}
    assert [s["t"] for s in signs] == ["Testhalt"]
