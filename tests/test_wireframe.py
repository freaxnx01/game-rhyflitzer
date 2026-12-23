"""#2438: the wireframe view (Ctrl+G). Both profiles: light cuts the big meshes into tiles and drops their arrays after
upload, which three.js needs for the line index -- without the keeper in tiles.js the render call throws and the game
freezes. Slow (Playwright): run in the foreground."""
import pytest
from playwright.sync_api import sync_playwright

from conftest import start_ready
from test_world_fingerprint import needs_world

T = 300000
CHAPEL = (1775, -425, 3.14159)   # 30 m east of the Fridolinskapelle in Sisseln, looking west at it
ELSEWHERE = (300, 900, 0)        # kilometres away: tiles that no frame has drawn yet

GRAB = "() => window.__mm.tick(1 / 60, { grab: 'png' })"
# the mean difference per colour channel (0..255) between two canvas pictures
DIFF = """async ([a, b]) => {
  const px = async (src) => { const i = new Image(); i.src = src; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height;
    const g = c.getContext('2d'); g.drawImage(i, 0, 0); return g.getImageData(0, 0, c.width, c.height).data; };
  const p = await px(a), q = await px(b); let s = 0; for (let i = 0; i < p.length; i++) s += Math.abs(p[i] - q[i]); return s / (p.length * 0.75); }"""


def go(page, spot, ticks):
    page.evaluate("([x, z, th]) => window.__mm.place(x, z, th)", list(spot))
    page.evaluate("(n) => { for (let i = 0; i < n; i++) window.__mm.tick(1 / 60); }", ticks)


@needs_world
@pytest.mark.parametrize("gfx", ["light", "full"])
def test_wireframe_draws_lines_everywhere_and_off_restores_the_picture(server, gfx):
    with sync_playwright() as p:
        b = p.chromium.launch()
        page = b.new_context(viewport={"width": 1024, "height": 640}).new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(f"{server}/index.html?season=green&advent=0&gfx={gfx}")
        page.wait_for_selector("#startbtn", timeout=T)
        page.wait_for_function(start_ready(), timeout=T)
        page.click("#startbtn", timeout=180000)
        tiles = page.evaluate("() => window.__mm.tiles().tiles")
        page.evaluate("() => window.__mm.stepped(true)")
        go(page, CHAPEL, 120)                                   # the chase camera settles
        before = page.evaluate(GRAB)
        control = page.evaluate(GRAB)                           # what one frame of traffic and water changes by itself
        page.keyboard.press("Control+g")
        wired = page.evaluate(GRAB)
        on = page.evaluate("() => window.__mm.wire()")
        page.keyboard.press("Control+g")
        after = page.evaluate(GRAB)
        off = page.evaluate("() => window.__mm.wire()")
        noise, changed, restored = (page.evaluate(DIFF, [before, x]) for x in (control, wired, after))
        page.evaluate("() => window.__mm.setWire(true)")
        go(page, ELSEWHERE, 5)
        far = page.evaluate("() => window.__mm.wire()")
        page.evaluate("() => window.__mm.setWire(false)")
        go(page, ELSEWHERE, 5)                                  # tiles first drawn as a wireframe now draw normally
        go(page, CHAPEL, 5)                                     # and so do the ones whose arrays were brought back
        b.close()
    assert errors == []
    assert (tiles > 0) == (gfx == "light"), tiles               # light really runs the tiled path
    assert on["on"] and on["lines"] > 10000, on
    assert far["lines"] > 1000, far
    assert off == {"on": False, "lines": 0}
    assert changed > 15, changed
    assert restored < max(3 * noise, 2), (noise, restored)
