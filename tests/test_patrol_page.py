"""The patrol's night page and preview image (tools/nightly-patrol/patrol_page.py)."""
import hashlib
import importlib.util
import re
import socket
import sys
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from datetime import date, timedelta
from io import BytesIO
from pathlib import Path

import pytest
from PIL import Image
from playwright.sync_api import sync_playwright

import conftest
import gpu_browser

SPEC = importlib.util.spec_from_file_location(
    "patrol_page", Path(__file__).resolve().parents[1] / "tools/nightly-patrol/patrol_page.py")
pg = importlib.util.module_from_spec(SPEC)
sys.modules[SPEC.name] = pg     # dataclass looks its module up
SPEC.loader.exec_module(pg)

ROOT = Path(__file__).resolve().parents[1]
DAY = date(2026, 12, 30)
PIECES = [(0.0, 0.0, 10.0, 0.0), (10.0, 0.0, 20.0, 0.0), (20.0, 0.0, 30.0, 0.0), (500.0, 500.0, 510.0, 500.0)]
COV = {"tonight": {0, 1}, "earlier": {2}, "driven_km": 16.0, "total_km": 959.0}


def record(fp, png="shot.png", status="open", text="Auto im Wasser", kind="water", x=5.0, z=0.0, value=None):
    found = {"fingerprint": fp, "game": "zuerich", "kind": kind, "status": status, "source": "patrol", "text": text,
             "pose": {"x": x, "z": z}, "png": png, "last_seen": "2026-12-30T04:47:50+00:00"}
    if value is not None:
        found["value"] = value
    return found


def picture(shade, size=(1600, 900)):
    out = BytesIO()
    Image.new("RGB", size, (shade, shade, shade)).save(out, "PNG")
    return out.getvalue()


def bright(fingerprint):
    return picture(120)


def night(game="zuerich", records=(), tonight=None, regressed=(), unknown=(), missing=()):
    name = {"zuerich": "Zürich", "hochrhein": "Hochrhein"}[game]
    tonight = {r["fingerprint"] for r in records} if tonight is None else set(tonight)
    return pg.GameNight(game, name, PIECES, COV, [[r] for r in records], tonight, set(regressed), 17, 189,
                        list(unknown), 400.0, list(missing))


def write(tmp_path, nights, store=None, fetch_png=bright, day=DAY):
    written = pg.write_night(tmp_path, day, nights, store or {}, fetch_png)
    return written, (tmp_path / day.isoformat() / "index.html").read_text(encoding="utf-8")


def entry(html, text):
    """The <details> block that holds `text`."""
    return next(block for block in re.findall(r"<details.*?</details>", html, re.S) if text in block)


def test_progressLine_givesKmShareAndAreas():
    assert pg.progress_line(COV, 17, 189) == "16 von 959 km (1.7 %), 943 km offen · 17 von 189 Gebieten"


def test_writeNight_zuerichBeforeHochrhein(tmp_path):
    _, html = write(tmp_path, [night("hochrhein"), night("zuerich")])
    assert html.index("Zürich") < html.index("Hochrhein")


def test_writeNight_findingText_onlyEscaped(tmp_path):
    hostile = record("a", text="<script>x</script>", kind='"><img src=y>')
    store = {"a": {"text": "<script>y</script>", "day": "2026-12-30"}}
    _, html = write(tmp_path, [night(records=[hostile])], store)
    assert "<script>x</script>" not in html and "&lt;script&gt;x&lt;/script&gt;" in html
    assert "<script>y</script>" not in html and "<img src=y>" not in html


def test_writeNight_noImageNoExplanation_showsPatrolText(tmp_path):
    _, html = write(tmp_path, [night(records=[record("a", png=None)])])
    block = entry(html, "Auto im Wasser")
    assert "kein Bild" in block and "noch nicht erklärt" in block
    assert block.count("Auto im Wasser") == 1       # the summary has it; the body does not say it twice


