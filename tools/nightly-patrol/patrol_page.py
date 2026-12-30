#!/usr/bin/env python3
"""The nightly patrol's page and preview image (docs/superpowers/specs/2026-12-30-patrol-overview-design.md).

write_night puts into the overview folder, which the anomaly receiver serves under /overview/:

    <day>/index.html     one section per game: progress, road map (inline SVG, north up: game z grows south) and findings
    <day>/<hash>.jpg     one screenshot per finding group
    <day>/preview.jpg    the push's picture: tonight's new and returned findings, one block per game
    latest.html          forwards to the newest night
    nights.js            the list of nights, for the page's links to its neighbours

Finding texts and model explanations are data: everything that goes into the page is HTML-escaped.
"""
import hashlib
import math
import re
import shutil
from dataclasses import dataclass
from datetime import date
from html import escape
from io import BytesIO
from pathlib import Path

GAME_ORDER = ("zuerich", "hochrhein")
OPEN_STATUSES = ("open", "in-progress", "regressed")
KEEP_DAYS = 30
NIGHT_NAME = re.compile(r"\d{4}-\d{2}-\d{2}")
IMAGE_MAX_W = 960
TILE_W, TILE_H, HEADING_H, COLUMNS = 400, 225, 40, 3
PREVIEW_PER_GAME = 6
PREVIEW_MAX = 900_000       # bytes
MIN_SPAN = 300              # m, the closest first view
MARGIN = 0.08               # of the view's longer side
FONTS = ("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf")


@dataclass
class GameNight:
    game: str
    name: str
    pieces: list                                  # split_roads: (x0, z0, x1, z1)
    cov: dict                                     # coverage()
    groups: list                                  # lists of anomaly records
    tonight: set[str]                             # fingerprints found tonight
    regressed: set[str]                           # fingerprints of fixed findings that came back
    areas_done: int
    areas_total: int
    unknown_areas: list[tuple[float, float]]      # visited before there was a trace
    radius: float
    missing: list[str]


@dataclass
class Finding:
    """One group as the page shows it."""
    key: str
    record: dict
    fresh: bool
    back: bool
    explanation: str | None
    image: bytes | None = None                    # JPEG


def is_black(data):
    """True for a (nearly) black screenshot, which says nothing on a phone; False when it cannot tell (no Pillow, not an image)."""
    try:
        from PIL import Image, ImageStat
        with Image.open(BytesIO(data)) as shot:
            return ImageStat.Stat(shot.convert("L").resize((64, 36))).mean[0] < 6
    except Exception:   # noqa: BLE001
        return False


def caption_font(size=13):
    """A font with umlauts: DejaVu or Liberation when installed, else Pillow's own."""
    from PIL import ImageFont
    for path in FONTS:
        try:
            return ImageFont.truetype(path, size)
        except OSError:
            continue
    return ImageFont.load_default(size)


def position(record):
    """(x, z) of the finding, or None."""
    pose = record.get("pose")
    if not isinstance(pose, dict):
        return None
    x, z = pose.get("x"), pose.get("z")
    return (x, z) if isinstance(x, (int, float)) and isinstance(z, (int, float)) else None


def progress_line(cov, areas_done, areas_total) -> str:
    driven, total = cov["driven_km"], cov["total_km"]
    share = 100 * driven / total if total else 0.0
    return (f"{round(driven)} von {round(total)} km ({share:.1f} %), {round(total) - round(driven)} km offen"
            f" · {areas_done} von {areas_total} Gebieten")


# --- findings -----------------------------------------------------------------------------------------------------------

def screenshot(members, fetch_png):
    """The first usable screenshot of the records as a JPEG, or None."""
    from PIL import Image
    for record in members:
        if not record.get("png"):
            continue
        try:
            data = fetch_png(record["fingerprint"])
            if is_black(data):
                continue
            with Image.open(BytesIO(data)) as shot:
                picture = shot.convert("RGB")
            picture.thumbnail((IMAGE_MAX_W, IMAGE_MAX_W))
            return jpeg(picture, 80)
        except Exception as error:   # deliberate: one unreadable screenshot never stops the page
            print(f"No screenshot of {record['fingerprint']}: {type(error).__name__}")
    return None


def jpeg(picture, quality):
    out = BytesIO()
    picture.save(out, "JPEG", quality=quality)
    return out.getvalue()


