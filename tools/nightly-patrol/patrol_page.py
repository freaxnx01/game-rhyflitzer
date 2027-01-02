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
from dataclasses import dataclass, field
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
GROUND = {"meadow": "Wiese, Park", "crop": "Acker", "forest": "Wald", "water": "Wasser"}     # the map's areas, the top one last
MARGIN = 0.08               # of the view's longer side
REF_LENGTH = 8              # hex digits of a finding's key that name it: short enough to say aloud, long enough not to clash in a night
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
    ground: dict = field(default_factory=dict)    # ground-<game>.json: flat rings per GROUND layer, streams as flat lines


@dataclass
class Finding:
    """One group as the page shows it."""
    key: str
    record: dict
    fresh: bool
    back: bool
    explanation: str | None
    image: bytes | None = None                    # JPEG
    game: str = ""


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
                   explanation=explanation, image=screenshot(shown, fetch_png), game=night.game)


def findings(night, store, fetch_png):
    """Returned findings first, then tonight's new ones, then the older open ones."""
    found = (finding(members, night, store, fetch_png) for members in night.groups)
    return sorted((f for f in found if f), key=lambda f: (not f.fresh, not f.back))


# --- what each check looks at ---------------------------------------------------------------------------------------------

# One sentence per kind: what the check measures and from which limit it reports (the limits are those of
# poc/webgpu-zuerich/js/zuerich-patrol-checks.js THRESHOLDS and patrolchecks.js PATROL_LIMITS). The kinds share names across the
# games with different meanings (`road`, `water`), hence one table per game. A test compares the key sets with the JS files.
KINDS = {
    "zuerich": {
        "floating": "Das Haus schwebt: Der Wandfuss steht mehr als 0.5 m über dem tiefsten gezeichneten Boden entlang der Hauswände.",
        "roof": "Das Dach schwebt: Entweder werden die Wände darunter gar nicht gezeichnet, oder der tiefste Punkt des "
                "Dachs steht mehr als 0.3 m über der niedrigsten Wandoberkante.",
        "buried": "Das Gelände steckt in den Fenstern: An einer Hauswand liegt der gezeichnete Boden mehr als 1.5 m über dem Punkt, "
                  "an dem die Fensterreihe beginnt (von der Strassenhöhe aus gerechnet).",
        "streetGap": "Das Erdgeschoss hängt über der Strasse: Die Höhe, von der aus die Stockwerke gezeichnet werden, "
                     "liegt mehr als 0.5 m über dem tiefsten Boden entlang der Strassenwand.",
        "water": "Boden ragt aus dem Wasser: An einem Punkt mindestens 3 m vom Ufer entfernt steht das gezeichnete Gelände "
                 "mehr als 0.3 m über der Wasserfläche.",
        "houseInWater": "Das Haus steht im Wasser: Der Wandfuss eines Hauses, dessen Mitte im Wasser liegt, "
                        "ist mehr als 0.2 m unter dem Wasserspiegel.",
        "bridgeStep": "Stufe an der Brücke: Das Ende eines Brückendecks steht mehr als 0.4 m über oder unter der Strasse "
                      "bzw. dem nächsten Brückenstück, auf das es trifft.",
        "road": "Strasse und Gelände passen nicht zusammen: Der Rand einer Strasse (keine Brücke) liegt mehr als 1.5 m "
                "über oder unter dem gezeichneten Gelände.",
        "tunnelRoad": "Strasse oder Gleis im Tunnel gezeichnet: Eine Linie läuft mehr als 10 m vom Tunneleingang entfernt "
                      "in einer Tunnelröhre, über der das Gelände weggeschnitten ist, und hängt dort über dem offenen Einschnitt.",
        "lamp": "Laterne mitten auf der Strasse: Der Fuss einer Laterne steht mehr als 0.3 m tief in einer gezeichneten Fahrbahn.",
        "fall": "Das Auto ist mehr als 1 m unter den Boden gesunken, oder es ist nach einem Flug mehr als 1 m tiefer "
                "gelandet als am höchsten Punkt des Flugs.",
        "sunk": "Das Auto steckt im Gelände: Sein Mittelpunkt liegt mehr als 1 m unter dem gezeichneten Boden "
                "(nicht in Tunnelröhren und nicht auf grobem Gelände).",
        "sinking": "Das Auto versinkt: Eine Ecke des Autos liegt mehr als 0.25 m unter dem gezeichneten Boden, und dabei steckt "
                   "auch wirklich die Karosserie (mehr als 5 cm) oder ein Rad (mehr als 20 cm) im Boden.",
        "stuck": "Das Auto kam nicht weiter: Der Autopilot fuhr, aber das Auto bewegte sich 3 Sekunden lang nicht weiter als 1.5 m. "
                 "Dafür gibt es keinen Messwert.",
        "roadThroughBuilding": "Die Strasse läuft durch ein Haus: Die Mittellinie einer befahrbaren Strasse liegt mindestens 1 m tief im "
                               "Grundriss eines Hauses. Das Auto bleibt dort an der Hauswand stehen.",
        "pierTilt": "Der Brückenpfeiler ist schief oder eine breite Platte: Seine Oberkante steht mehr als 0.3 m seitlich "
                    "neben der Unterkante, oder eine Seite ist breiter als 2.5 m oder als der Pfeiler hoch ist.",
        "waterOverRail": "Wasser über dem Gleis: Eine Wasserfläche steht mehr als 5 cm höher als ein Gleis am Boden "
                         "(Gleise auf Platten und in Häusern zählen nicht).",
        "terrainOverRail": "Gelände über dem Gleis: Auf mindestens zwei Messpunkten in Folge steht der Boden mehr als 0.3 m "
                           "über der Gleismitte oder mehr als 0.5 m über einem Schwellenende.",
        "waterSliver": "Wasser auf trockenem Boden: Ein Dreieck der gezeichneten Wasserfläche liegt mit seinem Mittelpunkt "
                       "ausserhalb des Ufers. Dafür gibt es keine Grenze, ein einziges Dreieck genügt.",
        "landmarkFloat": "Das Wahrzeichen schwebt: Sein Fuss steht mehr als 0.5 m über dem tiefsten gezeichneten Boden unter ihm.",
        "landmarkBuried": "Das Wahrzeichen steckt im Gelände: Seine Spitze ragt weniger als 15 m über den höchsten Boden unter ihm, "
                          "oder sein Fuss liegt mehr als 20 m unter dem tiefsten (ausser im Wasser).",
        "houseInTube": "Das Haus ragt in die Tunnelröhre: Der Wandfuss liegt tiefer als die Oberkante einer Strassentunnel-Röhre "
                       "unter dem Grundriss, schon um wenige Zentimeter.",
        "cuttingEnd": "Ein Einschnitt (Strasse zwischen Stützmauern) endet mit einer Stufe: An seinem freien Ende springt die "
                      "Mauerkrone auf den ersten 12 m um mehr als 1 m pro Meter aus dem Boden.",
        "wallMissing": "Die Stützmauer fehlt: Neben einer befahrbaren Strasse steigt der Boden steil um mindestens 3 m an (ein "
                       "gewöhnlicher Hang zählt nicht), und auf mindestens 12 m Länge ist dort weder Mauer noch Tunnelröhre.",
        "terrainOverRoad": "Gelände über der Fahrbahn: Der gezeichnete Boden steht innerhalb der Fahrbahnbreite "
                           "mehr als 0.5 m über der gezeichneten Strasse.",
        "wallFree": "Die Mauer steht frei: Eine mindestens 6 m hohe Stützmauer ist auf weniger als 4 m Länge annähernd voll "
                    "hoch, oder beide Enden laufen frei aus und sie ist höher als 40 % ihrer Länge.",
        "wallGap": "Die Mauer hat eine Lücke: Die Fusspunkte zweier Stützmauern liegen weniger als 1.5 m auseinander, "
                   "beide sind dort mindestens 3 m hoch, und sie gehen nicht ineinander über.",
        "wallEndJump": "Das Mauerende springt: Bei einem abgeschnittenen Ende (an Haus, Tunnel oder Strassenende) steigt die "
                       "Mauerkrone auf den ersten 12 m um mehr als 2 m pro Meter aus dem Boden.",
        "roadCrossfall": "Die Strasse hängt quer: Die beiden Fahrbahnränder liegen um mehr als 10 cm pro Meter Breite "
                         "verschieden hoch, auf mindestens 6 m Länge.",
        "roadEdge": "Der Strassenrand passt nicht zum Boden: Der gezeichnete Rand steht mehr als 1 m über dem Boden daneben "
                    "und ebenso über dem Boden direkt darunter.",
        "roadBump": "Buckel in der Fahrbahn: Die Mittellinie steht mehr als 2 m über oder unter der Verbindung der Punkte "
                    "6 m davor und dahinter, oder zwei Fahrbahnen liegen mehr als 1 m übereinander.",
    },
    "hochrhein": {
        "house": "Das Haus schwebt: Sein Sockel steht mehr als 0.5 m über dem tiefsten Gelände entlang des Rechtecks um das Haus.",
        "water": "Boden ragt aus dem Wasser: Das Gelände steht mehr als 0.3 m über der Wasserfläche "
                 "(nicht unter Brücken und Dämmen).",
        "deck": "Stufe an der Brücke: Das Ende eines Brückendecks steht mehr als 0.4 m über oder unter der Strasse, auf die es trifft.",
        "road": "Gras über der Strasse: Die Wiese ist mehr als 0.15 m höher gezeichnet als die Strasse darunter.",
        "roadGap": "Die Strasse hängt über dem Boden: Ihr Rand steht mehr als 0.3 m über dem Boden daneben.",
        "fall": "Das Auto ist nach einem Flug mehr als 1 m tiefer gelandet als am höchsten Punkt des Flugs.",
        "sunk": "Das Auto steckt im Gelände: Eine Ecke der Karosserie liegt mehr als 0.25 m unter dem Boden.",
        "stuck": "Das Auto kam nicht weiter, obwohl der Fahrer fuhr. Dafür gibt es keinen Messwert.",
    },
}

