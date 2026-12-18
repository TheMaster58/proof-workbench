"""Deterministic checks on a paper mapping plus a Lean export.

Nothing here uses AI or heuristics about meaning: every finding is something a
program can establish for certain (a missing link, a dependency present on one
side only, an unexpected axiom, a changed statement). Questions of meaning are
left to human reviewers.
"""

from __future__ import annotations

import re
from collections import deque
from dataclasses import dataclass, field
from typing import Any

# Axioms every classical Lean/Mathlib proof is expected to use.
STANDARD_AXIOMS = frozenset({"propext", "Classical.choice", "Quot.sound"})
SORRY_AXIOM = "sorryAx"


@dataclass
class Finding:
    check: str
    severity: str  # "error" | "warning" | "info"
    message: str
    node: str | None = None
    details: dict[str, Any] = field(default_factory=dict)

    def to_json(self) -> dict[str, Any]:
        out: dict[str, Any] = {"check": self.check, "severity": self.severity, "message": self.message}
        if self.node is not None:
            out["node"] = self.node
        if self.details:
            out["details"] = self.details
        return out


@dataclass
class Context:
    nodes: dict[str, dict[str, Any]]          # node id -> mapping node (with defaults filled)
    order: list[str]                           # node ids in paper order
    decls: dict[str, dict[str, Any]]           # declaration name -> export declaration
    owner: dict[str, str]                      # declaration name -> node id that links it
    main: str
    main_statement: str | None = None


def structure_check(ctx: Context) -> list[Finding]:
    findings: list[Finding] = []
    if ctx.main not in ctx.nodes:
        findings.append(Finding("structure", "error", f"Main node '{ctx.main}' is not defined"))
    for nid in ctx.order:
        for used in ctx.nodes[nid]["uses"]:
            if used not in ctx.nodes:
                findings.append(Finding("structure", "error", f"Uses unknown step '{used}'", nid))
            elif used == nid:
                findings.append(Finding("structure", "error", "Step uses itself", nid))
    cycle = _find_cycle(ctx)
    if cycle:
        findings.append(Finding("structure", "error", "Circular dependency: " + " -> ".join(cycle), cycle[0]))
    return findings


def _find_cycle(ctx: Context) -> list[str] | None:
    WHITE, GREY, BLACK = 0, 1, 2
    colour = {nid: WHITE for nid in ctx.nodes}
    stack: list[str] = []

    def visit(nid: str) -> list[str] | None:
        colour[nid] = GREY
        stack.append(nid)
        for used in ctx.nodes[nid]["uses"]:
            if used not in ctx.nodes or used == nid:
                continue
            if colour[used] == GREY:
                return stack[stack.index(used):] + [used]
            if colour[used] == WHITE:
                found = visit(used)
                if found:
                    return found
        stack.pop()
        colour[nid] = BLACK
        return None

    for nid in ctx.order:
        if colour[nid] == WHITE:
            found = visit(nid)
            if found:
                return found
    return None


def link_check(ctx: Context) -> list[Finding]:
    findings: list[Finding] = []
    claimed: dict[str, str] = {}
    for nid in ctx.order:
        node = ctx.nodes[nid]
        if not node["lean"] and not node["mathlib"]:
            findings.append(Finding("link", "warning", "Step has no Lean code and cites no Mathlib result", nid))
        for name in node["lean"]:
            if name not in ctx.decls:
                findings.append(
                    Finding("link", "error", f"Linked declaration '{name}' is not in the Lean export", nid, {"name": name})
                )
            if name in claimed and claimed[name] != nid:
                findings.append(
                    Finding(
                        "link",
                        "warning",
                        f"Declaration '{name}' is linked from two steps ('{claimed[name]}' and '{nid}')",
                        nid,
                        {"name": name, "other": claimed[name]},
                    )
                )
            claimed.setdefault(name, nid)
    return findings


def lean_dependencies(ctx: Context, nid: str) -> tuple[set[str], set[str]]:
    """Paper steps (and external names) that the Lean code of step `nid` actually uses.

    Walks the project's declarations from the step's own declarations. A
    declaration linked to another step counts as a use of that step and is not
    walked further; unlinked project declarations are helpers and are walked
    through; names outside the export (Mathlib, core) are collected as external.
    """
    start = [n for n in ctx.nodes[nid]["lean"] if n in ctx.decls]
    seen: set[str] = set(start)
    queue = deque(start)
    used_steps: set[str] = set()
    external: set[str] = set()
    while queue:
        decl = ctx.decls[queue.popleft()]
        for dep in list(decl["type_deps"]) + list(decl["value_deps"]):
            if dep in seen:
                continue
            seen.add(dep)
            other = ctx.owner.get(dep)
            if other is not None and other != nid:
                used_steps.add(other)
            elif dep in ctx.decls:
                queue.append(dep)
            else:
                external.add(dep)
    return used_steps, external