def finding(members, night, store, fetch_png):
    """The group's Finding, or None when nothing of it is tonight's or still open."""
    new = night.tonight | night.regressed
    shown = [r for r in members if r["fingerprint"] in new or r.get("status") in OPEN_STATUSES]
    if not shown:
        return None
    shown.sort(key=lambda r: r["fingerprint"] not in new)
    record = shown[0]
    known = [store[r["fingerprint"]] for r in shown if r["fingerprint"] in store]
    explanation = max(known, key=lambda entry: entry["day"])["text"] if known else None
    return Finding(key=hashlib.sha256(str(record["fingerprint"]).encode("utf-8", "replace")).hexdigest()[:16],
                   record=record, fresh=record["fingerprint"] in new,
                   back=any(r["fingerprint"] in night.regressed for r in shown),
                   explanation=explanation, image=screenshot(shown, fetch_png))


def findings(night, store, fetch_png):
    """Returned findings first, then tonight's new ones, then the older open ones."""
    found = (finding(members, night, store, fetch_png) for members in night.groups)
    return sorted((f for f in found if f), key=lambda f: (not f.fresh, not f.back))


# --- the map ------------------------------------------------------------------------------------------------------------

def straight_on(a, b, c):
    """True when c continues the line a-b in the same direction, so b can be left out."""
    ux, uz, vx, vz = b[0] - a[0], b[1] - a[1], c[0] - b[0], c[1] - b[1]
    return abs(ux * vz - uz * vx) <= 1e-6 * (ux * ux + uz * uz + vx * vx + vz * vz) and ux * vx + uz * vz >= 0


def polylines(pieces, indices):
    """The pieces joined where one starts at the last one's end, without the points on a straight."""
    lines = []
    for i in sorted(indices):
        x0, z0, x1, z1 = pieces[i]
        line = lines[-1] if lines else None
        if line is None or line[-1] != (x0, z0):
            lines.append([(x0, z0), (x1, z1)])
        elif straight_on(line[-2], line[-1], (x1, z1)):
            line[-1] = (x1, z1)
        else:
            line.append((x1, z1))
    return lines


def path_data(pieces, indices):
    return "".join("M" + "L".join(f"{round(x)} {round(z)}" for x, z in line) for line in polylines(pieces, indices))


def view_box(points):
    """"x y w h" around the points, with a margin."""
    xs, zs = [x for x, _ in points] or [0], [z for _, z in points] or [0]
    width, height = max(max(xs) - min(xs), MIN_SPAN), max(max(zs) - min(zs), MIN_SPAN)
    margin = MARGIN * max(width, height)
    left, top = (max(xs) + min(xs) - width) / 2 - margin, (max(zs) + min(zs) - height) / 2 - margin
    return f"{left:.0f} {top:.0f} {width + 2 * margin:.0f} {height + 2 * margin:.0f}"


def ends(pieces, indices):
    return [point for i in indices for point in (pieces[i][:2], pieces[i][2:])]


def map_position(record):
    """(x, z) the map can draw, or None."""
    where = position(record)
    return where if where and all(map(math.isfinite, where)) else None


def spot(found):
    where = map_position(found.record)
    if where is None:
        return ""
    kind = "older" if not found.fresh else "back" if found.back else "new"
    title = escape(f"{found.record.get('kind')}: {found.record.get('text')}")
    return (f'<a href="#f-{found.key}"><circle class="spot {kind}" cx="{where[0]:.0f}" cy="{where[1]:.0f}" r="20">'
            f"<title>{title}</title></circle></a>")


def map_svg(night, found):
    driven = night.cov["tonight"] | night.cov["earlier"]
    layers = {"rest": set(range(len(night.pieces))) - driven, "earlier": night.cov["earlier"],
              "tonight": night.cov["tonight"]}
    everything = ends(night.pieces, range(len(night.pieces)))
    first = (ends(night.pieces, night.cov["tonight"])
             or [where for f in found if f.fresh and (where := map_position(f.record))] or everything)
    paths = "".join(f'<path class="{name}" d="{path_data(night.pieces, indices)}"/>' for name, indices in layers.items())
    areas = "".join(f'<circle class="unknown" cx="{x:.0f}" cy="{z:.0f}" r="{night.radius:.0f}">'
                    "<title>besucht, Spur unbekannt</title></circle>" for x, z in night.unknown_areas)
    spots = "".join(spot(f) for f in reversed(found))     # tonight's on top
    fit, whole = view_box(first), view_box(everything)
    return (f'<svg viewBox="{fit}" data-fit="{fit}" data-all="{whole}" role="img" '
            f'aria-label="Karte {escape(night.name)}">{paths}{areas}{spots}</svg>')


# --- the page -----------------------------------------------------------------------------------------------------------