# The German line of a Hochrhein finding, whose own text is English. `{v}` is the value with one decimal.
HOCHRHEIN_LINES = {
    "house": "Haus schwebt: Wand endet {v} m über dem Boden",
    "water": "Boden ragt {v} m aus dem Wasser",
    "deck": "Stufe von {v} m zwischen Brücke und Strasse",
    "road": "Gras liegt {v} m über der Strasse",
    "roadGap": "Strassenrand hängt {v} m über dem Boden daneben",
    "fall": "Auto stürzte {v} m",
    "sunk": "Auto steckt {v} m im Boden",
    "stuck": "Auto kommt nicht weiter",
}


def finding_text(found):
    """What the finding says: Hochrhein's line from kind and value, else the record's own text (Zürich's is German already)."""
    record = found.record
    line = HOCHRHEIN_LINES.get(record.get("kind")) if found.game == "hochrhein" else None
    value = record.get("value")
    usable = isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)
    if line is None or not (usable or "{v}" not in line):
        return str(record.get("text") or "")
    return line.format(v=f"{abs(value):.1f}" if usable else "")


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


def flat_path(lines, close=""):
    return "".join("M" + "L".join(f"{x} {z}" for x, z in zip(line[::2], line[1::2])) + close for line in lines)


def ground_paths(ground):
    """The coloured areas below the roads, and the streams."""
    areas = "".join(f'<path class="ground {name}" d="{flat_path(ground[name], "Z")}"/>' for name in GROUND if ground.get(name))
    streams = f'<path class="stream" d="{flat_path(ground["stream"])}"/>' if ground.get("stream") else ""
    return areas + streams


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
    title = escape(f"{found.record.get('kind')}: {finding_text(found)}")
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
            f'aria-label="Karte {escape(night.name)}">{ground_paths(night.ground)}{paths}{areas}{spots}'
            '<g class="mark"></g></svg>')