def test_writeNight_blackOrUnreadableImage_showsKeinBild(tmp_path):
    def fetch(fingerprint):
        if fingerprint == "a":
            return picture(0)
        raise OSError("gone")

    written, html = write(tmp_path, [night(records=[record("a"), record("b", text="zwei")])], fetch_png=fetch)
    assert not written and html.count("kein Bild") == 2


def test_writeNight_explained_showsExplanationAndImageAtMost960(tmp_path):
    store = {"a": {"text": "Das Auto steckt im See.", "day": "2026-12-30"}}
    _, html = write(tmp_path, [night(records=[record("a")])], store)
    block = entry(html, "Das Auto steckt im See.")
    assert "noch nicht erklärt" not in block
    name = re.search(r'src="([a-z0-9-]+\.jpg)"', block).group(1)
    with Image.open(tmp_path / "2026-12-30" / name) as image:
        assert image.width == 960


def test_writeNight_regressed_carriesWiederDa(tmp_path):
    back = record("a", status="regressed")
    _, html = write(tmp_path, [night(records=[back], tonight=[], regressed=["a"])])
    block = entry(html, "Auto im Wasser")
    assert "wieder da" in block and "older" not in block


def test_writeNight_olderOpenHiddenUntilChecked(tmp_path):
    records = [record("a", text="neu heute"), record("b", text="von früher", x=25.0), record("c", text="behoben", status="fixed")]
    _, html = write(tmp_path, [night(records=records, tonight=["a"])])
    assert 'class="finding older"' in entry(html, "von früher")
    assert "older" not in entry(html, "neu heute")
    assert "behoben" not in html
    assert "ältere offene Funde zeigen" in html and 'type="checkbox" id="show-older"' in html
    assert ".older{display:none}" in html and "#show-older:checked" in html
    assert html.count('class="spot') == 2 and len(re.findall(r'class="spot older', html)) == 1


def test_writeNight_map_threePathsUnknownAreasAndCircleLinks(tmp_path):
    _, html = write(tmp_path, [night(records=[record("a")], unknown=[(1000.0, -200.0)])])
    paths = dict(re.findall(r'<path class="(rest|earlier|tonight)" d="([^"]*)"', html))
    assert paths == {"rest": "M500 500L510 500", "earlier": "M20 0L30 0", "tonight": "M0 0L20 0"}
    assert 'class="unknown" cx="1000" cy="-200" r="400"' in html and "besucht, Spur unbekannt" in html
    anchor = re.search(r'<a href="#(f-[0-9a-f]+)"><circle', html).group(1)
    assert f'id="{anchor}"' in html
    fit = [float(v) for v in re.search(r'data-fit="([^"]*)"', html).group(1).split()]
    whole = [float(v) for v in re.search(r'data-all="([^"]*)"', html).group(1).split()]
    assert fit[0] < 0 and fit[0] + fit[2] > 20 and fit[2] < whole[2]
    assert "ganze Welt" in html


def test_writeNight_ground_isDrawnBelowTheRoads_andNamedInTheLegend(tmp_path):
    one = night()
    one.ground = {"game": "zuerich", "water": [[0, 0, 9, 0, 9, 9]], "forest": [], "stream": [[1, 2, 3, 4]]}
    _, html = write(tmp_path, [one])
    assert '<path class="ground water" d="M0 0L9 0L9 9Z"/><path class="stream" d="M1 2L3 4"/><path class="rest"' in html
    assert '<span class="key area water">Wasser</span>' in html and ">Wald<" not in html


def test_writeNight_missingIsNamed(tmp_path):
    _, html = write(tmp_path, [night(missing=["keine Spur <job>"])])
    assert "keine Spur &lt;job&gt;" in html


