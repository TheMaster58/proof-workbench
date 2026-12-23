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
    external: dict[str, dict[str, Any]] = field(default_factory=dict)  # external id -> entry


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
        for ext in ctx.nodes[nid]["external_uses"]:
            if ext not in ctx.external:
                findings.append(Finding("structure", "error", f"Uses unknown external result '{ext}'", nid))
    for eid in ctx.external:
        if eid in ctx.nodes:
            findings.append(Finding("structure", "error", f"External result '{eid}' has the same id as a step", eid))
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


def lean_dependencies(ctx: Context, nid: str, proof_only: bool = False) -> tuple[set[str], set[str]]:
    """Paper steps (and external names) that the Lean code of step `nid` actually uses.

    Walks the project's declarations from the step's own declarations. A
    declaration linked to another step counts as a use of that step and is not
    walked further; unlinked project declarations are helpers and are walked
    through; names outside the export (Mathlib, core) are collected as external.

    With `proof_only`, the walk starts from the proofs (bodies) of the step's own
    declarations and skips what their statements mention: a paper's "uses" list the
    results a proof relies on, not every notion its statement is written in.
    Helpers met on the way are still walked through in full.
    """
    start = [n for n in ctx.nodes[nid]["lean"] if n in ctx.decls]
    seen: set[str] = set(start)
    used_steps: set[str] = set()
    external: set[str] = set()
    queue: deque[str] = deque()

    def visit(deps: list[str]) -> None:
        for dep in deps:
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

    for name in start:
        decl = ctx.decls[name]
        visit(list(decl["value_deps"]) if proof_only else list(decl["type_deps"]) + list(decl["value_deps"]))
    while queue:
        decl = ctx.decls[queue.popleft()]
        visit(list(decl["type_deps"]) + list(decl["value_deps"]))
    return used_steps, external


# Declaration kinds that introduce a notion rather than prove a fact.
DEFINITION_KINDS = frozenset({"definition", "opaque", "inductive"})


def is_definition_step(ctx: Context, nid: str) -> bool:
    """A step that defines something: marked as a definition in the mapping, or every
    Lean declaration it links is a definition, structure or other non-theorem."""
    node = ctx.nodes[nid]
    if node["kind"] == "definition":
        return True
    linked = [ctx.decls[n] for n in node["lean"] if n in ctx.decls]
    return bool(linked) and len(linked) == len(node["lean"]) and all(d["kind"] in DEFINITION_KINDS for d in linked)


def paper_routes(ctx: Context, nid: str) -> dict[str, list[str]]:
    """Every step the paper's argument for `nid` reaches, with a shortest route to it.

    A route starts at a step `nid` cites and follows "uses" links; it ends with the step
    reached. Definition steps can end a route but are not walked through: the lemmas behind
    a notion (say, that it is well defined) are not part of an argument that only mentions it.
    """
    routes: dict[str, list[str]] = {}
    queue: deque[tuple[str, list[str]]] = deque([(nid, [])])
    while queue:
        step, route = queue.popleft()
        for used in ctx.nodes[step]["uses"]:
            if used not in ctx.nodes or used == nid or used in routes:
                continue
            routes[used] = [*route, used]
            if not is_definition_step(ctx, used):
                queue.append((used, routes[used]))
    return routes


def covered_links(ctx: Context, nid: str, lean_only: list[str]) -> dict[str, list[str]]:
    """The `lean_only` steps the paper reaches from `nid` anyway, each with its route.

    A step that itself rests on `nid` in the paper is never covered: the paper is circular there.
    """
    routes = paper_routes(ctx, nid)
    return {u: routes[u] for u in lean_only if u in routes and nid not in paper_routes(ctx, u)}


