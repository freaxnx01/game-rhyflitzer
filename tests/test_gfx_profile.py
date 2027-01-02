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


# a kill leaves the tab's token behind; the game's own pagehide clears it, so this later listener puts it back
KILL = """() => { const t = sessionStorage.getItem('mm.gfxTab');
  addEventListener('pagehide', () => localStorage.setItem('mm.worldLoading', t)); }"""
STATE = """() => ({ gfx: window.__mm.gfx(), stored: localStorage.getItem('mm.gfx'), crash: localStorage.getItem('mm.gfxCrash'),
  toast: document.getElementById('toast').textContent })"""


def reload_ready(page):
    page.reload()
    page.wait_for_function(READY, timeout=T)
    page.wait_for_function("() => window.__mm.gfx().loading === null", timeout=10000)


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


def test_flag_left_loads_light_once_with_hint(server):
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
        page.wait_for_function("() => window.__mm.gfx().loading === null", timeout=10000)
        page.evaluate(KILL)
        reload_ready(page)
        crashed = page.evaluate(STATE)
        reload_ready(page)                          # the light run was clean: the default again
        after = page.evaluate(STATE)
        b.close()
    assert crashed["gfx"]["reason"] == "crash" and crashed["gfx"]["profile"] == "light", crashed
    assert crashed["stored"] is None and crashed["crash"] == "light", crashed      # #2748: never the player's key
    assert "did not finish" in crashed["toast"], crashed
    assert after["gfx"]["reason"] == "default" and after["gfx"]["profile"] == "full", after
    assert after["stored"] is None and after["crash"] == "retry", after
    assert "did not finish" not in after["toast"], after
    assert errors == []


def test_reload_during_the_load_is_no_crash(server):
    with sync_playwright() as p:
        b = p.chromium.launch(args=ARGS)
        page = b.new_context(viewport={"width": 1280, "height": 720}, locale="en-US").new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.route("**/data/terrain_*.mmh", lambda r: r.fulfill(status=404, body=""))
        page.route("**/data/world_hochrhein.json", lambda r: r.fulfill(status=404, body=""))
        held = []                                   # the build awaits this texture, so the load cannot finish
        page.route("**/textures/asphalt_sisseln.jpg", lambda r: held.append(r))
        page.goto(f"{server}/index.html", wait_until="commit")
        page.wait_for_function("""() => localStorage.getItem('mm.worldLoading') !== null
          && localStorage.getItem('mm.worldLoading') === sessionStorage.getItem('mm.gfxTab')""", timeout=T)
        page.unroute("**/textures/asphalt_sisseln.jpg")
        page.reload()
        page.wait_for_function(READY, timeout=T)
        state = page.evaluate(STATE)
        b.close()
    assert state["gfx"]["profile"] == "full" and state["gfx"]["reason"] == "default", state
    assert state["stored"] is None and state["crash"] is None, state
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


def test_full_can_be_picked_again_after_a_crash(server):
    """#2748: with a stored 'full' the select used to show full while light ran, so picking full changed nothing."""
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
        page.wait_for_function("() => window.__mm.gfx().loading === null", timeout=10000)
        page.evaluate("() => localStorage.setItem('mm.gfx', 'full')")
        page.evaluate(KILL)
        reload_ready(page)
        page.click("#settingsbtn")
        row = "() => ({ value: document.getElementById('setgfx').value, cap: document.getElementById('setgfxcap').textContent, reloadHidden: document.getElementById('setgfxreload').hidden, crash: localStorage.getItem('mm.gfxCrash') })"
        before = page.evaluate(row)
        page.select_option("#setgfx", "full")
        after = page.evaluate(row)
        page.click("#setgfxreload")
        page.wait_for_function(READY, timeout=T)
        reloaded = page.evaluate("() => window.__mm.gfx()")
        b.close()
    assert before["value"] == "light" and before["reloadHidden"] is True and before["crash"] == "light", before
    assert "stopped unexpectedly" in before["cap"], before
    assert after["value"] == "full" and after["reloadHidden"] is False and after["crash"] is None, after
    assert "stopped unexpectedly" not in after["cap"], after
    assert reloaded["profile"] == "full" and reloaded["reason"] == "choice", reloaded
    assert errors == []