def graph_diff(ctx: Context) -> list[Finding]:
    """Compare the paper's 'uses' links with the dependencies the Lean code really has."""
    findings: list[Finding] = []
    for nid in ctx.order:
        node = ctx.nodes[nid]
        if not node["lean"] or any(n not in ctx.decls for n in node["lean"]):
            continue  # nothing reliable to compare
        lean_steps, external = lean_dependencies(ctx, nid)
        paper_uses = {u for u in node["uses"] if u in ctx.nodes}

        paper_only = []
        for used in sorted(paper_uses):
            target = ctx.nodes[used]
            if target["lean"]:
                if used not in lean_steps:
                    paper_only.append(used)
            elif target["mathlib"]:
                if not external.intersection(target["mathlib"]):
                    paper_only.append(used)
        lean_only = sorted(lean_steps - paper_uses)

        if paper_only:
            findings.append(
                Finding(
                    "graph-diff",
                    "warning",
                    "The paper says this step uses " + ", ".join(paper_only) + ", but its Lean proof does not",
                    nid,
                    {"paper_only": paper_only},
                )
            )
        if lean_only:
            findings.append(
                Finding(
                    "graph-diff",
                    "warning",
                    "The Lean proof uses " + ", ".join(lean_only) + ", which the paper does not cite for this step",
                    nid,
                    {"lean_only": lean_only},
                )
            )
    return findings


def axiom_check(ctx: Context, allowed: frozenset[str] = STANDARD_AXIOMS) -> list[Finding]:
    findings: list[Finding] = []
    for nid in ctx.order:
        for name in ctx.nodes[nid]["lean"]:
            decl = ctx.decls.get(name)
            if decl is None:
                continue
            extra = sorted(set(decl["axioms"]) - allowed - {SORRY_AXIOM})
            if extra:
                findings.append(
                    Finding(
                        "axioms",
                        "error",
                        f"'{name}' depends on non-standard axioms: " + ", ".join(extra),
                        nid,
                        {"name": name, "axioms": extra},
                    )
                )
    return findings


def sorry_check(ctx: Context) -> list[Finding]:
    findings: list[Finding] = []
    for nid in ctx.order:
        for name in ctx.nodes[nid]["lean"]:
            decl = ctx.decls.get(name)
            if decl is None:
                continue
            if decl["uses_sorry"] or SORRY_AXIOM in decl["axioms"]:
                severity = "error" if nid == ctx.main else "warning"
                findings.append(Finding("sorry", severity, f"'{name}' relies on sorry", nid, {"name": name}))
    return findings


_WS = re.compile(r"\s+")


def _normalise(statement: str) -> str:
    return _WS.sub(" ", statement).strip()


def main_statement_check(ctx: Context) -> list[Finding]:
    if not ctx.main_statement or ctx.main not in ctx.nodes:
        return []
    names = [n for n in ctx.nodes[ctx.main]["lean"] if n in ctx.decls]
    if not names:
        return [Finding("main-statement", "warning", "A reference statement is pinned but the main step has no Lean code", ctx.main)]
    actual = ctx.decls[names[0]]["statement"]
    if _normalise(actual) != _normalise(ctx.main_statement):
        return [
            Finding(
                "main-statement",
                "error",
                f"The Lean statement of '{names[0]}' differs from the pinned reference statement",
                ctx.main,
                {"expected": ctx.main_statement, "actual": actual},
            )
        ]
    return []


def statement_definitions(ctx: Context, names: list[str]) -> list[str]:
    """Project definitions that the statements of `names` rely on, followed through definitions.

    A Lean statement can look harmless while its meaning sits in a definition the
    project itself wrote (for example `theorem beal_conjecture : bealConjecture`).
    Every such definition needs a human definition-fidelity check.
    """
    found: list[str] = []
    seen: set[str] = set()
    queue = deque(dep for n in names if n in ctx.decls for dep in ctx.decls[n]["type_deps"])
    while queue:
        name = queue.popleft()
        if name in seen:
            continue
        seen.add(name)
        decl = ctx.decls.get(name)
        if decl is None or decl["kind"] not in {"definition", "opaque", "inductive"}:
            continue
        found.append(name)
        queue.extend(decl["type_deps"])
        queue.extend(decl["value_deps"])
    return sorted(found)


def statement_definitions_check(ctx: Context) -> list[Finding]:
    if ctx.main not in ctx.nodes:
        return []
    defs = statement_definitions(ctx, ctx.nodes[ctx.main]["lean"])
    if not defs:
        return []
    return [
        Finding(
            "main-statement",
            "warning",
            "The main statement relies on definitions written in this project: "
            + ", ".join(defs)
            + ". Check each against its standard meaning (definition-fidelity).",
            ctx.main,
            {"definitions": defs},
        )
    ]


ALL_CHECKS = (
    structure_check,
    link_check,
    graph_diff,
    axiom_check,
    sorry_check,
    main_statement_check,
    statement_definitions_check,
)


def run_all(ctx: Context) -> list[Finding]:
    findings: list[Finding] = []
    for check in ALL_CHECKS:
        findings.extend(check(ctx))
    return findings
