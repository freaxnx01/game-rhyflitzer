"""#1340: the "My house" block on the region editor's done card -- pick a building on the map, give it colours, take one
from a photo. Slow (Playwright): run in the foreground. The colours only ever reach the links, never the build service."""
import json
import struct
import zlib

import pytest
from playwright.sync_api import sync_playwright

import test_editor
from test_editor import ID, Api, job, open_page, umami

# two 12 m squares around the centre of the EHR frame (2668000 / 1260750); world coordinates are x = E - origin.E, z = origin.N - N
ORIGIN = {"lat": 47.4948, "lon": 8.3419, "E": 2668000, "N": 1260750, "crs": "EPSG:2056"}
SQUARE = [[-6, -6], [6, -6], [6, 6], [-6, 6]]
WORLD = {"format": "MMW1", "origin": ORIGIN, "buildings": [
    {"id": 101, "h": 6, "roof": "gable", "rect": [0, 0, 12, 12, 0], "ring": SQUARE, "fc": "#ccbbaa", "st": "Dorfweg", "addr": "3"},
    {"id": 102, "h": 6, "roof": "gable", "rect": [30, 0, 12, 12, 0], "ring": [[x + 30, z] for x, z in SQUARE]}]}


@pytest.fixture
def world_file(monkeypatch):
    """The Api stub serves test_editor.FILES; give world.json real buildings for this test only."""
    def use(world):
        monkeypatch.setitem(test_editor.FILES, "world.json", json.dumps(world).encode())
    return use


def png(width, height, rgb):
    """A solid-colour PNG, built here so the eyedropper gets a real image file (no fixture on disk)."""
    raw = b"".join(b"\0" + bytes(rgb) * width for _ in range(height))

    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))

    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b""))


def to_done(p, server, api=None):
    b, page, errs = open_page(p, server, api or Api(post=(200, job("ready", "done"))))
    page.click("#buildbtn")
    page.wait_for_function("() => window.__ed.state() === 'done'", timeout=20000)
    return b, page, errs


def pick(page, osm_id):
    """A real click on the building's polygon, at the map pixel of its centre."""
    x, y = page.evaluate("""(id) => { const l = window.__ed.mhLayer(id), c = l.getBounds().getCenter();
      const p = window.__ed.map.latLngToContainerPoint(c), r = document.getElementById('map').getBoundingClientRect();
      return [r.left + p.x, r.top + p.y]; }""", str(osm_id))
    page.mouse.click(x, y)
    page.wait_for_function(f"() => window.__ed.myHouse() && window.__ed.myHouse().id === '{osm_id}'", timeout=10000)


def links(page):
    return page.evaluate("() => ({ share: document.querySelector('#sharein').value, drive: document.querySelector('#drivebtn').getAttribute('href') })")


def test_pick_house_and_colours_go_into_the_links(server, world_file):
    world_file(WORLD)
    with sync_playwright() as p:
        b, page, errs = to_done(p, server)
        page.set_default_timeout(10000)
        page.click("#mhload")
        page.wait_for_function("() => window.__ed.mhCount() === 2", timeout=20000)
        pick(page, 101)
        name = page.locator("#mhname").inner_text()
        start = page.input_value("#mh-facade")   # the OSM building:colour seeds the facade field (#1316)
        page.check("#mh-facade-on")
        page.fill("#mh-shutters", "#5a6b4a"); page.check("#mh-shutters-on")
        page.wait_for_function("() => document.querySelector('#sharein').value.includes('my=')")
        with_colours = links(page)
        page.click("#mhclear")
        page.wait_for_function("() => !document.querySelector('#sharein').value.includes('my=')")
        cleared = links(page)
        tracked = str(umami(page))
        b.close()
    assert errs == []
    assert name == "Dorfweg 3" and start == "#ccbbaa"
    assert with_colours["share"] == f"https://rhyflitzer.ch/?world={ID}&my=101.ccbbaa.5a6b4a.-.-"
    assert with_colours["drive"] == f"../?world={ID}&my=101.ccbbaa.5a6b4a.-.-"
    assert cleared == {"share": f"https://rhyflitzer.ch/?world={ID}", "drive": f"../?world={ID}"}
    assert "101" not in tracked and "ccbbaa" not in tracked   # #1094: no house id and no colour to Umami


def test_photo_eyedropper_sets_the_active_colour_and_stays_local(server, world_file):
    world_file(WORLD)
    bodies = []
    with sync_playwright() as p:
        b, page, errs = to_done(p, server)
        page.set_default_timeout(10000)
        page.on("request", lambda r: bodies.append(r.url) if r.post_data else None)   # attached after the build POST
        page.click("#mhload")
        page.wait_for_function("() => window.__ed.mhCount() === 2", timeout=20000)
        pick(page, 101)
        page.set_input_files("#mhphoto", files=[{"name": "haus.png", "mimeType": "image/png", "buffer": png(2000, 1000, (0x33, 0x66, 0x99))}])
        page.wait_for_function("() => !document.querySelector('#mhcanvas').hidden")
        size = page.evaluate("() => { const c = document.querySelector('#mhcanvas'); return [c.width, c.height]; }")
        page.focus("#mh-frames")
        page.click("#mhcanvas")
        page.wait_for_function("() => document.querySelector('#mh-frames').value === '#336699'")
        got = page.evaluate("() => ({ frames: document.querySelector('#mh-frames').value, on: document.querySelector('#mh-frames-on').checked,"
                            " facade: document.querySelector('#mh-facade').value })")
        share = page.input_value("#sharein")
        tracked = str(umami(page))
        b.close()
    assert errs == []
    assert size == [480, 240]   # a 12 MP phone photo is scaled down before it is drawn, so the page stays responsive
    assert got == {"frames": "#336699", "on": True, "facade": "#ccbbaa"}   # only the focused row takes the colour
    assert share == f"https://rhyflitzer.ch/?world={ID}&my=101.-.-.336699.-"
    assert "336699" not in tracked
    assert bodies == []   # nothing was posted anywhere after the house was picked: the photo never left the device


def test_world_without_buildings_says_so(server):
    with sync_playwright() as p:
        b, page, errs = to_done(p, server)   # the default stub world.json is {"format": "MMW1"}
        page.set_default_timeout(10000)
        page.click("#mhload")
        page.wait_for_function("() => !document.querySelector('#mhmsg').hidden")
        msg = page.locator("#mhmsg").inner_text()
        house = page.evaluate("() => window.__ed.myHouse()")
        b.close()
    assert errs == [] and msg == "This world has no buildings to pick." and house is None


def test_my_house_texts_are_german_too(server, world_file):
    world_file(WORLD)
    with sync_playwright() as p:
        b, page, errs = open_page(p, server, Api(post=(200, job("ready", "done"))), lang="de")
        page.click("#buildbtn")
        page.wait_for_function("() => window.__ed.state() === 'done'", timeout=20000)
        got = page.evaluate("() => [document.querySelector('#myhouse h3').textContent, document.querySelector('#mhload').textContent,"
                            " document.querySelector('[data-i18n=\"mhGarage\"]').textContent]")
        b.close()
    assert errs == [] and got == ["Mein Haus", "Mein Haus wählen", "Garagentor"]