# --- the page -----------------------------------------------------------------------------------------------------------

def article(found):
    record = found.record
    badge = '<b class="badge back">wieder da</b>' if found.back else '<b class="badge">neu</b>' if found.fresh else ""
    patrol_text = escape(finding_text(found))
    ref = found.key[:REF_LENGTH]
    picture = (f'<img src="{found.key}.jpg" loading="lazy" alt="Screenshot zum Fund">' if found.image
               else '<p class="note">kein Bild</p>')
    explanation = (f"<p>{escape(found.explanation)}</p>" if found.explanation
                   else '<p class="note">noch nicht erklärt</p>')      # the summary already has the patrol's line
    check = KINDS.get(found.game, {}).get(record.get("kind"))
    checked = f'<p class="note">Geprüft wird: {escape(check)}</p>' if check else ""
    classes = "finding" if found.fresh else "finding older"
    return (f'<details class="{classes}" id="f-{found.key}"><summary>{badge}<span class="kind">'
            f'{escape(str(record.get("kind")))}</span> {patrol_text} <code class="ref">{ref}</code>'
            f'<button type="button" class="copy" data-ref="{ref}">kopieren</button></summary>'
            f"{picture}{explanation}{checked}</details>")


def legend(night):
    unknown = '<span class="key unknown">besucht, Spur unbekannt</span>' if night.unknown_areas else ""
    ground = "".join(f'<span class="key area {name}">{label}</span>' for name, label in GROUND.items() if night.ground.get(name))
    return ('<p class="legend"><span class="key tonight">diese Nacht</span><span class="key earlier">früher gefahren</span>'
            f'<span class="key rest">offen</span>{unknown}{ground}</p>')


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
:root{color-scheme:dark;--land:#343a3c;--meadow:#46603d;--crop:#6d6238;--forest:#1f4a2e;--water:#1f6fb5;
--rest:#aab0ba;--earlier:#ff9be0;--tonight:#22e0ff;--mark:#ffe14d}
body{margin:0;padding:16px;background:#14161c;color:#e8e9ee;font:15px/1.45 system-ui,sans-serif}
h1{font-size:1.4rem;margin:0 0 8px}h2{margin:24px 0 4px}p{margin:6px 0}a{color:#8fd8e8}
nav{display:flex;gap:16px;flex-wrap:wrap}label{display:inline-block;margin-top:8px;cursor:pointer}
.columns{display:grid;grid-template-columns:minmax(0,1fr);gap:16px}
@media (min-width:1000px){.columns{grid-template-columns:minmax(0,3fr) minmax(0,2fr)}.list{max-height:85vh;overflow:auto}}
svg{display:block;width:100%;height:70vh;background:var(--land);border-radius:8px;touch-action:none;cursor:grab}
path,circle{vector-effect:non-scaling-stroke}
path{fill:none;stroke-linecap:round;stroke-linejoin:round}
path.rest{stroke:var(--rest);stroke-width:1}path.earlier{stroke:var(--earlier);stroke-width:2}path.tonight{stroke:var(--tonight);stroke-width:3.5}
.meadow{--c:var(--meadow)}.crop{--c:var(--crop)}.forest{--c:var(--forest)}.water{--c:var(--water)}
path.ground{fill:var(--c);stroke:var(--c);stroke-width:.7}path.stream{stroke:var(--water);stroke-width:1.5}
@media (max-width:600px){path.earlier{stroke-width:1.5}path.tonight{stroke-width:2.2}}
circle.unknown{fill:none;stroke:#c9b458;stroke-width:1.5;stroke-dasharray:6 5}
circle.spot{stroke:#fff;stroke-width:2;fill:#ff4d5e;cursor:pointer}circle.spot.back{fill:#ff9f1c}circle.spot.older{fill:#8a7fb8}
.mark{pointer-events:none}.mark .ring{fill:none;stroke:var(--mark);stroke-width:4}.mark .spot{stroke:var(--mark)}
@media (prefers-reduced-motion:no-preference){.mark .ring{animation:blink .35s 4 alternate}}@keyframes blink{to{opacity:.15}}
button{font:inherit;color:inherit;background:#262a35;border:1px solid #444a5a;border-radius:6px;padding:4px 12px;margin-right:8px}
.legend{display:flex;flex-wrap:wrap;gap:14px;font-size:.85rem}
.key::before{content:"";display:inline-block;width:18px;height:4px;margin-right:6px;vertical-align:middle}
.key.tonight::before{background:var(--tonight)}.key.earlier::before{background:var(--earlier)}.key.rest::before{background:var(--rest)}
.key.area::before{height:12px;border-radius:3px;background:var(--c)}
.key.unknown::before{height:0;border-top:2px dashed #c9b458}
details{background:#1e212b;border-radius:8px;padding:8px 10px;margin-bottom:8px;overflow-wrap:anywhere}
details:target{outline:2px solid var(--tonight)}details.selected{outline:2px solid var(--mark)}summary{cursor:pointer}img{display:block;max-width:100%;height:auto;margin-top:8px}
.kind{color:#9aa0ae}.badge{background:#ff4d5e;color:#fff;border-radius:4px;padding:0 6px;margin-right:6px;font-size:.8rem}
.badge.back{background:#ff9f1c;color:#1b1e27}.note{color:#9aa0ae;font-style:italic}.missing{color:#ff9f1c}
.ref{color:#8fd8e8;margin-left:6px}button.copy{padding:0 8px;margin:0 0 0 6px;font-size:.8rem}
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

  var maps = [];                    // one function per map: marks this finding's dot, or none

  function select(entry) {
    document.querySelectorAll("details.selected").forEach(function (other) { other.classList.remove("selected"); });
    if (entry) entry.classList.add("selected");
    maps.forEach(function (mark) { mark(entry && entry.id); });
  }

  // Opens the finding with this id, shows the older ones when it is one, and scrolls to it; an unknown id does nothing.
  function reveal(id) {
    var entry = document.getElementById(id);
    if (!entry || entry.tagName !== "DETAILS") return;
    entry.open = true;
    if (entry.classList.contains("older")) document.getElementById("show-older").checked = true;
    entry.scrollIntoView({ block: "nearest" });
    select(entry);
  }
  function revealHash() {
    var id;
    try { id = decodeURIComponent(location.hash.slice(1)); } catch (e) { return; }   // a malformed escape is no finding
    if (/^f-[0-9a-f]{16}$/.test(id)) reveal(id);
  }
  window.addEventListener("hashchange", revealHash);

  // A click on a finding marks its dot; closing the finding takes the mark away. The entry toggles only after the click.
  document.addEventListener("click", function (e) {
    var entry = e.target.closest && e.target.closest("details.finding");
    if (!entry || e.target.closest("button.copy")) return;
    if (!(e.target.closest("summary") && entry.open)) select(entry);
    else if (entry.classList.contains("selected")) select(null);
  });

  document.addEventListener("click", function (e) {
    var button = e.target.closest && e.target.closest("button.copy");
    if (!button) return;
    e.preventDefault();             // a click in a summary would toggle the entry
    function say(text) { button.textContent = text; setTimeout(function () { button.textContent = "kopieren"; }, 1500); }
    if (!navigator.clipboard) return say("ging nicht");
    navigator.clipboard.writeText(button.dataset.ref).then(function () { say("kopiert"); }, function () { say("ging nicht"); });
  });

  document.querySelectorAll("svg").forEach(function (svg) {
    var box, pointers = new Map(), moved = 0, mark = svg.querySelector(".mark");
    function show(next) {
      box = next;
      svg.setAttribute("viewBox", box.join(" "));
      var size = svg.getBoundingClientRect(), metres = Math.max(box[2] / size.width, box[3] / size.height);
      svg.querySelectorAll("circle.spot").forEach(function (c) { c.setAttribute("r", 8 * metres); });
      svg.querySelectorAll("circle.ring").forEach(function (c) { c.setAttribute("r", 17 * metres); });
    }
    // Puts a ringed copy of the finding's dot on top of the others, and moves the map there when the dot is out of sight.
    maps.push(function (id) {
      var dot = id && svg.querySelector('a[href="#' + id + '"] circle'), ring;
      mark.replaceChildren();
      if (!dot) return;
      ring = dot.cloneNode(false);
      ring.setAttribute("class", "ring");
      mark.append(ring, dot.cloneNode(true));
      var x = Number(dot.getAttribute("cx")), y = Number(dot.getAttribute("cy"));
      var at = new DOMPoint(x, y).matrixTransform(svg.getScreenCTM()), frame = svg.getBoundingClientRect(), edge = 24;
      var seen = at.x > frame.left + edge && at.x < frame.right - edge && at.y > frame.top + edge && at.y < frame.bottom - edge;
      show(seen ? box : [x - box[2] / 2, y - box[3] / 2, box[2], box[3]]);
    });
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
      else if (spot) reveal(spot.getAttribute("href").slice(1));
    });
    svg.closest(".map").querySelectorAll("button[data-view]").forEach(function (button) {
      button.addEventListener("click", function () { view(button.dataset.view); });
    });
    window.addEventListener("resize", function () { show(box); });
    view("fit");
  });
  revealHash();                     // last: it marks the dot on a map that is set up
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
