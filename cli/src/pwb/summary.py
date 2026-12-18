"""A whole-project report on a Lean export, independent of any paper mapping.

Useful on a first look at a large AI release: how big it is, whether anything
relies on sorry or unusual axioms, and how much of the project the main
theorem actually depends on.
"""

from __future__ import annotations

from collections import Counter, deque
from typing import Any

from .checks import SORRY_AXIOM, STANDARD_AXIOMS


# Definitions Lean generates for every inductive type or structure.
GENERATED_SUFFIXES = frozenset(
    {"casesOn", "recOn", "rec", "noConfusion", "noConfusionType", "below", "brecOn", "binductionOn", "ibelow", "ctorIdx"}
)


def _lines(decl: dict[str, Any]) -> int:
    if "line_start" in decl and "line_end" in decl:
        return decl["line_end"] - decl["line_start"] + 1
    return 0


def project_closure(decls: dict[str, dict[str, Any]], roots: list[str]) -> set[str]:
    """Project declarations reachable from `roots` through statement and proof dependencies."""
    seen = {r for r in roots if r in decls}
    queue = deque(seen)
    while queue:
        decl = decls[queue.popleft()]
        for dep in list(decl["type_deps"]) + list(decl["value_deps"]):
            if dep in decls and dep not in seen:
                seen.add(dep)
                queue.append(dep)
    return seen


def summarize(export: dict[str, Any], main: list[str] | None = None, top: int = 10) -> dict[str, Any]:
    decls = {d["name"]: d for d in export["declarations"]}
    kinds = Counter(d["kind"] for d in decls.values())
    sorry = sorted(n for n, d in decls.items() if d["uses_sorry"] or SORRY_AXIOM in d["axioms"])
    unusual = {
        n: sorted(set(d["axioms"]) - STANDARD_AXIOMS - {SORRY_AXIOM})
        for n, d in decls.items()
        if set(d["axioms"]) - STANDARD_AXIOMS - {SORRY_AXIOM}
    }
    all_axioms = sorted({a for d in decls.values() for a in d["axioms"]})
    written = [
        d
        for d in decls.values()
        if d["kind"] in {"theorem", "definition", "opaque"} and d["name"].rsplit(".", 1)[-1] not in GENERATED_SUFFIXES
    ]
    longest = sorted(written, key=lambda d: (-_lines(d), d["name"]))[:top]

    report: dict[str, Any] = {
        "root_module": export["root_module"],
        "lean_version": export.get("lean_version"),
        "declarations": len(decls),
        "by_kind": dict(sorted(kinds.items())),
        "source_lines": sum(_lines(d) for d in decls.values()),
        "axioms_used": all_axioms,
        "uses_sorry": sorry,
        "unusual_axioms": unusual,
        "longest": [{"name": d["name"], "lines": _lines(d), "file": d.get("file") or d.get("module", "")} for d in longest],
    }
    if main:
        missing = [m for m in main if m not in decls]
        closure = project_closure(decls, main)
        report["main"] = {
            "names": main,
            "missing": missing,
            "depends_on": len(closure),
            "share_of_project": round(len(closure) / len(decls), 3) if decls else 0,
            "not_needed": len(decls) - len(closure),
            "uses_sorry": sorted(n for n in closure if n in sorry),
            "unusual_axioms": {n: unusual[n] for n in sorted(closure) if n in unusual},
        }
    return report


def format_report(report: dict[str, Any]) -> str:
    out = [
        f"Project {report['root_module']} (Lean {report['lean_version'] or '?'})",
        f"  declarations: {report['declarations']}  "
        + ", ".join(f"{k} {v}" for k, v in report["by_kind"].items()),
        f"  source lines in declarations: {report['source_lines']}",
        f"  axioms used anywhere: {', '.join(report['axioms_used']) or 'none'}",
        f"  declarations relying on sorry: {len(report['uses_sorry'])}",
        f"  declarations with non-standard axioms: {len(report['unusual_axioms'])}",
    ]
    for name in report["uses_sorry"][:20]:
        out.append(f"    sorry: {name}")
    for name, axioms in list(report["unusual_axioms"].items())[:20]:
        out.append(f"    axioms: {name}: {', '.join(axioms)}")
    if "main" in report:
        m = report["main"]
        out.append(f"Main result: {', '.join(m['names'])}")
        if m["missing"]:
            out.append(f"  NOT FOUND in export: {', '.join(m['missing'])}")
        out.append(
            f"  depends on {m['depends_on']} project declarations "
            f"({m['share_of_project']:.0%} of the project; {m['not_needed']} are not needed for it)"
        )
        out.append(f"  relies on sorry: {len(m['uses_sorry'])}; non-standard axioms: {len(m['unusual_axioms'])}")
    out.append("Longest declarations:")
    for item in report["longest"]:
        out.append(f"  {item['lines']:6}  {item['name']}  ({item['file']})")
    return "\n".join(out)
