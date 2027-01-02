#!/usr/bin/env python3
"""#2645: the job matrix of .github/workflows/patrol.yml and the validation of the inputs that shape it, stdlib only.

Env in: GAME (both|zuerich|hochrhein), ZUERICH_CENTRES, HOCHRHEIN_CENTRES ("x,z;x,z;..." in world metres), MODES (comma list
of Zürich facade modes). Out, on stdout for $GITHUB_OUTPUT: `matrix={"include": [{game, shard, centres, modes}, ...]}`; a bad
input prints `::error::...` and exits 1. Without centres a game is one job without centres, as it was before the rotation.
The centres only ever travel through this check and the job's env, never through a shell command line.
"""
import json
import re
import sys

MODES = ("derived", "procedural", "photo")
GAMES = ("zuerich", "hochrhein")
MAX_CENTRES = 12
MAX_SHARDS = {"zuerich": 3, "hochrhein": 1}   # Zürich runs fast (warp 6) and is spread over runners; Hochrhein drives in real time
NUMBER = r"-?\d{1,5}(?:\.\d{1,2})?"
CENTRE = re.compile(rf"{NUMBER},{NUMBER}")


def parse_centres(text):
    """"x,z;x,z" as a list of the strings; an empty text is no centres, anything malformed raises ValueError."""
    if text == "":
        return []
    items = text.split(";")
    if len(items) > MAX_CENTRES:
        raise ValueError(f"at most {MAX_CENTRES} centres per game")
    for item in items:
        if not CENTRE.fullmatch(item):
            raise ValueError(f"centre {item!r} is not x,z in metres")
    return items


def parse_modes(text):
    names = text.split(",") if text else list(MODES)
    if len(set(names)) != len(names) or any(name not in MODES for name in names):
        raise ValueError(f"modes must be a comma list of {', '.join(MODES)}, each at most once")
    return ",".join(names)


def build(game, zuerich_centres, hochrhein_centres, modes):
    if game != "both" and game not in GAMES:
        raise ValueError("unknown game")
    chosen = GAMES if game == "both" else (game,)
    centres = {"zuerich": parse_centres(zuerich_centres), "hochrhein": parse_centres(hochrhein_centres)}
    facade_modes = parse_modes(modes)
    include = []
    for name in chosen:
        shards = max(1, min(MAX_SHARDS[name], len(centres[name])))
        for shard in range(shards):
            include.append({"game": name, "shard": shard + 1, "centres": ";".join(centres[name][shard::shards]),
                            "modes": facade_modes if name == "zuerich" else ""})
    return {"include": include}


def main(env):
    try:
        matrix = build(env.get("GAME", "both"), env.get("ZUERICH_CENTRES", ""), env.get("HOCHRHEIN_CENTRES", ""), env.get("MODES", ""))
    except ValueError as error:
        print(f"::error::{error}")
        return 1
    print("matrix=" + json.dumps(matrix))
    return 0


if __name__ == "__main__":
    import os
    sys.exit(main(os.environ))