def article(found):
    record = found.record
    badge = '<b class="badge back">wieder da</b>' if found.back else '<b class="badge">neu</b>' if found.fresh else ""
    patrol_text = escape(str(record.get("text") or ""))
    picture = (f'<img src="{found.key}.jpg" loading="lazy" alt="Screenshot zum Fund">' if found.image
               else '<p class="note">kein Bild</p>')
    explanation = (f"<p>{escape(found.explanation)}</p>" if found.explanation
                   else f'<p>{patrol_text}</p><p class="note">noch nicht erklärt</p>')
    classes = "finding" if found.fresh else "finding older"
    return (f'<details class="{classes}" id="f-{found.key}"><summary>{badge}<span class="kind">'
            f'{escape(str(record.get("kind")))}</span> {patrol_text}</summary>{picture}{explanation}</details>')


def legend(night):
    unknown = '<span class="key unknown">besucht, Spur unbekannt</span>' if night.unknown_areas else ""
    return ('<p class="legend"><span class="key tonight">diese Nacht</span><span class="key earlier">früher gefahren</span>'
            f'<span class="key rest">offen</span>{unknown}</p>')


def section(night, found):
    missing = "".join(f'<p class="missing">Fehlt: {escape(str(reason))}</p>' for reason in night.missing)
    entries = "".join(map(article, found))
    empty = "" if any(f.fresh for f in found) else '<p class="note">keine neuen Funde</p>'
    return (f'<section><h2>{escape(night.name)}</h2><p>{progress_line(night.cov, night.areas_done, night.areas_total)}</p>'
            f'{missing}<div class="columns"><div class="map">{map_svg(night, found)}<p class="views">'
            '<button type="button" data-view="fit">diese Nacht</button>'
            f'<button type="button" data-view="all">ganze Welt</button></p>{legend(night)}</div>'
            f'<div class="list">{empty}{entries}</div></div></section>')


STYLE = """
:root{color-scheme:dark}
body{margin:0;padding:16px;background:#14161c;color:#e8e9ee;font:15px/1.45 system-ui,sans-serif}
h1{font-size:1.4rem;margin:0 0 8px}h2{margin:24px 0 4px}p{margin:6px 0}a{color:#8fd8e8}
nav{display:flex;gap:16px;flex-wrap:wrap}label{display:inline-block;margin-top:8px;cursor:pointer}
.columns{display:grid;grid-template-columns:minmax(0,1fr);gap:16px}
@media (min-width:1000px){.columns{grid-template-columns:minmax(0,3fr) minmax(0,2fr)}.list{max-height:85vh;overflow:auto}}
svg{display:block;width:100%;height:70vh;background:#1b1e27;border-radius:8px;touch-action:none;cursor:grab}
path,circle{vector-effect:non-scaling-stroke}
path{fill:none;stroke-linecap:round;stroke-linejoin:round}
path.rest{stroke:#4a4f5c;stroke-width:1}path.earlier{stroke:#4f8793;stroke-width:2}path.tonight{stroke:#22e0ff;stroke-width:3.5}
@media (max-width:600px){path.earlier{stroke-width:1.5}path.tonight{stroke-width:2.2}}
circle.unknown{fill:none;stroke:#c9b458;stroke-width:1.5;stroke-dasharray:6 5}
circle.spot{stroke:#fff;stroke-width:2;fill:#ff4d5e;cursor:pointer}circle.spot.back{fill:#ff9f1c}circle.spot.older{fill:#8a7fb8}
button{font:inherit;color:inherit;background:#262a35;border:1px solid #444a5a;border-radius:6px;padding:4px 12px;margin-right:8px}
.legend{display:flex;flex-wrap:wrap;gap:14px;font-size:.85rem}
.key::before{content:"";display:inline-block;width:18px;height:4px;margin-right:6px;vertical-align:middle}
.key.tonight::before{background:#22e0ff}.key.earlier::before{background:#4f8793}.key.rest::before{background:#4a4f5c}
.key.unknown::before{height:0;border-top:2px dashed #c9b458}
details{background:#1e212b;border-radius:8px;padding:8px 10px;margin-bottom:8px;overflow-wrap:anywhere}
details:target{outline:2px solid #22e0ff}summary{cursor:pointer}img{display:block;max-width:100%;height:auto;margin-top:8px}
.kind{color:#9aa0ae}.badge{background:#ff4d5e;color:#fff;border-radius:4px;padding:0 6px;margin-right:6px;font-size:.8rem}
.badge.back{background:#ff9f1c;color:#1b1e27}.note{color:#9aa0ae;font-style:italic}.missing{color:#ff9f1c}
.older{display:none}
body:has(#show-older:checked) .older{display:revert}
"""

