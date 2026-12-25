"""#2645: the nightly patrol's bookkeeping around patrol_shots.py (.github/workflows/patrol.yml), stdlib only.

    patrol_ci_summary.py snapshot <service> <game> <file>      fingerprints the service lists now, as JSON (null: unreadable)
    patrol_ci_summary.py summary  <out> <game> <before-file>   markdown for the job summary on stdout (PATROL_SERVICE env)

`snapshot` never fails: a dead service, a 401 or a dropped connection write `null`, and the summary says "unknown"
instead of claiming zero new findings. The token comes from the ANOMALY_TOKEN env only, never an argument.
"""
import http.client
import json
import os
import sys
from pathlib import Path
from urllib import request as urlrequest
from urllib.parse import quote


def listed_fingerprints(service, game, token, timeout=15):
    """The service's fingerprints for `game`, or None when it cannot be read."""
    headers = {"Authorization": f"Bearer {token}"} if token else {}
    try:
        with urlrequest.urlopen(urlrequest.Request(f"{service}/reports?game={quote(game)}", headers=headers), timeout=timeout) as answer:
            return sorted({record["fingerprint"] for record in json.loads(answer.read().decode("utf-8"))})
    except (OSError, http.client.HTTPException, ValueError, KeyError, TypeError):
        return None


def kind_counts(summary):
    """Findings per kind over every mode and loop of summary.json."""
    total = {}
    for record in summary.values():
        for kind, number in (record.get("counts") or {}).items():
            total[kind] = total.get(kind, 0) + number
    return total


def render(game, summary, before, after):
    lines = [f"### Patrol {game}", ""]
    counts = kind_counts(summary)
    lines.append("Findings per kind: " + (", ".join(f"{k} {n}" for k, n in sorted(counts.items())) if counts else "none"))
    for name, record in sorted(summary.items()):
        lines.append(f"- `{name}`: {record.get('reached_m')} of {record.get('route_m')} m, "
                     f"{'complete' if record.get('completed') else 'incomplete'}, {record.get('seconds')} s")
    if before is None or after is None:
        lines += ["", "**Warning:** the anomaly service could not be read "
                      f"({'before' if before is None else 'after'} the patrol): new fingerprints are unknown. The patrol itself ran."]
    else:
        new = sorted(set(after) - set(before))
        lines += ["", f"New fingerprints (against the service's state before the patrol): **{len(new)}**"]
        lines += [f"- `{fingerprint}`" for fingerprint in new[:20]]
    return "\n".join(lines)


def main(argv):
    if len(argv) == 5 and argv[1] == "snapshot":
        Path(argv[4]).write_text(json.dumps(listed_fingerprints(argv[2], argv[3], os.environ.get("ANOMALY_TOKEN") or None)), encoding="utf-8")
        return 0
    if len(argv) == 5 and argv[1] == "summary":
        out, game, before_file = Path(argv[2]), argv[3], Path(argv[4])
        summary_file = out / "summary.json"
        if not summary_file.is_file():
            print(f"### Patrol {game}\n\n**No summary.json: the patrol did not finish.**")
            return 0
        service = os.environ.get("PATROL_SERVICE", "")
        before = json.loads(before_file.read_text(encoding="utf-8")) if before_file.is_file() else None
        after = listed_fingerprints(service, game, os.environ.get("ANOMALY_TOKEN") or None) if service else None
        print(render(game, json.loads(summary_file.read_text(encoding="utf-8")), before, after))
        return 0
    print(__doc__, file=sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv))