def test_writeNight_preview_atMostSixFreshNonBlackPerGame(tmp_path, monkeypatch):
    drawn = {}
    real = pg.preview_jpeg
    monkeypatch.setattr(pg, "preview_jpeg", lambda rows: drawn.update(rows=rows) or real(rows))
    fresh = [record(f"new{i}") for i in range(8)]
    records = [record("black"), record("old"), *fresh]
    tonight = [r["fingerprint"] for r in records if r["fingerprint"] != "old"]
    fetch = lambda fp: picture(0 if fp == "black" else 120)
    other = [record("h")]
    written, _ = write(tmp_path, [night("hochrhein", records=other), night(records=records, tonight=tonight)], fetch_png=fetch)
    assert written
    assert [name for name, _ in drawn["rows"]] == ["Zürich", "Hochrhein"]
    assert [len(tiles) for _, tiles in drawn["rows"]] == [6, 1]
    assert not any(pg.is_black(tile) for _, tiles in drawn["rows"] for tile in tiles)
    data = (tmp_path / "2026-12-30/preview.jpg").read_bytes()
    assert data[:2] == b"\xff\xd8" and len(data) < 900_000


def test_writeNight_nothingFresh_noPreviewAndStaleOneRemoved(tmp_path):
    write(tmp_path, [night(records=[record("a")])])
    written, _ = write(tmp_path, [night(records=[record("a")], tonight=[])])
    assert not written and not (tmp_path / "2026-12-30/preview.jpg").exists()


def test_previewJpeg_noisyPictures_staysBelow900kB():
    out = BytesIO()
    Image.effect_noise((400, 225), 120).convert("RGB").save(out, "JPEG", quality=95)
    assert len(pg.preview_jpeg([("Zürich", [out.getvalue()] * 6), ("Hochrhein", [out.getvalue()] * 6)])) < 900_000


def test_writeNight_prunesOldNights_keepsDrivesAndListsNights(tmp_path):
    for age in (31, 30, 1):
        folder = tmp_path / (DAY - timedelta(days=age)).isoformat()
        folder.mkdir()
        (folder / "index.html").write_text("x")
    (tmp_path / "drives").mkdir()
    (tmp_path / "drives/keep.json").write_text("[]")
    write(tmp_path, [night()])
    assert not (tmp_path / "2026-11-29").exists()
    assert (tmp_path / "2026-11-30").exists() and (tmp_path / "drives/keep.json").exists()
    assert (tmp_path / "nights.js").read_text() == 'window.NIGHTS=["2026-11-30","2026-12-29","2026-12-30"];\n'
    assert "url=2026-12-30/index.html" in (tmp_path / "latest.html").read_text()


def test_writeNight_olderDayRerun_latestStaysNewest(tmp_path):
    write(tmp_path, [night()])
    write(tmp_path, [night()], day=DAY - timedelta(days=1))
    assert "url=2026-12-30/index.html" in (tmp_path / "latest.html").read_text()


def test_writeNight_preview_returnedFindingNeverCut(tmp_path, monkeypatch):
    drawn = {}
    monkeypatch.setattr(pg, "preview_jpeg", lambda rows: drawn.update(rows=rows) or b"jpg")
    records = [*(record(f"new{i}") for i in range(7)), record("again", status="regressed")]
    fetch = lambda fp: picture(200 if fp == "again" else 100)
    _, html = write(tmp_path, [night(records=records, regressed=["again"])], fetch_png=fetch)
    tiles = drawn["rows"][0][1]
    with Image.open(BytesIO(tiles[0])) as first:
        assert len(tiles) == 6 and first.convert("L").getpixel((0, 0)) > 150
    assert html.index("wieder da") < html.index('class="badge">neu<')


