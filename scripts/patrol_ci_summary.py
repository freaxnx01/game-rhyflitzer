"""#2645: the nightly patrol's bookkeeping around patrol_shots.py (.github/workflows/patrol.yml), stdlib only.

    patrol_ci_summary.py snapshot <service> <game> <file>      fingerprints the service lists now, as JSON (null: unreadable)
    patrol_ci_summary.py summary  <out> <game> <before-file> [shared]
                                                               markdown for the job summary on stdout (PATROL_SERVICE env,
                                                               PATROL_SHARD env: the job's number)

`out` holds summary.json (one centre) or area-N/summary.json (one per centre of the job). With `shared` (several jobs of one
game run in parallel and post to the same service) the new-fingerprint count would include the other jobs' findings, so the
summary does not claim it; the nightly push counts the night's total.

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


def collect_summaries(out):
    """The job's summary.json files as one dict (keys prefixed with the area folder), or None when there is none."""
    if (out / "summary.json").is_file():
        return json.loads((out / "summary.json").read_text(encoding="utf-8"))
    found = sorted(out.glob("area-*/summary.json"), key=lambda path: int(path.parent.name.split("-")[1]))
    if not found:
        return None
    return {f"{path.parent.name}/{name}": record
            for path in found for name, record in json.loads(path.read_text(encoding="utf-8")).items()}


def black_note(record):
    """", N of M pictures BLACK" for a mode that drew black shots (#2794), else nothing; an older record has no counts."""
    shots, black = record.get("shots") or 0, record.get("black_shots") or 0
    return f", **{black} of {shots} pictures BLACK**" if black else ""


def render(game, summary, before, after, shared=False, shard=None):
    lines = [f"### Patrol {game}" + (f" #{shard}" if shard else ""), ""]
    counts = kind_counts(summary)
    lines.append("Findings per kind: " + (", ".join(f"{k} {n}" for k, n in sorted(counts.items())) if counts else "none"))
    for name, record in sorted(summary.items()):
        lines.append(f"- `{name}`: {record.get('reached_m')} of {record.get('route_m')} m, "
                     f"{'complete' if record.get('completed') else 'incomplete'}, {record.get('seconds')} s" + black_note(record))
    if before is None or after is None:
        lines += ["", "**Warning:** the anomaly service could not be read "
                      f"({'before' if before is None else 'after'} the patrol): new fingerprints are unknown. The patrol itself ran."]
    elif shared:
        lines += ["", "New fingerprints: not counted per job, several jobs of this game run in parallel and post to the same service; "
                      "the nightly push counts the night's total."]
    else:
        new = sorted(set(after) - set(before))
        lines += ["", f"New fingerprints (against the service's state before the patrol): **{len(new)}**"]
        lines += [f"- `{fingerprint}`" for fingerprint in new[:20]]
    return "\n".join(lines)


def main(argv):
    if len(argv) == 5 and argv[1] == "snapshot":
        Path(argv[4]).write_text(json.dumps(listed_fingerprints(argv[2], argv[3], os.environ.get("ANOMALY_TOKEN") or None)), encoding="utf-8")
        return 0
    if len(argv) in (5, 6) and argv[1] == "summary":
        out, game, before_file = Path(argv[2]), argv[3], Path(argv[4])
        summary = collect_summaries(out)
        if summary is None:
            print(f"### Patrol {game}\n\n**No summary.json: the patrol did not finish.**")
            return 0
        service = os.environ.get("PATROL_SERVICE", "")
        before = json.loads(before_file.read_text(encoding="utf-8")) if before_file.is_file() else None
        after = listed_fingerprints(service, game, os.environ.get("ANOMALY_TOKEN") or None) if service else None
        print(render(game, summary, before, after, shared=len(argv) == 6 and argv[5] == "shared", shard=os.environ.get("PATROL_SHARD") or None))
        return 0
    print(__doc__, file=sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv))
