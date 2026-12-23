#!/usr/bin/env python3
"""Contact sheet for facade reference photos (needs Pillow).

CLI: python3 contact_sheet.py <dir>  ->  <dir>/contact.jpg
One row per side (N, E, S, W) with the <side>-<n>.png|jpg files; a side without file gets a grey tile.
"""
import pathlib
import sys

from PIL import Image, ImageDraw

SIDES = ("N", "E", "S", "W")
EXTENSIONS = {".png", ".jpg", ".jpeg"}
TILE = (480, 300)
GAP = 8
LABEL_H = 20
MAX_COLUMNS = 3
BACKGROUND = (40, 40, 40)
EMPTY_TILE = (110, 110, 110)


def files_for_side(folder, side):
    prefix = f"{side}-"
    found = [p for p in folder.iterdir() if p.name.startswith(prefix) and p.suffix.lower() in EXTENSIONS]
    return sorted(found)[:MAX_COLUMNS]


def fit(image, size):
    image = image.convert("RGB")
    image.thumbnail(size)
    tile = Image.new("RGB", size, BACKGROUND)
    tile.paste(image, ((size[0] - image.width) // 2, (size[1] - image.height) // 2))
    return tile


def labelled_tile(path, side):
    if path is None:
        tile = Image.new("RGB", TILE, EMPTY_TILE)
        ImageDraw.Draw(tile).text((TILE[0] // 2 - 5, TILE[1] // 2 - 5), "-", fill=(220, 220, 220))
        label = f"{side}: no photo"
    else:
        with Image.open(path) as image:
            tile = fit(image, TILE)
        label = f"{side}  {path.name}"
    ImageDraw.Draw(tile).text((6, 4), label, fill=(255, 255, 0))
    return tile


def build(folder):
    rows = [files_for_side(folder, side) or [None] for side in SIDES]
    width = MAX_COLUMNS * (TILE[0] + GAP) + GAP
    height = len(SIDES) * (TILE[1] + GAP) + GAP
    sheet = Image.new("RGB", (width, height), BACKGROUND)
    for r, (side, paths) in enumerate(zip(SIDES, rows)):
        for c, path in enumerate(paths):
            sheet.paste(labelled_tile(path, side), (GAP + c * (TILE[0] + GAP), GAP + r * (TILE[1] + GAP)))
    out = folder / "contact.jpg"
    sheet.save(out, quality=88)
    return out


def main(argv):
    if len(argv) != 2 or not pathlib.Path(argv[1]).is_dir():
        sys.exit("usage: contact_sheet.py <dir>")
    print(build(pathlib.Path(argv[1])))


if __name__ == "__main__":
    main(sys.argv)