def test_writeNight_prune_skipsSymlinksAndSurvivesFailedRemoval(tmp_path, monkeypatch, capsys):
    root, outside = tmp_path / "overview", tmp_path / "outside"
    outside.mkdir()
    (outside / "keep").write_text("x")
    old = root / "2026-10-01"
    old.mkdir(parents=True)
    (root / "2026-10-02").symlink_to(outside, target_is_directory=True)
    removed = []

    def rmtree(path):
        removed.append(path.name)
        raise OSError("busy")

    monkeypatch.setattr(pg.shutil, "rmtree", rmtree)
    write(root, [night()])
    assert removed == ["2026-10-01"] and (outside / "keep").exists()
    assert "2026-10-01" in capsys.readouterr().out
    assert (root / "latest.html").is_file() and (root / "nights.js").is_file()


def test_writeNight_nonFinitePosition_neverInTheView(tmp_path):
    lost = record("a", x=float("nan"), z=float("inf"))
    idle = night(records=[lost])
    idle.cov = {**COV, "tonight": set()}
    _, html = write(tmp_path, [idle])
    views = re.findall(r'(?:viewBox|data-fit|data-all)="([^"]*)"', html)
    assert views and not any("nan" in view or "inf" in view for view in views)


def test_writeNight_runLink_httpsOnly_andEscaped(tmp_path):
    pg.write_night(tmp_path, DAY, [night()], {}, bright, run_url='https://github.com/a/b/actions/runs/7?x="<y>')
    html = (tmp_path / DAY.isoformat() / "index.html").read_text()
    assert 'href="https://github.com/a/b/actions/runs/7?x=&quot;&lt;y&gt;"' in html
    pg.write_night(tmp_path, DAY, [night()], {}, bright, run_url="javascript:alert(1)")
    assert "javascript:" not in (tmp_path / DAY.isoformat() / "index.html").read_text()


def test_writeNight_failedPreview_keepsThePage_andSaysSo(tmp_path, monkeypatch):
    monkeypatch.setattr(pg, "preview_jpeg", lambda rows: (_ for _ in ()).throw(RuntimeError("boom")))
    one = night(records=[record("a")], tonight={"a"})
    assert pg.write_night(tmp_path, DAY, [one], {}, bright) is False
    assert one.missing == ["Vorschaubild"]
    assert "Fehlt: Vorschaubild" in (tmp_path / DAY.isoformat() / "index.html").read_text()
    assert (tmp_path / "latest.html").exists()


def test_is_black_tellsBlackFromScene_andNeverRaises():
    assert pg.is_black(picture(0)) and not pg.is_black(picture(120))
    assert not pg.is_black(b"not an image")


# --- the reference, the explanations and the readable Hochrhein lines ---------------------------------------------------------

def key_of(fingerprint):
    return hashlib.sha256(fingerprint.encode()).hexdigest()[:16]


def js_keys(path, block):
    """The kind names a JS file declares in its `block` (an object literal's keys, or an array's strings)."""
    text = (ROOT / path).read_text(encoding="utf-8")
    body = re.search(block + r"\s*=\s*[\[{](.*?)[\]}];", text, re.S).group(1)
    names = re.findall(r"^\s*(\w+)\s*:", body, re.M) if block.endswith("LABELS") else re.findall(r"'(\w+)'", body)
    return set(names)


def test_kinds_everyCheckHasASentence():
    assert set(pg.KINDS["zuerich"]) == js_keys("poc/webgpu-zuerich/js/zuerich-patrol-checks.js", "KIND_LABELS")
    assert set(pg.KINDS["hochrhein"]) == js_keys("patrolchecks.js", "PATROL_KINDS")
    assert all(sentence.strip() and "ß" not in sentence for kinds in pg.KINDS.values() for sentence in kinds.values())


def test_kinds_hochrheinRoadGap_namesTheReportingLimit():
    assert "0.3 m" in pg.KINDS["hochrhein"]["roadGap"]


def test_writeNight_showsReferenceAndCopyButton(tmp_path):
    _, html = write(tmp_path, [night(records=[record("a")])])
    ref = key_of("a")[:pg.REF_LENGTH]
    block = entry(html, "Auto im Wasser")
    assert pg.REF_LENGTH == 8
    assert f'<code class="ref">{ref}</code>' in block.split("</summary>")[0]
    assert f'<button type="button" class="copy" data-ref="{ref}">kopieren</button>' in block.split("</summary>")[0]