# static: no finding data goes into the script
SCRIPT = """
(function () {
  "use strict";
  var days = window.NIGHTS || [], here = document.body.dataset.day, at = days.indexOf(here), nav = document.querySelector("nav");
  function link(text, href) { var a = document.createElement("a"); a.href = href; a.textContent = text; nav.appendChild(a); }
  if (at > 0) link("‹ vorige Nacht", "../" + days[at - 1] + "/index.html");
  if (at >= 0 && at < days.length - 1) link("nächste Nacht ›", "../" + days[at + 1] + "/index.html");
  link("neuste Nacht", "../latest.html");

  function reveal(link) { var entry = document.getElementById(link.getAttribute("href").slice(1)); if (entry) entry.open = true; }

  document.querySelectorAll("svg").forEach(function (svg) {
    var box, pointers = new Map(), moved = 0;
    function show(next) {
      box = next;
      svg.setAttribute("viewBox", box.join(" "));
      var size = svg.getBoundingClientRect(), metres = Math.max(box[2] / size.width, box[3] / size.height);
      svg.querySelectorAll("circle.spot").forEach(function (c) { c.setAttribute("r", 8 * metres); });
    }
    function view(name) { show(svg.dataset[name].split(" ").map(Number)); }
    function world(x, y) { return new DOMPoint(x, y).matrixTransform(svg.getScreenCTM().inverse()); }
    function zoom(factor, x, y) {
      var p = world(x, y);
      show([p.x + (box[0] - p.x) * factor, p.y + (box[1] - p.y) * factor, box[2] * factor, box[3] * factor]);
    }
    function pan(dx, dy) {
      var scale = svg.getScreenCTM().a;
      show([box[0] - dx / scale, box[1] - dy / scale, box[2], box[3]]);
    }
    function centre() {
      var points = Array.from(pointers.values()), a = points[0], b = points[1] || a;
      return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, span: Math.hypot(a.x - b.x, a.y - b.y) };
    }
    svg.addEventListener("wheel", function (e) {
      e.preventDefault();
      zoom(Math.exp(e.deltaY * 0.0015), e.clientX, e.clientY);
    }, { passive: false });
    svg.addEventListener("pointerdown", function (e) {
      if (!pointers.size) moved = 0;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    });
    svg.addEventListener("pointermove", function (e) {
      if (!pointers.has(e.pointerId)) return;
      var before = centre();
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      var after = centre();
      moved += Math.abs(after.x - before.x) + Math.abs(after.y - before.y) + Math.abs(after.span - before.span);
      if (moved < 4) return;          // still a tap: capturing now would take the click away from the circle
      svg.setPointerCapture(e.pointerId);
      pan(after.x - before.x, after.y - before.y);
      if (before.span && after.span) zoom(before.span / after.span, after.x, after.y);
    });
    ["pointerup", "pointercancel", "pointerleave"].forEach(function (type) {
      svg.addEventListener(type, function (e) { pointers.delete(e.pointerId); });
    });
    svg.addEventListener("click", function (e) {
      var spot = e.target.closest("a");
      if (moved >= 4) e.preventDefault();
      else if (spot) reveal(spot);
    });
    svg.closest(".map").querySelectorAll("button[data-view]").forEach(function (button) {
      button.addEventListener("click", function () { view(button.dataset.view); });
    });
    window.addEventListener("resize", function () { show(box); });
    view("fit");
  });
})();
"""


def run_link(run_url):
    """A link to the night's GitHub run; anything but https is left out."""
    if not str(run_url or "").startswith("https://"):
        return ""
    return f'<p><a href="{escape(run_url)}">GitHub-Lauf dieser Nacht</a></p>\n'


def page(day, sections, older, run_url=None):
    title = f"Patrouille {day:%d.%m.%Y}"
    return ('<!doctype html>\n<html lang="de">\n<head>\n<meta charset="utf-8">\n'
            '<meta name="viewport" content="width=device-width,initial-scale=1">\n'
            f"<title>{title}</title>\n<style>{STYLE}</style>\n</head>\n"
            f'<body data-day="{day.isoformat()}">\n<h1>{title}</h1>\n<nav></nav>\n{run_link(run_url)}'
            f'<label><input type="checkbox" id="show-older"> ältere offene Funde zeigen ({older})</label>\n'
            f'{"".join(sections)}\n<script src="../nights.js"></script>\n<script>{SCRIPT}</script>\n</body>\n</html>\n')


# --- the preview --------------------------------------------------------------------------------------------------------

