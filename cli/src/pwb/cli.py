"""Command line interface: `pwb build | check | rank | validate | ledger ...`."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any

from . import __version__, ledger
from .summary import format_report, summarize
from .build import InputError, build_proofgraph, load_document
from .schemas import SCHEMA_FILES, schema_errors

SEVERITY_ORDER = {"error": 0, "warning": 1, "info": 2}


def _print_findings(graph: dict[str, Any]) -> tuple[int, int]:
    findings = sorted(graph["findings"], key=lambda f: (SEVERITY_ORDER[f["severity"]], f.get("node", "")))
    errors = sum(1 for f in findings if f["severity"] == "error")
    warnings = sum(1 for f in findings if f["severity"] == "warning")
    for f in findings:
        where = f" [{f['node']}]" if "node" in f else ""
        print(f"{f['severity'].upper():8}{f['check']:16}{where} {f['message']}")
    print(f"\n{errors} error(s), {warnings} warning(s), {len(graph['nodes'])} step(s)")
    return errors, warnings


def cmd_build(args: argparse.Namespace) -> int:
    export = load_document(args.export)
    mapping = load_document(args.mapping)
    graph = build_proofgraph(
        export,
        mapping,
        {"repo": args.repo, "commit": args.commit, "mathlib_rev": args.mathlib_rev, "source_dir": args.source_dir},
        source_root=args.source_root,
    )
    text = json.dumps(graph, indent=2, ensure_ascii=False) + "\n"
    if args.output == "-":
        sys.stdout.write(text)
    else:
        Path(args.output).write_text(text, encoding="utf-8")
        print(f"Wrote {args.output}")
        errors, warnings = _print_findings(graph)
        if args.fail_on == "error" and errors:
            return 1
        if args.fail_on == "warning" and (errors or warnings):
            return 1
    return 0


def _load_graph(path: str) -> dict[str, Any]:
    graph = load_document(path)
    errors = schema_errors("proofgraph", graph)
    if errors:
        raise InputError(f"{path} is not a valid proof graph:\n  " + "\n  ".join(errors))
    return graph


def cmd_check(args: argparse.Namespace) -> int:
    errors, _ = _print_findings(_load_graph(args.proofgraph))
    return 1 if errors else 0


def cmd_rank(args: argparse.Namespace) -> int:
    graph = _load_graph(args.proofgraph)
    nodes = sorted(graph["nodes"], key=lambda n: (-n["rank"]["score"], n["id"]))
    print(f"Attention ranking ({graph['ranking_rules']}), highest first:\n")
    for node in nodes[: args.top]:
        label = node.get("label", node["id"])
        print(f"{node['rank']['score']:5}  {label:24} {node['status']:15} {'; '.join(node['rank']['reasons'])}")
    return 0


def cmd_summary(args: argparse.Namespace) -> int:
    export = load_document(args.export)
    errors = schema_errors("lean-export", export)
    if errors:
        raise InputError(f"{args.export} is not a valid Lean export:\n  " + "\n  ".join(errors))
    report = summarize(export, main=args.main or None, top=args.top)
    print(format_report(report))
    if args.json:
        Path(args.json).write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    missing = report.get("main", {}).get("missing")
    return 1 if missing else 0


def cmd_validate(args: argparse.Namespace) -> int:
    errors = schema_errors(args.kind, load_document(args.file))
    if errors:
        print("\n".join(errors))
        return 1
    print(f"{args.file}: valid {args.kind}")
    return 0


def cmd_ledger_verify(args: argparse.Namespace) -> int:
    report = ledger.verify(args.repo, check_git=args.git)
    for problem in report.problems:
        print(f"PROBLEM  {problem}")
    status = "OK" if report.ok else "FAILED"
    print(f"\nLedger {status}: {report.entries} entr{'y' if report.entries == 1 else 'ies'}, head {report.head or '(empty)'}")
    return 0 if report.ok else 1


def cmd_ledger_append(args: argparse.Namespace) -> int:
    body = load_document(args.body)
    path, entry = ledger.append(args.repo, body, timestamp=args.timestamp)
    print(f"Appended entry {entry['seq']} at {path} ({entry['entry_hash']})")
    return 0


def cmd_ledger_seal(args: argparse.Namespace) -> int:
    review = load_document(args.review)
    salt = args.salt or ledger.new_salt()
    print(json.dumps({"body": {"kind": "sealed", "sealed_hash": ledger.sealed_hash(review, salt)}, "salt": salt}, indent=2))
    print("Keep the salt private until the project is released; the reveal entry needs it.", file=sys.stderr)
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="pwb", description="Proof review workbench")
    parser.add_argument("--version", action="version", version=f"pwb {__version__}")
    sub = parser.add_subparsers(dest="command", required=True)

    p = sub.add_parser("build", help="combine a Lean export and a paper mapping into proofgraph.json")
    p.add_argument("--export", required=True, help="Lean export (JSON) written by the exporter")
    p.add_argument("--mapping", required=True, help="paper mapping (YAML or JSON)")
    p.add_argument("--source-root", help="root of the Lean sources, used to hash declarations the export did not hash")
    p.add_argument("--repo", help="owner/repo of the proof, recorded in the bundle")
    p.add_argument("--commit", help="commit the bundle was built from")
    p.add_argument("--mathlib-rev", help="Mathlib revision the proof was built against")
    p.add_argument("--source-dir", help="folder inside the repo that Lean file paths are relative to (for source links)")
    p.add_argument("-o", "--output", default="proofgraph.json", help="output path, or - for stdout")
    p.add_argument("--fail-on", choices=["error", "warning", "never"], default="error")
    p.set_defaults(func=cmd_build)

    p = sub.add_parser("check", help="print the findings in a proof graph")
    p.add_argument("proofgraph")
    p.set_defaults(func=cmd_check)

    p = sub.add_parser("rank", help="list steps in order of attention needed")
    p.add_argument("proofgraph")
    p.add_argument("--top", type=int, default=20)
    p.set_defaults(func=cmd_rank)

    p = sub.add_parser("summary", help="whole-project report on a Lean export: size, sorry, axioms, main-theorem footprint")
    p.add_argument("--export", required=True)
    p.add_argument("--main", action="append", help="main declaration (repeatable)")
    p.add_argument("--top", type=int, default=10, help="how many of the longest declarations to list")
    p.add_argument("--json", help="also write the report as JSON")
    p.set_defaults(func=cmd_summary)

    p = sub.add_parser("validate", help="check a file against one of the schemas")
    p.add_argument("kind", choices=sorted(SCHEMA_FILES))
    p.add_argument("file")
    p.set_defaults(func=cmd_validate)

    led = sub.add_parser("ledger", help="work with a ledger repo").add_subparsers(dest="ledger_command", required=True)

    p = led.add_parser("verify", help="recompute the hash chain and check every rule")
    p.add_argument("repo", nargs="?", default=".")
    p.add_argument("--git", action="store_true", help="also check git history only ever added entries")
    p.set_defaults(func=cmd_ledger_verify)

    p = led.add_parser("append", help="validate and write the next entry (used by the ledger bot)")
    p.add_argument("repo")
    p.add_argument("--body", required=True, help='JSON with the kind-specific fields, e.g. {"kind": "review", "review": {...}}')
    p.add_argument("--timestamp", help="override the time (UTC, YYYY-MM-DDTHH:MM:SSZ)")
    p.set_defaults(func=cmd_ledger_append)

    p = led.add_parser("seal", help="make a sealed entry body for a private project's review")
    p.add_argument("--review", required=True)
    p.add_argument("--salt")
    p.set_defaults(func=cmd_ledger_seal)

    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    try:
        return args.func(args)
    except (InputError, ledger.LedgerError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
