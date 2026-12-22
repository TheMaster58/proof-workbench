"""Assemble the draft Beal mapping (mapping.yaml) from the paper source and the Lean export.

    python build_mapping.py MAIN_TEX BEAL_EXPORT_JSON LEAN_SOURCE_ROOT > mapping.yaml

Three groups of steps:

1. Paper steps: every numbered result of the paper, with "uses" taken from the
   references in its proof (tex_to_mapping.py), plus the manual fixes listed in
   MANUAL_USES for proofs the parser cannot see.
2. Lean steps: the declarations that Beal's Lean proof is built from, which have no
   counterpart in the paper's numbering. Their text is the Lean docstring, and their
   "uses" are computed from the Lean dependencies.
3. The comparator chain: the Formal Conjectures statement, its gcd form, and FLT.

Only links that are certain are made: the paper's Theorem 1.1 has the same statement
as OAI.NumberTheory.Beal.conjecture. Every other paper step is left unformalized, as
OpenAI's Lean guide says the Lean proof differs from the paper's.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import yaml

sys.path.insert(0, str(Path(__file__).parent))
from tex_to_mapping import (KEPT, LABEL_NAMES, external_uses, extract_macros,  # noqa: E402
                            needs_proof_review, node_id, parse, parse_bibliography)

from pwb.build import make_context  # noqa: E402
from pwb.checks import lean_dependencies  # noqa: E402

# Theorem 1.2 is proved in running text in Section 7 ("We turn to Theorem 1.2 ...
# completes the proof of Theorem 1.2. \hfill\square"), not in a proof environment.
MANUAL_USES = {
    "thm:orders": ["lem:combine", "lem:arch", "lem:Dtwo", "lem:Dthree", "lem:F4good",
                   "lem:F4inc", "lem:Xtwo", "lem:Xthree"],
}

# Paper result -> Lean declaration, only where the statements match exactly.
PAPER_LINKS = {
    "thm:beal": ["OAI.NumberTheory.Beal.conjecture"],
}

# The declarations Beal's Lean proof is assembled from (direct uses of
# OAI.NumberTheory.Beal.conjecture in Main.lean), in proof order.
LEAN_STEPS = [
    ("lean-spectral", "OAI.NumberTheory.Beal.Spectral.inequality"),
    ("lean-local-bridge", "OAI.NumberTheory.Beal.Cyclic.localBridge"),
    ("lean-global", "OAI.NumberTheory.Beal.Cyclic.global_of_spectral"),
    ("lean-rational", "OAI.NumberTheory.Beal.Cyclic.rationalBounds"),
    ("lean-degree-six", "OAI.NumberTheory.Beal.Cyclic.degreeSix_of_global"),
    ("lean-degree-twelve", "OAI.NumberTheory.Beal.Cyclic.degreeTwelve_of_global"),
    ("lean-pairs", "OAI.NumberTheory.Beal.Pair.exclude"),
    ("lean-33k", "OAI.NumberTheory.Beal.exclude33k"),
    ("lean-345", "OAI.NumberTheory.Beal.Edwards.exclude345"),
    ("lean-347", "OAI.NumberTheory.Beal.Klein.finite347"),
    ("lean-34k", "OAI.NumberTheory.Beal.Mordell.exclude34"),
    ("lean-families", "OAI.NumberTheory.Beal.conjecture_of_signature_families"),
]

COMPARATOR = [
    {
        "id": "cmp-statement",
        "label": "Comparator statement (Formal Conjectures)",
        "kind": "definition",
        "text": "For natural numbers $A, B, C \\ne 0$ and exponents $x, y, z > 2$, if $A^x + B^y = C^z$ "
                "then $\\gcd(A, B, C) > 1$. (ComparatorChallenges/Beal.lean; not in the paper.)",
        "lean": ["BealConjecture.bealConjecture"],
    },
    {
        "id": "cmp-beal",
        "label": "Beal's conjecture, gcd form (comparator target)",
        "kind": "theorem",
        "text": "The comparator statement holds: a common prime of $A, B, C$ divides $\\gcd(A, B, C)$, "
                "which is therefore greater than 1.",
        "uses": ["cmp-statement", "thm-beal"],
        "lean": ["BealConjecture.beal_conjecture"],
    },
    {
        "id": "cmp-flt",
        "label": "Fermat's Last Theorem (comparator target)",
        "kind": "corollary",
        "text": "Taking equal exponents $x = y = z = n$ and reducing to coprime bases gives Fermat's Last "
                "Theorem for every $n \\ge 3$. (Stated in the paper's introduction, without a number.)",
        "uses": ["cmp-beal"],
        "lean": ["OAI.NumberTheory.Beal.fermatLastTheorem"],
    },
]


def docstring(source_root: Path, decl: dict) -> str | None:
    path = source_root / decl["module"].replace(".", "/")
    lines = path.with_suffix(".lean").read_text(encoding="utf-8").splitlines()
    chunk = "\n".join(lines[decl["line_start"] - 1 : decl["line_end"]])
    if not chunk.lstrip().startswith("/--"):
        return None
    return " ".join(chunk.split("/--", 1)[1].split("-/", 1)[0].split())


def main(tex_path: str, export_path: str, source_root: str) -> None:
    tex = Path(tex_path).read_text(encoding="utf-8")
    results = parse(tex)
    for r in results:
        for extra in MANUAL_USES.get(r.label or "", []):
            if extra not in r.uses:
                r.uses.append(extra)
    ids = {r.label: node_id(r) for r in results if r.label}
    external, cited = external_uses(results, parse_bibliography(tex))
    export = json.loads(Path(export_path).read_text(encoding="utf-8"))
    decls = {d["name"]: d for d in export["declarations"]}
    root = Path(source_root)

    nodes = []
    for r in results:
        title = f" ({r.title})" if r.title else ""
        node = {
            "id": node_id(r),
            "label": f"{LABEL_NAMES[r.env]} {r.number}{title}",
            "kind": KEPT[r.env],
            "text": " ".join(r.body.split()),
        }
        uses = [ids[u] for u in r.uses if u in ids and ids[u] != node["id"]]
        if uses:
            node["uses"] = uses
        if cited.get(node["id"]):
            node["external_uses"] = cited[node["id"]]
        if needs_proof_review(r) and r.label not in set(MANUAL_USES):
            node["flags"] = ["no-proof-environment"]
        if r.label in PAPER_LINKS:
            node["lean"] = PAPER_LINKS[r.label]
        nodes.append(node)

    for sid, name in LEAN_STEPS:
        decl = decls[name]
        doc = docstring(root, decl)
        text = f"Lean step with no counterpart in the paper's numbering. {doc + ' ' if doc else ''}Lean statement: {decl['statement']}"
        nodes.append({"id": sid, "label": f"Lean: {name.removeprefix('OAI.NumberTheory.Beal.')}",
                      "kind": "lemma", "text": " ".join(text.split()), "lean": [name]})
    nodes.extend(COMPARATOR)

    mapping = {
        "format": "pwb-mapping",
        "version": 1,
        "paper": {
            "title": "Beal's conjecture and primes of order three",
            "url": "https://github.com/openai/math/tree/main/preprints/Beals-conjecture-and-primes-of-order-three-December-14-2026",
            "macros": extract_macros(tex),
        },
        "main": "cmp-beal",
        "external": external,
        "nodes": nodes,
    }

    # "uses" of the Lean steps come from the Lean dependencies themselves.
    ctx = make_context(export, mapping)
    for node in nodes:
        if node["id"].startswith("lean-"):
            used, _ = lean_dependencies(ctx, node["id"])
            if used:
                node["uses"] = sorted(used, key=[n["id"] for n in nodes].index)

    header = (
        "# DRAFT for review: Beal mapping generated by build_mapping.py. Do not treat as verified.\n"
        "# - Paper steps: one per numbered result of the paper (LaTeX source), 'uses' from the\n"
        "#   references in each proof. Theorem 1.2's uses were added by hand (proved in running text).\n"
        "# - external: results in other papers or releases that a proof cites (\\cite); a step's\n"
        "#   external_uses name them. Each is a claim to follow to its source.\n"
        "# - flags: no-proof-environment marks results with no proof environment of their own.\n"
        "# - Lean steps (lean-*): the declarations Beal's Lean proof is built from. They have no\n"
        "#   counterpart in the paper; OpenAI's Lean guide says the Lean proof differs from the paper's.\n"
        "# - Only Theorem 1.1 is linked to Lean (identical statement). Confirming or adding links is\n"
        "#   the paper-lean-linking review task; splitting steps further is tree-building.\n"
    )
    sys.stdout.write(header + yaml.safe_dump(mapping, sort_keys=False, allow_unicode=True, width=100))


if __name__ == "__main__":
    main(*sys.argv[1:4])