def test_writeNight_knownKind_endsWithGeprueftWird(tmp_path):
    _, html = write(tmp_path, [night(records=[record("a", kind="floating")])])
    block = entry(html, "Auto im Wasser")
    assert block.endswith(f'<p class="note">Geprüft wird: {pg.KINDS["zuerich"]["floating"]}</p></details>')


def test_writeNight_unknownKind_noGeprueftWird(tmp_path):
    _, html = write(tmp_path, [night(records=[record("a", kind="<new>")])])
    assert "Geprüft wird" not in html


def test_writeNight_explained_keepsExplanationBeforeTheCheck(tmp_path):
    store = {"a": {"text": "Das Auto steckt im See.", "day": "2026-12-30"}}
    _, html = write(tmp_path, [night(records=[record("a")])], store)
    block = entry(html, "Das Auto steckt im See.")
    assert block.index("Das Auto steckt im See.") < block.index("Geprüft wird")


@pytest.mark.parametrize("kind, value, line", [
    ("house", 1.26, "Haus schwebt: Wand endet 1.3 m über dem Boden"),
    ("water", 0.5, "Boden ragt 0.5 m aus dem Wasser"),
    ("deck", -0.44, "Stufe von 0.4 m zwischen Brücke und Strasse"),
    ("road", 0.2, "Gras liegt 0.2 m über der Strasse"),
    ("roadGap", 0.41, "Strassenrand hängt 0.4 m über dem Boden daneben"),
    ("fall", 2.0, "Auto stürzte 2.0 m"),
    ("sunk", 0.3, "Auto steckt 0.3 m im Boden"),
    ("stuck", None, "Auto kommt nicht weiter"),
])
def test_writeNight_hochrheinFinding_readableLineInSummaryDotAndBody(tmp_path, kind, value, line):
    english = record("a", kind=kind, text="English original", value=value)
    _, html = write(tmp_path, [night("hochrhein", records=[english])])
    block = entry(html, line)
    assert block.count(line) == 1 and "noch nicht erklärt" in block      # the summary only; the body does not repeat it
    assert "English original" not in html
    assert f"<title>{kind}: {line}</title>" in html


@pytest.mark.parametrize("kind, value", [("house", None), ("house", float("nan")), ("house", float("inf")),
                                         ("house", True), ("house", "2"), ("newkind", 1.0)])
def test_writeNight_hochrheinFinding_noUsableValueOrUnknownKind_keepsItsOwnText(tmp_path, kind, value):
    original = record("a", kind=kind, text="English original", value=value)
    original["value"] = value
    _, html = write(tmp_path, [night("hochrhein", records=[original])])
    assert html.count("English original") == 2          # summary and dot title
    assert "Wand endet" not in html


def test_writeNight_zuerichFinding_textStaysAsItIs(tmp_path):
    _, html = write(tmp_path, [night(records=[record("a", kind="road", text="Strasse 2.0 m über dem Gelände", value=2.0)])])
    assert "Strasse 2.0 m über dem Gelände" in html and "Gras liegt" not in html


def test_writeNight_hochrheinExplained_showsExplanationNotTheLineTwice(tmp_path):
    store = {"a": {"text": "Das Auto steckt im See.", "day": "2026-12-30"}}
    _, html = write(tmp_path, [night("hochrhein", records=[record("a", kind="fall", value=2.0)])], store)
    assert entry(html, "Das Auto steckt im See.").count("Auto stürzte 2.0 m") == 1


# --- in a browser: the copy button, #f-<key>, the map dots --------------------------------------------------------------------

