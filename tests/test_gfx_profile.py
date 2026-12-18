"""#2146 part B: the light/full graphics profile -- a ?gfx= override, the crash-loop guard, the Settings switch and
the iOS / low-memory device default. Hand-traced layout like tests/test_settings.py: fast and deterministic.
Slow (Playwright): run in the foreground."""
from playwright.sync_api import sync_playwright

from conftest import start_ready

ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
READY = start_ready()
T = 240000
IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1"


def boot(p, server, query="", user_agent=None, viewport=(1280, 720)):
    b = p.chromium.launch(args=ARGS)
    ctx_args = {"viewport": {"width": viewport[0], "height": viewport[1]}, "locale": "en-US"}
    if user_agent:
        ctx_args["user_agent"] = user_agent
    ctx = b.new_context(**ctx_args)
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.route("**/data/terrain_*.mmh", lambda r: r.fulfill(status=404, body=""))
    page.route("**/data/world_hochrhein.json", lambda r: r.fulfill(status=404, body=""))
    page.goto(f"{server}/index.html{query}")
    page.wait_for_function(READY, timeout=T)
    return b, page, errors


def test_query_light_and_full(server):
    with sync_playwright() as p:
        b, page, errors = boot(p, server, query="?gfx=light")
        page.wait_for_function("() => window.__mm.gfx().loading === null", timeout=10000)
        light = page.evaluate("() => window.__mm.gfx()")
        light_sun = page.evaluate("() => window.__mm.sunlight()")
        light_fog = page.evaluate("() => window.__mm.cave()")
        b.close()
    assert light["profile"] == "light" and light["reason"] == "query", light
    assert light["fitN"] == 2 and light["fieldRefine"] is False and light["shadowMap"] == 1024 and light["pixelRatio"] == 1, light
    assert light["loading"] is None, light   # #2146: cleared once driveable
    # #2203: no shadow map, a 0.6x view (fog/forest cull scaled down) in the light profile
    assert light["shadows"] is False and light["view"] == 0.6 and light["treeKeep"] == 0.5 and light["propKeep"] == 0.5 and light["treeCull"] == 1000, light
    assert light_sun["shadows"] is False, light_sun
    assert light_fog["fogNear"] == 192 and light_fog["fogFar"] == 840, light_fog   # the default style ('original') is linear fog 320..1400 scaled by 0.6

    with sync_playwright() as p:
        b, page, errors = boot(p, server, query="?gfx=full")
        full = page.evaluate("() => window.__mm.gfx()")
        full_sun = page.evaluate("() => window.__mm.sunlight()")
        full_fog = page.evaluate("() => window.__mm.cave()")
        b.close()
    assert full["profile"] == "full" and full["reason"] == "query", full
    assert full["fitN"] == 4 and full["fieldRefine"] is True and full["shadowMap"] == 2048, full
    assert full["shadows"] is True and full["view"] == 1 and full["treeKeep"] == 1 and full["propKeep"] == 1 and full["treeCull"] == float("inf"), full
    assert full_sun["shadows"] is True, full_sun
    assert full_fog["fogNear"] == 320 and full_fog["fogFar"] == 1400, full_fog
    assert errors == []


def test_light_fog_scaled_in_smooth_style(server):
    """#2203: the smooth style's exp2 fog density scales the same way as the original style's linear fog (0.00095 -> 0.00158)."""
    with sync_playwright() as p:
        b, page, errors = boot(p, server, query="?gfx=light")
        page.wait_for_function("() => window.__mm.gfx().loading === null", timeout=10000)
        page.evaluate("() => window.__mm.setStyle('smooth')")
        density = page.evaluate("() => window.__mm.cave().fogDensity")
        b.close()
    assert abs(density - 0.00158) < 1e-5, density
    assert errors == []


def test_light_fog_scaled_in_smooth_style(server):
    """#2203: the smooth style's exp2 fog density scales the same way as the original style's linear fog."""
    with sync_playwright() as p:
        b, page, errors = boot(p, server, query="?gfx=light")
        page.wait_for_function("() => window.__mm.gfx().loading === null", timeout=10000)
        page.evaluate("() => window.__mm.setStyle('smooth')")
        density = page.evaluate("() => window.__mm.cave().fogDensity")
        b.close()
    assert abs(density - 0.00158) < 1e-5, density
    assert errors == []


def test_flag_left_loads_light_with_hint(server):
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
        # #2161: the flag's value is this tab's own token (sessionStorage mm.gfxTab), not a plain '1' -- writing the
        # tab's own token back simulates *this* tab's previous load never clearing it, same as a real crash would
        page.evaluate("() => localStorage.setItem('mm.worldLoading', sessionStorage.getItem('mm.gfxTab'))")
        page.reload()
        page.wait_for_function(READY, timeout=T)
        state = page.evaluate("() => ({ gfx: window.__mm.gfx(), stored: localStorage.getItem('mm.gfx'), toast: document.getElementById('toast').textContent })")
        b.close()
    assert state["gfx"]["reason"] == "crash" and state["gfx"]["profile"] == "light", state
    assert state["stored"] == "light", state      # #A10: sticky -- the crash flips the stored choice too
    assert "did not finish" in state["toast"], state
    assert errors == []


def test_settings_switch_and_reload(server):
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
        page.click("#settingsbtn")
        before = page.evaluate("() => ({ value: document.getElementById('setgfx').value, reloadHidden: document.getElementById('setgfxreload').hidden })")
        page.select_option("#setgfx", "light")
        after = page.evaluate("() => ({ stored: localStorage.getItem('mm.gfx'), reloadHidden: document.getElementById('setgfxreload').hidden })")
        page.click("#setgfxreload")
        page.wait_for_function(READY, timeout=T)
        reloaded = page.evaluate("() => window.__mm.gfx()")
        b.close()
    assert before["value"] == "full" and before["reloadHidden"] is True, before   # a fresh profile starts full on a desktop browser
    assert after["stored"] == "light" and after["reloadHidden"] is False, after
    assert reloaded["profile"] == "light" and reloaded["reason"] == "choice", reloaded
    assert errors == []


def test_iphone_starts_light(server):
    with sync_playwright() as p:
        b, page, errors = boot(p, server, user_agent=IPHONE, viewport=(390, 844))
        gfx = page.evaluate("() => window.__mm.gfx()")
        b.close()
    assert gfx["profile"] == "light" and gfx["reason"] == "device", gfx
    assert errors == []
