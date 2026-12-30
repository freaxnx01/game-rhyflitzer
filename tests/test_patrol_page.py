"""The patrol's night page and preview image (tools/nightly-patrol/patrol_page.py)."""
import importlib.util
import re
import sys
from datetime import date, timedelta
from io import BytesIO
from pathlib import Path

from PIL import Image

SPEC = importlib.util.spec_from_file_location(
    "patrol_page", Path(__file__).resolve().parents[1] / "tools/nightly-patrol/patrol_page.py")
pg = importlib.util.module_from_spec(SPEC)
sys.modules[SPEC.name] = pg     # dataclass looks its module up
SPEC.loader.exec_module(pg)

DAY = date(2026, 12, 30)
PIECES = [(0.0, 0.0, 10.0, 0.0), (10.0, 0.0, 20.0, 0.0), (20.0, 0.0, 30.0, 0.0), (500.0, 500.0, 510.0, 500.0)]
COV = {"tonight": {0, 1}, "earlier": {2}, "driven_km": 16.0, "total_km": 959.0}


def record(fp, png="shot.png", status="open", text="Auto im Wasser", kind="water", x=5.0, z=0.0):
    return {"fingerprint": fp, "game": "zuerich", "kind": kind, "status": status, "source": "patrol", "text": text,
            "pose": {"x": x, "z": z}, "png": png, "last_seen": "2026-12-30T04:47:50+00:00"}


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
