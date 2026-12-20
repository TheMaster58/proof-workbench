"""Compare pilot runs side by side, from their results folders.

    python compare.py beal=DIR abc=DIR pfr=DIR [...]

Each DIR holds a run's summary.json and proofgraph.json (as on the pilot-results branch).
Prints a Markdown table of what the workbench established for each run. Everything in it
is a count taken from those files; nothing is judged.
"""

from __future__ import annotations

import json
import sys
from collections import Counter
from pathlib import Path


def load(folder: Path) -> dict:
    summary = json.loads((folder / "summary.json").read_text(encoding="utf-8"))
    graph = json.loads((folder / "proofgraph.json").read_text(encoding="utf-8"))
    nodes = graph["nodes"]
    status = Counter(n["status"] for n in nodes)
    findings = Counter((f["severity"], f["check"]) for f in graph["findings"])
    linked = sum(1 for n in nodes if n.get("lean"))
    outside = sum(1 for n in nodes if n.get("mathlib") and not n.get("lean"))
    top = sorted(nodes, key=lambda n: -n["rank"]["score"])[:1]
    return {
        "Lean version": summary["lean_version"],
        "Project declarations": f"{sum(summary['by_kind'].values()):,}",
        "Source lines in declarations": f"{summary['source_lines']:,}",
        "Declarations relying on sorry": len(summary["uses_sorry"]),
        "Non-standard axioms": len(summary["unusual_axioms"]),
        "Main result depends on": f"{summary['main']['depends_on']:,} declarations "
                                  f"({round(100 * summary['main']['share_of_project'])}% of project)",
        "Steps in the mapping": len(nodes),
        "Steps linked to project Lean": linked,
        "Steps citing only outside results": outside,
        "Steps with no Lean at all": status.get("not-formalized", 0),
        "Errors": sum(v for (sev, _), v in findings.items() if sev == "error"),
        "Warnings": sum(v for (sev, _), v in findings.items() if sev == "warning"),
        "  of which link": findings.get(("warning", "link"), 0),
        "  of which graph-diff": findings.get(("warning", "graph-diff"), 0),
        "  of which main-statement": findings.get(("warning", "main-statement"), 0),
        "Step statuses": ", ".join(f"{k} {v}" for k, v in sorted(status.items())),
        "Top-ranked step": f"{top[0].get('label', top[0]['id'])} ({top[0]['rank']['score']})" if top else "",
    }


def main(args: list[str]) -> None:
    runs = {}
    for arg in args:
        name, _, folder = arg.partition("=")
        runs[name] = load(Path(folder))
    rows = list(next(iter(runs.values())))
    print("| | " + " | ".join(runs) + " |")
    print("| --- |" + " --- |" * len(runs))
    for row in rows:
        print(f"| {row} | " + " | ".join(str(r[row]) for r in runs.values()) + " |")


if __name__ == "__main__":
    main(sys.argv[1:])
