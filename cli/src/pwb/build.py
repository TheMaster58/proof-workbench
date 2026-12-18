"""Combine a Lean export and a paper mapping into a checked, ranked proof graph."""

from __future__ import annotations

import copy
import json
from pathlib import Path
from typing import Any

import yaml

from . import checks, ranking
from .hashing import hash_value, sha256_hex
from .schemas import schema_errors


class InputError(Exception):
    """An input file is missing, unreadable or does not match its schema."""


def load_document(path: str | Path) -> Any:
    path = Path(path)
    try:
        text = path.read_text(encoding="utf-8")
    except OSError as exc:
        raise InputError(f"{path}: {exc.strerror}") from exc
    try:
        if path.suffix.lower() in {".yaml", ".yml"}:
            return yaml.safe_load(text)
        return json.loads(text)
    except (yaml.YAMLError, json.JSONDecodeError) as exc:
        raise InputError(f"{path}: not valid {'YAML' if path.suffix.lower() in {'.yaml', '.yml'} else 'JSON'}: {exc}") from exc


def _require_valid(kind: str, document: Any, label: str) -> None:
    errors = schema_errors(kind, document)
    if errors:
        raise InputError(f"{label} does not match the {kind} schema:\n  " + "\n  ".join(errors))


def module_file(module: str) -> str:
    return module.replace(".", "/") + ".lean"


def fill_hashes(export: dict[str, Any], source_root: str | Path | None) -> dict[str, Any]:
    """Return a copy of `export` where every declaration has statement_hash and proof_hash.

    The Lean exporter cannot compute SHA-256 itself, so it reports each
    declaration's module and line range; the proof hash is then the hash of
    exactly the source lines a reviewer reads.
    """
    out = copy.deepcopy(export)
    cache: dict[Path, list[str]] = {}
    for decl in out["declarations"]:
        if "statement_hash" not in decl:
            decl["statement_hash"] = sha256_hex(decl["statement"].encode("utf-8"))
        if "file" not in decl and decl.get("module"):
            decl["file"] = module_file(decl["module"])
        if "proof_hash" in decl:
            continue
        if source_root is None or not all(k in decl for k in ("file", "line_start", "line_end")):
            raise InputError(
                f"Declaration '{decl['name']}' has no proof_hash; pass --source-root and make sure the export "
                "records its module (or file) and line range"
            )
        path = Path(source_root) / decl["file"]
        if path not in cache:
            try:
                cache[path] = path.read_text(encoding="utf-8").splitlines(keepends=True)
            except OSError as exc:
                raise InputError(f"Cannot read source for '{decl['name']}': {path}: {exc.strerror}") from exc
        lines = cache[path][decl["line_start"] - 1 : decl["line_end"]]
        if len(lines) != decl["line_end"] - decl["line_start"] + 1:
            raise InputError(f"Line range {decl['line_start']}-{decl['line_end']} of '{decl['name']}' is outside {path}")
        decl["proof_hash"] = sha256_hex("".join(lines).encode("utf-8"))
    return out


def make_context(export: dict[str, Any], mapping: dict[str, Any]) -> checks.Context:
    decls = {d["name"]: d for d in export["declarations"]}
    nodes: dict[str, dict[str, Any]] = {}
    order: list[str] = []
    for raw in mapping["nodes"]:
        node = {"uses": [], "lean": [], "mathlib": [], **raw}
        if node["id"] in nodes:
            raise InputError(f"Mapping defines step '{node['id']}' twice")
        nodes[node["id"]] = node
        order.append(node["id"])
    owner: dict[str, str] = {}
    for nid in order:
        for name in nodes[nid]["lean"]:
            owner.setdefault(name, nid)
    return checks.Context(
        nodes=nodes,
        order=order,
        decls=decls,
        owner=owner,
        main=mapping["main"],
        main_statement=mapping.get("main_statement"),
    )


def node_status(ctx: checks.Context, nid: str) -> str:
    node = ctx.nodes[nid]
    if node["lean"]:
        if any(name not in ctx.decls for name in node["lean"]):
            return "broken-link"
        if any(ctx.decls[n]["uses_sorry"] or checks.SORRY_AXIOM in ctx.decls[n]["axioms"] for n in node["lean"]):
            return "uses-sorry"
        return "lean-checked"
    if node["mathlib"]:
        return "mathlib"
    return "not-formalized"


def content_hash(ctx: checks.Context, nid: str) -> str:
    """Hash of everything a reviewer looks at for this step. Sign-offs bind to it."""
    node = ctx.nodes[nid]
    lean = []
    for name in sorted(node["lean"]):
        decl = ctx.decls.get(name)
        lean.append(
            {
                "name": name,
                "statement_hash": decl["statement_hash"] if decl else None,
                "proof_hash": decl["proof_hash"] if decl else None,
            }
        )
    return hash_value(
        {
            "id": nid,
            "kind": node["kind"],
            "text": node["text"],
            "lean": lean,
            "mathlib": sorted(node["mathlib"]),
        }
    )


def _lean_entry(ctx: checks.Context, name: str) -> dict[str, Any]:
    decl = ctx.decls.get(name)
    if decl is None:
        return {"name": name, "found": False}
    entry: dict[str, Any] = {
        "name": name,
        "found": True,
        "statement": decl["statement"],
        "uses_sorry": bool(decl["uses_sorry"] or checks.SORRY_AXIOM in decl["axioms"]),
        "axioms": sorted(decl["axioms"]),
    }
    for key in ("file", "line_start", "line_end"):
        if key in decl:
            entry[key] = decl[key]
    return entry


def build_proofgraph(
    export: dict[str, Any],
    mapping: dict[str, Any],
    source: dict[str, str] | None = None,
    source_root: str | Path | None = None,
) -> dict[str, Any]:
    _require_valid("lean-export", export, "Lean export")
    _require_valid("mapping", mapping, "Mapping")

    export = fill_hashes(export, source_root)
    ctx = make_context(export, mapping)
    findings = checks.run_all(ctx)
    statuses = {nid: node_status(ctx, nid) for nid in ctx.order}
    ranks = ranking.rank(ctx, statuses, findings)

    nodes_out = []
    for nid in ctx.order:
        node = ctx.nodes[nid]
        out: dict[str, Any] = {
            "id": nid,
            "kind": node["kind"],
            "text": node["text"],
            "uses": list(node["uses"]),
            "lean": [_lean_entry(ctx, name) for name in node["lean"]],
            "mathlib": list(node["mathlib"]),
            "content_hash": content_hash(ctx, nid),
            "status": statuses[nid],
            "rank": ranks[nid],
        }
        if "label" in node:
            out["label"] = node["label"]
        nodes_out.append(out)

    src: dict[str, str] = {}
    for key in ("lean_version", "mathlib_rev"):
        if key in export:
            src[key] = export[key]
    src.update({k: v for k, v in (source or {}).items() if v})

    graph: dict[str, Any] = {
        "format": "pwb-proofgraph",
        "version": 1,
        "main": ctx.main,
        "ranking_rules": ranking.RULES_VERSION,
        "nodes": nodes_out,
        "findings": [f.to_json() for f in findings],
    }
    if src:
        graph["source"] = src
    if mapping.get("paper"):
        graph["paper"] = mapping["paper"]

    errors = schema_errors("proofgraph", graph)
    if errors:  # a bug in this package, not in the user's input
        raise RuntimeError("Built proof graph does not match its own schema:\n  " + "\n  ".join(errors))
    return graph