def preview_sheet(rows):
    """A heading row and up to COLUMNS tiles a row for every (name, JPEGs) pair."""
    from PIL import Image, ImageDraw, ImageOps
    height = sum(HEADING_H + -(-len(tiles) // COLUMNS) * TILE_H for _, tiles in rows)
    sheet = Image.new("RGB", (COLUMNS * TILE_W, height), (20, 22, 28))
    draw, font, top = ImageDraw.Draw(sheet), caption_font(24), 0
    for name, tiles in rows:
        draw.text((10, top + 6), name, fill=(235, 235, 235), font=font)
        top += HEADING_H
        for index, data in enumerate(tiles):
            with Image.open(BytesIO(data)) as shot:
                tile = ImageOps.pad(shot.convert("RGB"), (TILE_W, TILE_H), color=(20, 22, 28))
            sheet.paste(tile, (index % COLUMNS * TILE_W, top + index // COLUMNS * TILE_H))
        top += -(-len(tiles) // COLUMNS) * TILE_H
    return sheet


def preview_jpeg(rows):
    """The sheet as a JPEG below PREVIEW_MAX: lower quality first, then smaller."""
    sheet = preview_sheet(rows)
    while True:
        for quality in (85, 70, 55):
            data = jpeg(sheet, quality)
            if len(data) < PREVIEW_MAX:
                return data
        sheet = sheet.resize((sheet.width * 3 // 4, sheet.height * 3 // 4))


# --- writing ------------------------------------------------------------------------------------------------------------

def nights_in(root):
    return sorted(entry.name for entry in root.iterdir()
                  if NIGHT_NAME.fullmatch(entry.name) and (entry / "index.html").is_file())


def prune(root, day):
    for entry in root.iterdir():
        if not (NIGHT_NAME.fullmatch(entry.name) and entry.is_dir()) or entry.is_symlink():
            continue
        try:
            age = (day - date.fromisoformat(entry.name)).days
        except ValueError:
            continue
        if age > KEEP_DAYS:
            remove_night(entry)


def remove_night(folder):
    try:
        shutil.rmtree(folder)
    except OSError as error:   # deliberate: an old night that stays never stops tonight's index files
        print(f"Old night {folder.name} not removed: {type(error).__name__}: {error}")


def write_index(root):
    nights = nights_in(root)
    listed = ",".join(f'"{night}"' for night in nights)
    (root / "nights.js").write_text(f"window.NIGHTS=[{listed}];\n", encoding="utf-8")
    newest = f"{nights[-1]}/index.html"
    (root / "latest.html").write_text(
        '<!doctype html>\n<html lang="de"><head><meta charset="utf-8">'
        f'<meta http-equiv="refresh" content="0; url={newest}"><title>Patrouille</title></head>\n'
        f'<body><a href="{newest}">neuste Nacht</a></body></html>\n', encoding="utf-8")


def write_images(folder, found):
    for item in found:
        if item.image:
            (folder / f"{item.key}.jpg").write_bytes(item.image)


def preview_rows(shown):
    """(game name, JPEGs of tonight's findings) for every game that has one."""
    rows = ((night.name, [f.image for f in found if f.fresh and f.image][:PREVIEW_PER_GAME]) for night, found in shown)
    return [(name, tiles) for name, tiles in rows if tiles]


def write_preview(folder, shown) -> bool:
    """True when a preview image was written. A failure is noted in every night and never stops the page."""
    try:
        rows = preview_rows(shown)
        if not rows:
            return False
        (folder / "preview.jpg").write_bytes(preview_jpeg(rows))
        return True
    except Exception as error:   # deliberate: the page matters more than the push's picture
        print(f"No preview image: {type(error).__name__}: {error}")
        for night, _ in shown:
            night.missing.append("Vorschaubild")
        return False


def write_night(root: Path, day: date, nights: list[GameNight], store: dict, fetch_png, run_url=None) -> bool:
    """Write the night's page, images and index files; True when a preview image was written."""
    root = Path(root)
    folder = root / day.isoformat()
    folder.mkdir(parents=True, exist_ok=True)
    for stale in folder.glob("*.jpg"):      # a rerun of the day
        stale.unlink()
    shown = [(night, findings(night, store, fetch_png)) for night in sorted(nights, key=lambda n: GAME_ORDER.index(n.game))]
    for _, found in shown:
        write_images(folder, found)
    previewed = write_preview(folder, shown)
    sections = [section(night, found) for night, found in shown]
    older = sum(not item.fresh for _, found in shown for item in found)
    (folder / "index.html").write_text(page(day, sections, older, run_url), encoding="utf-8", errors="replace")
    prune(root, day)
    write_index(root)
    return previewed
