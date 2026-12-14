"""#1340: the region editor's "My house" card on the done card -- pick a building on the map, give it facade / shutter /
frame / garage-door colours, optionally with the photo eyedropper (the photo never leaves the device). The colours ride
in the Drive and Share links as my=; nothing about the house goes to Umami or the build service.
Slow (Playwright): run in the foreground, frame-light (no WebGL)."""
import io
import json
import re
from pathlib import Path

from playwright.sync_api import sync_playwright

from test_editor import Api, FILES, ID, job, open_page, umami

ROOT = Path(__file__).parents[1]
# two square 12 m buildings around the frame centre, in game coordinates (x east, z south, origin at the centre)
WORLD = json.dumps({
    "format": "MMW1",
    "origin": {"E": 2668000, "N": 1260750, "crs": "EPSG:2056"},
    "buildings": [
        {"id": 101, "h": 6.0, "roof": "gable", "rect": [0, 0, 12, 12, 0],
         "ring": [[-6, -6], [6, -6], [6, 6], [-6, 6]], "st": "Dorfweg", "addr": "3", "fc": "#ccbbaa"},
        {"id": 102, "h": 6.0, "roof": "gable", "rect": [24, 0, 12, 12, 0],
         "ring": [[18, -6], [30, -6], [30, 6], [18, 6]], "st": "Dorfweg", "addr": "5"},
    ],
}).encode("utf-8")


class HouseApi(Api):
    """The build API stub with a world.json that has buildings to pick."""
    def __init__(self, *args, files=None, **kw):
        super().__init__(*args, **kw)
        self.files = {**FILES, **(files or {})}

    def route(self, r):
        name = r.request.url.rsplit("/", 1)[1]
        if f"/worlds/{ID}/" in r.request.url and name in self.files:
            return r.fulfill(status=200, headers={"Access-Control-Allow-Origin": "*"}, content_type="application/octet-stream", body=self.files[name])
        return super().route(r)


def reach_done(page, api):
    page.click("#buildbtn")
    page.wait_for_function("() => window.__ed.state() === 'done'", timeout=30000)


def pick(page, bid):
    page.click("#mhload")
    page.wait_for_function(f"() => window.__ed.mhPoint && window.__ed.mhPoint({bid})", timeout=20000)
    pt = page.evaluate(f"() => window.__ed.mhPoint({bid})")
    page.mouse.click(pt["x"], pt["y"])
    page.wait_for_function(f"() => window.__ed.myHouse() && window.__ed.myHouse().id === '{bid}'", timeout=10000)


def test_pick_house_and_colours_go_into_the_links(server):
    api = HouseApi(post=(200, job("ready", "done")), files={"world.json": WORLD})
    with sync_playwright() as p:
        b, page, errs = open_page(p, server, api)
        reach_done(page, api)
        pick(page, 101)
        assert page.locator("#mh-facade").input_value() == "#ccbbaa"   # the facade input starts at the building's own colour
        page.locator("#mh-facade-on").check()
        page.evaluate("() => { const el = document.getElementById('mh-shutters'); el.value = '#5a6b4a'; }")
        page.locator("#mh-shutters-on").check()
        share = page.locator("#sharein").input_value()
        drive = page.locator("#drivebtn").get_attribute("href")
        page.click("#mhclear")
        cleared_share = page.locator("#sharein").input_value()
        cleared_drive = page.locator("#drivebtn").get_attribute("href")
        b.close()
    assert errs == []
    assert "my=101.ccbbaa.5a6b4a.-.-" in share and "my=101.ccbbaa.5a6b4a.-.-" in drive
    assert "my=" not in cleared_share and "my=" not in cleared_drive


def test_photo_eyedropper_sets_the_active_colour_and_stays_local(server):
    from PIL import Image
    buf = io.BytesIO()
    Image.new("RGB", (2000, 1000), "#336699").save(buf, "PNG")
    api = HouseApi(post=(200, job("ready", "done")), files={"world.json": WORLD})
    with sync_playwright() as p:
        b, page, errs = open_page(p, server, api)
        bodies = []
        page.on("request", lambda r: bodies.append((r.method, r.url, r.post_data_buffer)))
        reach_done(page, api)
        pick(page, 101)
        page.set_input_files("#mhphoto", files=[{"name": "haus.png", "mimeType": "image/png", "buffer": buf.getvalue()}])
        page.wait_for_function("() => document.getElementById('mhcanvas').width > 0", timeout=10000)
        width = page.evaluate("() => document.getElementById('mhcanvas').width")
        page.focus("#mh-frames")
        page.locator("#mhcanvas").click()   # scrolls the canvas into view, clicks its centre
        frames = page.locator("#mh-frames").input_value()
        ticked = page.locator("#mh-frames-on").is_checked()
        calls = str(umami(page))
        b.close()
    assert errs == []
    assert width <= 480   # a phone photo is scaled down before anything touches it
    assert frames == "#336699" and ticked
    with_bodies = [(m, u) for m, u, body in bodies if body]
    assert all(u.endswith("/api/jobs") and m == "POST" for m, u in with_bodies)   # only the build POST carries a body
    assert "101" not in calls and "336699" not in calls   # neither the building id nor the colour reaches Umami


def test_world_without_buildings_says_so(server):
    with sync_playwright() as p:
        b, page, errs = open_page(p, server, Api(post=(200, job("ready", "done"))))   # world.json is {"format": "MMW1"}
        reach_done(page, None)
        page.click("#mhload")
        page.wait_for_function("() => document.querySelector('#mhmsg').textContent === 'This world has no buildings to pick.'", timeout=20000)
        assert page.locator("#mhmsg").text_content() == "This world has no buildings to pick."
        b.close()
    assert errs == []


def test_de_strings_are_there(server):
    """en/de strings for every new editor text (the parity test checks the tables; here the page shows German)."""
    src = (ROOT / "editor" / "strings.js").read_text(encoding="utf-8")
    for key in ["myHouse", "myHouseHint", "myHousePick", "myHouseClick", "myHouseSelected", "myHouseNone",
                "mhFacade", "mhShutters", "mhFrames", "mhGarage", "mhPhoto", "mhClear"]:
        assert re.search(rf"\b{key}:", src), key
    with sync_playwright() as p:
        b, page, errs = open_page(p, server, HouseApi(post=(200, job("ready", "done")), files={"world.json": WORLD}), lang="de")
        reach_done(page, None)
        btn = page.locator("#mhload").text_content()
        b.close()
    assert errs == [] and btn == "Mein Haus wählen"