def graph_diff(ctx: Context) -> list[Finding]:
    """Compare the paper's 'uses' links with the dependencies the Lean proof really has.

    What the Lean proof uses beyond the paper's citations is read from the proofs only, not
    from what the statements are written in. Only differences between results (theorems, lemmas, ...)
    are warnings. Two kinds are reported at info level, once per step each, so they stay visible
    without drowning the real disagreements:

    - differences that only involve definition steps: a paper lists the results a proof uses,
      while Lean also depends on every definition its statements are written in;
    - covered links: results the Lean proof uses directly and the paper reaches through the
      steps it does cite (see `covered_links`). Each comes with its route.
    """
    findings: list[Finding] = []
    for nid in ctx.order:
        node = ctx.nodes[nid]
        if not node["lean"] or any(n not in ctx.decls for n in node["lean"]):
            continue  # nothing reliable to compare
        # A step the paper cites agrees with Lean if Lean mentions it anywhere (statement or
        # proof); a step Lean uses but the paper does not cite counts only if the proof uses it.
        all_steps, external = lean_dependencies(ctx, nid)
        proof_steps, _ = lean_dependencies(ctx, nid, proof_only=True)
        paper_uses = {u for u in node["uses"] if u in ctx.nodes}

        paper_missing = []
        for used in sorted(paper_uses):
            target = ctx.nodes[used]
            if target["lean"]:
                if used not in all_steps:
                    paper_missing.append(used)
            elif target["mathlib"]:
                if not external.intersection(target["mathlib"]):
                    paper_missing.append(used)
        lean_extra = sorted(proof_steps - paper_uses)

        paper_only = [u for u in paper_missing if not is_definition_step(ctx, u)]
        lean_only = [u for u in lean_extra if not is_definition_step(ctx, u)]
        covered = covered_links(ctx, nid, lean_only)
        lean_only = [u for u in lean_only if u not in covered]
        paper_only_defs = [u for u in paper_missing if is_definition_step(ctx, u)]
        lean_only_defs = [u for u in lean_extra if is_definition_step(ctx, u)]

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
        if covered:
            links = ", ".join(
                f"'{u}' (through " + ", ".join(f"'{s}'" for s in route[:-1]) + ")" for u, route in covered.items()
            )
            findings.append(
                Finding(
                    "graph-diff",
                    "info",
                    "The Lean proof directly uses results the paper reaches through the steps it cites: " + links,
                    nid,
                    {"lean_only_covered": list(covered), "covered_by": covered},
                )
            )
        if paper_only_defs or lean_only_defs:
            parts = []
            details: dict[str, Any] = {}
            if lean_only_defs:
                parts.append("the Lean proof also uses " + ", ".join(lean_only_defs))
                details["lean_only_definitions"] = lean_only_defs
            if paper_only_defs:
                parts.append("the paper also cites " + ", ".join(paper_only_defs))
                details["paper_only_definitions"] = paper_only_defs
            findings.append(
                Finding(
                    "graph-diff",
                    "info",
                    "Paper and Lean differ only in definitions here: " + "; ".join(parts),
                    nid,
                    details,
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


def external_check(ctx: Context) -> list[Finding]:
    """Steps whose proofs rest on results outside this proof (another release, a cited paper).

    Nothing about an external result can be checked here, so each such step is listed
    for a reviewer, who has to confirm the cited result exists and says what is used.
    """
    findings: list[Finding] = []
    for nid in ctx.order:
        ids = [e for e in ctx.nodes[nid]["external_uses"] if e in ctx.external]
        if not ids:
            continue
        names = []
        for eid in ids:
            entry = ctx.external[eid]
            names.append(entry["title"] + (f" ({entry['result']})" if entry.get("result") else ""))
        findings.append(
            Finding(
                "external",
                "info",
                "This step's proof rests on results outside this proof: " + "; ".join(names)
                + ". Confirm each says what the proof uses.",
                nid,
                {"external": ids},
            )
        )
    return findings


def proof_environment_check(ctx: Context) -> list[Finding]:
    """Results the paper gives no proof environment of their own (flag no-proof-environment).

    Their proof is in the running text, in another paper, or omitted, so a parser that
    reads proof environments cannot see what they use. Finding the argument and
    completing the step's uses is a tree-building task for a person.
    """
    return [
        Finding(
            "structure",
            "warning",
            "The paper gives this result no proof environment of its own: its proof is in the running text, "
            "elsewhere or omitted, so the steps it uses may be missing here. Find the argument and complete "
            "its uses (tree-building).",
            nid,
            {"flag": "no-proof-environment"},
        )
        for nid in ctx.order
        if "no-proof-environment" in ctx.nodes[nid]["flags"]
    ]


ALL_CHECKS = (
    structure_check,
    link_check,
    graph_diff,
    axiom_check,
    sorry_check,
    main_statement_check,
    statement_definitions_check,
    external_check,
    proof_environment_check,
)


def run_all(ctx: Context) -> list[Finding]:
    findings: list[Finding] = []
    for check in ALL_CHECKS:
        findings.extend(check(ctx))
    return findings