@pytest.fixture
def overview(tmp_path):
    """A written night served over HTTP (on the LAN address when the tests use a remote browser); yields (url of the page, keys)."""
    records = [record("new1", text="neu eins"), record("old1", text="alt eins", x=25.0), record("old2", text="alt zwei", x=26.0)]
    write(tmp_path, [night(records=records, tonight=["new1"])])
    bind, host = gpu_browser.bind_for(conftest.GPU["endpoint"])
    handler = partial(SimpleHTTPRequestHandler, directory=str(tmp_path))
    handler.log_message = lambda *args: None
    with socket.socket() as probe:
        probe.bind((bind, 0))
        port = probe.getsockname()[1]
    httpd = ThreadingHTTPServer((bind, port), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    yield f"http://{host}:{port}/{DAY.isoformat()}/index.html", {name: key_of(name) for name in ("new1", "old1", "old2")}
    httpd.shutdown()


CLIPBOARD = "window.__copied = []; Object.defineProperty(navigator, 'clipboard', {value: {writeText: (t) => { window.__copied.push(t); return Promise.resolve(); }}, configurable: true});"
NO_CLIPBOARD = "Object.defineProperty(navigator, 'clipboard', {value: undefined, configurable: true});"


def open_overview(playwright, url, init_script=None):
    browser = playwright.chromium.launch()
    page = browser.new_page(viewport={"width": 1280, "height": 900})
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    if init_script:
        page.add_init_script(init_script)
    page.goto(url)
    return browser, page, errors


def test_browser_copyButton_copiesTheReference_andKeepsTheEntryClosed(overview):
    url, keys = overview
    with sync_playwright() as p:
        browser, page, errors = open_overview(p, url, CLIPBOARD)
        button = page.locator(f'#f-{keys["new1"]} button.copy')
        button.click()
        assert page.evaluate("window.__copied") == [keys["new1"][:8]]
        assert button.inner_text() == "kopiert"
        assert not page.evaluate(f'document.getElementById("f-{keys["new1"]}").open')
        page.wait_for_function("(id) => document.querySelector('#f-' + id + ' button.copy').textContent === 'kopieren'", arg=keys["new1"], timeout=4000)
        browser.close()
    assert errors == []


def test_browser_copyButton_noClipboard_saysGingNicht(overview):
    url, keys = overview
    with sync_playwright() as p:
        browser, page, errors = open_overview(p, url, NO_CLIPBOARD)
        button = page.locator(f'#f-{keys["new1"]} button.copy')
        button.click()
        assert button.inner_text() == "ging nicht"
        browser.close()
    assert errors == []


def test_browser_copyButton_clipboardRefuses_saysGingNicht(overview):
    url, keys = overview
    refuse = "Object.defineProperty(navigator, 'clipboard', {value: {writeText: () => Promise.reject(new Error('no'))}, configurable: true});"
    with sync_playwright() as p:
        browser, page, errors = open_overview(p, url, refuse)
        button = page.locator(f'#f-{keys["new1"]} button.copy')
        button.click()
        page.wait_for_function("(id) => document.querySelector('#f-' + id + ' button.copy').textContent === 'ging nicht'", arg=keys["new1"])
        browser.close()
    assert errors == []


def test_browser_hash_opensOlderFindingTicksCheckboxAndScrolls(overview):
    url, keys = overview
    with sync_playwright() as p:
        browser, page, errors = open_overview(p, url + f"#f-{keys['old2']}")
        assert page.evaluate(f'document.getElementById("f-{keys["old2"]}").open')
        assert page.evaluate('document.getElementById("show-older").checked')
        assert page.locator(f'#f-{keys["old2"]}').is_visible()
        assert not page.evaluate(f'document.getElementById("f-{keys["old1"]}").open')
        page.wait_for_function("(id) => { const top = document.getElementById('f-' + id).getBoundingClientRect().top; return scrollY > 0 && top >= -1 && top < innerHeight; }", arg=keys["old2"])
        browser.close()
    assert errors == []


def test_browser_hashchange_opensTheFinding(overview):
    url, keys = overview
    with sync_playwright() as p:
        browser, page, errors = open_overview(p, url)
        page.evaluate(f'location.hash = "#f-{keys["new1"]}"')
        page.wait_for_function("(id) => document.getElementById('f-' + id).open", arg=keys["new1"])
        assert not page.evaluate('document.getElementById("show-older").checked')
        browser.close()
    assert errors == []


@pytest.mark.parametrize("hash_", ["#f-unknown", "#f-", "#f-%E0%A4%A", "#nonsense", "#f-" + "0" * 16, "#f-'\"<x>"])
def test_browser_badHash_doesNothingAndThrowsNothing(overview, hash_):
    url, keys = overview
    with sync_playwright() as p:
        browser, page, errors = open_overview(p, url + hash_)
        page.evaluate('location.hash = "#f-zzz"')
        assert not page.evaluate('document.querySelector("details[open]")')
        browser.close()
    assert errors == []


def test_browser_dotOfOlderFinding_opensItAndTicksTheCheckbox(overview):
    url, keys = overview
    with sync_playwright() as p:
        browser, page, errors = open_overview(p, url)
        page.locator(f'svg a[href="#f-{keys["old1"]}"] circle').dispatch_event("click")
        assert page.evaluate(f'document.getElementById("f-{keys["old1"]}").open')
        assert page.evaluate('document.getElementById("show-older").checked')
        browser.close()
    assert errors == []


MARKED = "[...document.querySelectorAll('.mark .spot')].map((c) => c.getAttribute('cx'))"
# the marked dot's place on the screen lies inside the map
IN_SIGHT = """() => { const dot = document.querySelector('.mark .spot').getBoundingClientRect(), map = document.querySelector('svg').getBoundingClientRect();
  return dot.left > map.left && dot.right < map.right && dot.top > map.top && dot.bottom < map.bottom; }"""


def test_browser_clickOnAFinding_marksItsDot_andClosingItTakesTheMarkAway(overview):
    url, keys = overview
    with sync_playwright() as p:
        browser, page, errors = open_overview(p, url)
        summary = page.locator(f'#f-{keys["new1"]} summary .kind')
        assert page.evaluate(MARKED) == []
        summary.click()
        assert page.evaluate(MARKED) == ["5"] and page.locator(".mark .ring").count() == 1
        page.locator("#show-older").check()
        page.locator(f'#f-{keys["old1"]} summary .kind').click()
        assert page.evaluate(MARKED) == ["25"] and page.locator("details.selected").count() == 1
        summary.click()             # closes an entry that is not the marked one
        assert page.evaluate(MARKED) == ["25"]
        page.locator(f'#f-{keys["old1"]} summary .kind').click()
        assert page.evaluate(MARKED) == [] and page.locator("details.selected").count() == 0
        browser.close()
    assert errors == []


def test_browser_clickOnAFindingOutOfSight_movesTheMapToIt(overview):
    url, keys = overview
    with sync_playwright() as p:
        browser, page, errors = open_overview(p, url)
        frame = page.locator("svg").bounding_box()
        x, y = frame["x"] + frame["width"] / 2, frame["y"] + frame["height"] / 2
        for _ in range(3):          # drag the map until the dot has left it
            page.mouse.move(x, y)
            page.mouse.down()
            page.mouse.move(x + frame["width"] * 0.45, y, steps=4)
            page.mouse.up()
        page.locator(f'#f-{keys["new1"]} summary .kind').click()
        assert page.evaluate(IN_SIGHT)
        browser.close()
    assert errors == []


def test_browser_hash_marksTheDotOfTheFinding(overview):
    url, keys = overview
    with sync_playwright() as p:
        browser, page, errors = open_overview(p, url + f"#f-{keys['old2']}")
        assert page.evaluate(MARKED) == ["26"]
        browser.close()
    assert errors == []
