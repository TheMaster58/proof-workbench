"""Attention ranking: which steps a human should look at first.

The rules are deliberately simple and public. Each node's score is a sum of
named parts, and the reasons are stored next to the score so reviewers can
see why a step is near the top. Changing any weight means a new rules version.
"""

from __future__ import annotations

from collections import deque
from typing import Any

from .checks import Context, Finding

RULES_VERSION = "rank-v3"

WEIGHTS = {
    "not_formalized": 40,       # only the written argument exists
    "broken_link": 40,          # linked Lean code is missing
    "uses_sorry": 35,           # Lean code exists but relies on sorry
    "mismatch": 25,             # paper and Lean dependencies disagree
    "per_dependent": 3,         # each step that (transitively) relies on this one
    "dependents_cap": 30,
    "on_main_path": 10,         # the main theorem depends on this step
    "closeness_max": 10,        # extra for being close to the main theorem
    "closeness_step": 2,        # ... minus this per level of distance
    "long_proof_lines": 50,     # Lean proof longer than this many lines
    "long_proof": 5,
    "mathlib_only": -10,        # cites an existing, already-checked Mathlib result
}


def _dependents(ctx: Context) -> dict[str, int]:
    """Number of steps that transitively use each step."""
    users: dict[str, set[str]] = {nid: set() for nid in ctx.nodes}
    for nid in ctx.order:
        for used in ctx.nodes[nid]["uses"]:
            if used in users and used != nid:
                users[used].add(nid)
    counts = {}
    for nid in ctx.nodes:
        seen: set[str] = set()
        queue = deque(users[nid])
        while queue:
            user = queue.popleft()
            if user in seen:
                continue
            seen.add(user)
            queue.extend(users[user] - seen)
        counts[nid] = len(seen)
    return counts


def _distance_from_main(ctx: Context) -> dict[str, int]:
    if ctx.main not in ctx.nodes:
        return {}
    dist = {ctx.main: 0}
    queue = deque([ctx.main])
    while queue:
        nid = queue.popleft()
        for used in ctx.nodes[nid]["uses"]:
            if used in ctx.nodes and used not in dist:
                dist[used] = dist[nid] + 1
                queue.append(used)
    return dist


def rank(ctx: Context, statuses: dict[str, str], findings: list[Finding]) -> dict[str, dict[str, Any]]:
    w = WEIGHTS
    dependents = _dependents(ctx)
    distance = _distance_from_main(ctx)
    # rank-v2: only warnings count; definition-only differences (info) do not.
    # rank-v3: nor do links the paper reaches through the steps it cites (info too).
    mismatched = {f.node for f in findings if f.check == "graph-diff" and f.severity == "warning" and f.node}

    result: dict[str, dict[str, Any]] = {}
    for nid in ctx.order:
        score = 0
        reasons: list[str] = []
        status = statuses[nid]

        if status == "not-formalized":
            score += w["not_formalized"]
            reasons.append("not formalized")
        elif status == "broken-link":
            score += w["broken_link"]
            reasons.append("linked Lean code missing")
        elif status == "uses-sorry":
            score += w["uses_sorry"]
            reasons.append("Lean proof uses sorry")
        elif status == "mathlib":
            score += w["mathlib_only"]
            reasons.append("cites Mathlib")

        if nid in mismatched:
            score += w["mismatch"]
            reasons.append("paper and Lean dependencies differ")

        n_dep = dependents.get(nid, 0)
        if n_dep:
            score += min(n_dep * w["per_dependent"], w["dependents_cap"])
            reasons.append(f"{n_dep} dependent step{'s' if n_dep != 1 else ''}")

        if nid in distance:
            d = distance[nid]
            score += w["on_main_path"] + max(0, w["closeness_max"] - w["closeness_step"] * d)
            reasons.append("main theorem" if d == 0 else f"{d} step{'s' if d != 1 else ''} from the main theorem")

        lines = 0
        for name in ctx.nodes[nid]["lean"]:
            decl = ctx.decls.get(name)
            if decl and "line_start" in decl and "line_end" in decl:
                lines += decl["line_end"] - decl["line_start"] + 1
        if lines > w["long_proof_lines"]:
            score += w["long_proof"]
            reasons.append(f"long Lean proof ({lines} lines)")

        result[nid] = {"score": score, "reasons": reasons}
    return result
