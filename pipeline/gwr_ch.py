"""#530: the federal building register (GWR) -- construction year per existing building, for the Sisseln 1952 layer.

Open Data of the Bundesamt für Statistik, "Gebäude- und Wohnungsregister". Attribution: "GWR © BFS".
A canton's extract (ag.zip ~76 MB, zh.zip ~122 MB) is streamed, never unpacked, and reduced to the buildings that
exist (GSTAT 1004) inside the bbox. Written into cache/gwr/ (gitignored) by

    python pipeline/gwr_ch.py fetch --out cache/gwr/hochrhein.json [--canton ag] [--zip ag.zip]

#1485: `join` matches the rows to a world's footprints and writes {building id: {year, gkat, gklas}}:

    python pipeline/gwr_ch.py join --world world.json --gwr cache/gwr/zuerich.json --out gwr.json

Never called from build_world (offline builds)."""
import argparse
import csv
import io
import json
import sys
import zipfile
from pathlib import Path

import fields_ch
import geo
from era_1952 import MATCH_PAD

BASE_URL = "https://public.madd.bfs.admin.ch"
MEMBER = "gebaeude_batiment_edificio.csv"
EXISTING = "1004"
SOURCE = "GWR © BFS"


def log(msg):
    print(msg, file=sys.stderr, flush=True)


def zip_url(canton):
    """The BFS download of one canton's GWR extract, e.g. zh -> .../zh.zip."""
    return f"{BASE_URL}/{canton.lower()}.zip"


def _int_or_none(text):
    text = (text or "").strip()
    return int(text) if text else None


def parse(lines, lv95_box):
    """Tab-separated GWR building CSV (header first) -> existing buildings inside the LV95 box."""
    emin, nmin, emax, nmax = lv95_box
    items = []
    for r in csv.DictReader(lines, delimiter="\t"):
        if r["GSTAT"] != EXISTING or not r["GKODE"] or not r["GKODN"]:
            continue
        e, n = float(r["GKODE"]), float(r["GKODN"])
        if not (emin <= e <= emax and nmin <= n <= nmax):
            continue
        items.append({"egid": int(r["EGID"]), "E": e, "N": n,
                      "year": _int_or_none(r["GBAUJ"]), "period": _int_or_none(r["GBAUP"]),
                      "gkat": _int_or_none(r.get("GKAT")), "gklas": _int_or_none(r.get("GKLAS"))})
    return items


def _read_zip(source, lv95):
    with zipfile.ZipFile(source) as z, z.open(MEMBER) as raw:
        return parse(io.TextIOWrapper(raw, encoding="utf-8", newline=""), lv95)


def fetch(bbox, out, session=None, zip_path=None, canton="ag"):
    out = Path(out)
    if out.exists():
        n = len(json.loads(out.read_text(encoding="utf-8"))["rows"])
        log(f"gwr: {out} exists ({n} rows), not fetching")
        return n
    lv95 = fields_ch.lv95_bbox(bbox)
    if zip_path is None:
        if session is None:
            import requests
            session = requests.Session()
        url = zip_url(canton)
        log(f"gwr: downloading {url}")
        r = session.get(url, timeout=600)
        r.raise_for_status()
        rows = _read_zip(io.BytesIO(r.content), lv95)
    else:
        rows = _read_zip(zip_path, lv95)
    out.parent.mkdir(parents=True, exist_ok=True)
    tmp = out.with_suffix(".part")
    tmp.write_text(json.dumps({"source": SOURCE, "rows": rows}, ensure_ascii=False), encoding="utf-8")
    tmp.rename(out)
    log(f"gwr: wrote {len(rows)} rows to {out}")
    return len(rows)


def _oldest(rows):
    """Of several register points in one footprint (merged Altstadt houses), the one with the oldest known year."""
    dated = [r for r in rows if r.get("year") is not None]
    pick = min(dated, key=lambda r: r["year"]) if dated else rows[0]
    return {"year": pick.get("year"), "gkat": pick.get("gkat"), "gklas": pick.get("gklas")}


def join_buildings(world, rows):
    """{building id (str): {year, gkat, gklas}} for every footprint holding a register point (+ MATCH_PAD)."""
    from shapely import STRtree
    from shapely.geometry import Point, Polygon
    if not rows:
        return {}
    frame = geo.Frame(world["origin"]["lat"], world["origin"]["lon"])
    xs, zs = frame.lv95_to_game([r["E"] for r in rows], [r["N"] for r in rows])
    tree = STRtree([Point(float(x), float(z)) for x, z in zip(xs, zs)])
    out = {}
    for b in world["buildings"]:
        hits = tree.query(Polygon(b["ring"]).buffer(MATCH_PAD), predicate="contains")
        if len(hits):
            out[str(b["id"])] = _oldest([rows[i] for i in hits])
    return out


def join(world_path, gwr_path, out):
    world = json.loads(Path(world_path).read_text(encoding="utf-8"))
    rows = json.loads(Path(gwr_path).read_text(encoding="utf-8"))["rows"]
    log(f"gwr: matching {len(rows)} register rows to {len(world['buildings'])} footprints")
    matched = join_buildings(world, rows)
    Path(out).write_text(json.dumps({"source": SOURCE, "buildings": matched}, ensure_ascii=False), encoding="utf-8")
    log(f"gwr: {len(matched)} of {len(world['buildings'])} footprints matched -> {out}")
    return len(matched)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    f = sub.add_parser("fetch", help="extract the existing buildings of a lon/lat bbox from a canton's BFS zip")
    f.add_argument("--out", required=True)
    f.add_argument("--bbox", nargs=4, type=float, metavar=("W", "S", "E", "N"), default=geo.DEFAULT_BBOX)
    f.add_argument("--zip", dest="zip_path", help="use a local copy of the canton zip instead of downloading")
    f.add_argument("--canton", default="ag", help="canton code of the BFS extract (ag, zh, ...)")
    j = sub.add_parser("join", help="#1485: match the register rows to a world's footprints")
    j.add_argument("--world", required=True)
    j.add_argument("--gwr", required=True)
    j.add_argument("--out", required=True)
    a = ap.parse_args(argv)
    if a.cmd == "join":
        join(a.world, a.gwr, a.out)
        return 0
    fetch(tuple(a.bbox), a.out, zip_path=a.zip_path, canton=a.canton)
    return 0


if __name__ == "__main__":
    sys.exit(main())
