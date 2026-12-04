"""#1313: address jump targets from the editor (?jt=) are listed by name in the game's J search of a generated world.
Slow (Playwright): run in the foreground. Reuses the generated-world fixture of test_world.py (the Ehrendingen data)."""
from urllib.parse import quote

from playwright.sync_api import sync_playwright

from test_analytics import boot, calls
from test_world import make_world, needs_ehr

WID = "bbccddeeff00"
TARGET = "Au 17"   # an addressed Ehrendingen house on a named road (data/world_ehrendingen.json)
JT = quote(f"{TARGET}|Nirgendwo 9", safe="")


@needs_ehr
def test_jt_target_is_listed_in_J_and_missing_is_toasted(server, world_host):
    url, root = world_host
    make_world(root, WID, name="Testdorf")
    with sync_playwright() as p:
        b, page, errors = boot(p, server, f"?worldhost={url}&world={WID}&jt={JT}")
        page.click("#startbtn", timeout=180000)   # J only opens with the start overlay hidden
        page.keyboard.press("KeyJ")
        page.wait_for_function("() => !document.querySelector('#jump').hidden", timeout=10000)
        listed = page.locator("#jumplist").inner_text()
        toast = page.locator("#toast").inner_text()
        page.fill("#jumpq", "au 17"); page.keyboard.press("Enter")
        page.wait_for_function("() => document.querySelector('#jump').hidden", timeout=10000)
        jumps = [c["data"] for c in calls(page) if c.get("name") == "jump"]
        everything = str(calls(page)); b.close()
    assert not errors
    assert TARGET in listed and "Nirgendwo" not in listed
    assert "1" in toast
    assert jumps == [{"target": "address"}] and "Au 17" not in everything and "Nirgendwo" not in everything


@needs_ehr
def test_without_jt_the_stored_targets_of_the_world_are_used(server, world_host):
    url, root = world_host
    make_world(root, WID, name="Testdorf")
    with sync_playwright() as p:
        b, page, errors = boot(p, server, f"?worldhost={url}&world={WID}")
        page.evaluate(f"() => localStorage.setItem('mm.jt.{WID}', {TARGET!r})")
        page.reload(); page.wait_for_function("() => window.__mm && window.__mm.sim", timeout=240000)
        page.click("#startbtn", timeout=180000)   # J only opens with the start overlay hidden
        page.keyboard.press("KeyJ")
        page.wait_for_function("() => !document.querySelector('#jump').hidden", timeout=10000)
        listed = page.locator("#jumplist").inner_text(); b.close()
    assert not errors and TARGET in listed
