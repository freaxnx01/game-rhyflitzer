"""#2563: residential blocks and houses in a generated world. Slow (Playwright): run in the foreground, GPU browser only.
Reuses the generated-world fixture of test_world.py (the Ehrendingen data) with the keys the pipeline writes since #2563."""
import json

from playwright.sync_api import sync_playwright

from test_analytics import boot
from test_world import make_world, needs_ehr

WID = "ccddeeff2563"
READY = "() => window.__mm && window.__mm.sim"


def two_blocks(root):
    """The two largest flat village buildings become 23 m residential blocks: one from 2007, one of unknown age."""
    path = make_world(root, WID) / "world.json"
    world = json.loads(path.read_text("utf-8"))
    flat = [b for b in world["buildings"] if b["roof"] == "flat" and b["palette"] != "industrial" and not b.get("fc") and not b.get("use")]
    new, old = sorted(flat, key=lambda b: -b["rect"][2] * b["rect"][3])[:2]
    for b in (new, old):
        b.update(h=23.0, rh=2.1, hsrc="dsm", flats=True)
    new["gy"] = 2007
    path.write_text(json.dumps(world), "utf-8")
    return new["id"], old["id"]


@needs_ehr
def test_generated_blocks_have_storeys_and_no_farm_photo(server, world_host):
    url, root = world_host
    new, old = two_blocks(root)
    with sync_playwright() as p:
        b, page, errors = boot(p, server, f"?worldhost={url}&world={WID}")
        page.wait_for_function(READY, timeout=240000)
        layouts = [page.evaluate("(id) => window.__mm.facadeLayout(id)", i) for i in (new, old)]
        roles = page.evaluate("() => window.__mm.roles()")
        maps = page.evaluate("() => window.__mm.roleMaps('modernWall')")
        facades = page.evaluate("() => window.__mm.facadeTypes()")
        b.close()
    assert not errors
    for layout in layouts:                          # hall cladding records no layout
        assert layout and max(e["floors"] for e in layout) >= 7
    assert "modernWall" in roles and maps == {"original": True, "smooth": True}
    assert facades["photo"] == 0 and "farm" not in facades["byType"] and facades["byType"]["house"] > 0
