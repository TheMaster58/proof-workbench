"""Assemble the draft abc mapping (mapping.yaml) from the paper source and the Lean export.

    python build_mapping.py MAIN_TEX ABC_EXPORT_JSON LEAN_SOURCE_ROOT > mapping.yaml

It runs inside the pilot-abc workflow, right after the export, because the Lean steps
are read from the export. Three groups of steps, as for Beal (../beal/build_mapping.py):

1. Paper steps: every numbered result of "The abc conjecture" (OpenAI, Dec 11, 2026),
   including the lettered headline results Theorems A to D, with "uses" taken from the
   references in each proof. Fixes the parser cannot make are listed below.
2. Lean steps (lean-*): the project declarations that the comparator theorems' proofs
   call directly. They have no counterpart in the paper's numbering. Fields of a
   structure are folded into one step for the structure (pwb.structures), linked to
   the structure and all its fields.
3. Comparator steps (cmp-*): the statements OpenAI submits to the comparator
   (ComparatorChallenges/ClassicalABC.lean and EffectiveABC.lean).

No paper step is linked to Lean: no numbered result of the paper has the same statement
as a Lean theorem. In particular Theorem A's constant is a tower of height 6, while the
Lean theorem explicit_abc_bound uses `cutoff`, defined in Effective/Statement.lean.
Linking is the paper-Lean linking review task.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import yaml

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "beal"))
from tex_to_mapping import (KEPT, LABEL_NAMES, external_uses, extract_macros,  # noqa: E402
                            needs_proof_review, node_id, parse, parse_bibliography)

from pwb.build import make_context  # noqa: E402
from pwb.checks import lean_dependencies  # noqa: E402
from pwb.structures import structure_of, structures  # noqa: E402

PREFIX = "OAI.NumberTheory.ABC."

# The proof environment headed "Deduction of the classical abc inequality" follows
# Proposition 4.1 and the parser attaches it there. It cites Theorem A only for the
# exponent 1 + eps, so that edge is dropped; the deduction becomes its own step below.
#
# Proposition 8.3 (Assembly) opens "Fix the initial constants of Theorem 2.1": it refers to the
# theorem's setup, which it is used to prove. Kept, the edge makes a circular dependency
# (Theorem 2.1 -> Proposition 8.3 -> Theorem 2.1) that pwb reports as an error.
# Lemma 5.3 likewise states "the map of Lemma 5.1 exists": it is a step in Lemma 5.1's proof.
DROP_USES = {"rational:finite": ["thm:abc"], "assembly:assemble": ["thm:obstruction"],
             "polar:dual": ["polar:lemma"]}

EXTRA_PAPER = [
    {
        "id": "abc-classical",
        "label": "Classical abc inequality (deduced after Proposition 4.1, unnumbered)",
        "kind": "corollary",
        "text": "For every $\\varepsilon > 0$ there is $K_\\varepsilon$ with $c < K_\\varepsilon "
                "\\operatorname{rad}(abc)^{1+\\varepsilon}$ for coprime positive $a + b = c$: an "
                "unbounded set of exceptional heights would give the list ruled out by Proposition 4.1, "
                "so the exceptional triples are finite and their ratios are absorbed in $K_\\varepsilon$.",
        "uses": ["rational-finite"],
    },
]

CLASSICAL = ["OAI.NumberTheory.ABC.abc",
             "OAI.NumberTheory.ABC.abc.variants.lt_constant_mul",
             "OAI.NumberTheory.ABC.abc.variants.quality"]
EFFECTIVE = ["OAI.NumberTheory.ABC.Effective.log_radical_bound",
             "OAI.NumberTheory.ABC.Effective.explicit_abc_bound",
             "OAI.NumberTheory.ABC.Effective.strict_cutoff",
             "OAI.NumberTheory.ABC.Effective.optimal_multiplier",
             "OAI.NumberTheory.ABC.Effective.primrec_maximizers",
             "OAI.NumberTheory.ABC.Effective.primrec_optimum"]

COMPARATOR = [
    {
        "id": "cmp-classical",
        "label": "Classical abc (comparator target)",
        "kind": "theorem",
        "text": "For every $\\varepsilon > 0$, only finitely many coprime positive triples with $a + b = c$ have "
                "$c > \\operatorname{rad}(abc)^{1+\\varepsilon}$; equivalently $c < K_\\varepsilon "
                "\\operatorname{rad}(abc)^{1+\\varepsilon}$ for all of them, and finitely many have quality above "
                "$1 + \\varepsilon$. (ComparatorChallenges/ClassicalABC.lean, from Formal Conjectures.)",
        "uses": ["abc-classical"],
        "lean": CLASSICAL,
    },
    {
        "id": "cmp-effective",
        "label": "Effective abc (comparator target)",
        "kind": "theorem",
        "text": "An explicit threshold for the logarithm of the radical, the explicit inequality "
                "$c \\le \\mathrm{cutoff}(\\delta) \\operatorname{rad}(abc)^{1+\\delta}$, attainment of the least "
                "multiplier below the cutoff, and primitive recursive computation of the maximizing triples and "
                "of the optimum. (ComparatorChallenges/EffectiveABC.lean; compare Theorem A.)",
        "uses": ["thm-abc"],
        "lean": EFFECTIVE,
    },
]

GENERATED_SUFFIXES = ("._proof_", ".match_", ".eq_", "._simp_", ".proof_", "._auxLemma")


def docstring(source_root: Path, decl: dict) -> str | None:
    path = (source_root / decl["module"].replace(".", "/")).with_suffix(".lean")
    if not path.exists() or "line_start" not in decl:
        return None
    lines = path.read_text(encoding="utf-8").splitlines()
    chunk = "\n".join(lines[decl["line_start"] - 1 : decl["line_end"]])
    if not chunk.lstrip().startswith("/--"):
        return None
    return " ".join(chunk.split("/--", 1)[1].split("-/", 1)[0].split())


def lean_steps(decls: dict) -> list[tuple[str, list[str]]]:
    """Project theorems that the comparator theorems' proofs call directly.

    A call to a field of a structure counts as a use of the structure: the step is the
    structure, linked to the structure and every one of its fields.
    """
    targets = set(CLASSICAL + EFFECTIVE)
    fields = structures(decls)
    out: list[str] = []
    for t in CLASSICAL + EFFECTIVE:
        for dep in decls[t].get("value_deps", []):
            d = decls.get(dep)
            if (d is None or dep in targets or not dep.startswith(PREFIX)
                    or d["kind"] != "theorem" or any(s in dep for s in GENERATED_SUFFIXES)):
                continue
            dep = structure_of(decls, dep, fields) or dep
            if dep not in out:
                out.append(dep)
    ids: list[tuple[str, list[str]]] = []
    for name in out:
        short = name.removeprefix(PREFIX)
        ids.append(("lean-" + short.replace(".", "-").replace("_", "-").lower(), [name] + fields.get(name, [])))
    return ids


def main(tex_path: str, export_path: str, source_root: str) -> None:
    tex = Path(tex_path).read_text(encoding="utf-8")
    results = parse(tex)
    for r in results:
        for dropped in DROP_USES.get(r.label or "", []):
            if dropped in r.uses:
                r.uses.remove(dropped)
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
        if needs_proof_review(r) and r.label not in set():
            node["flags"] = ["no-proof-environment"]
        nodes.append(node)
    nodes.extend(EXTRA_PAPER)

    steps = lean_steps(decls)
    for sid, names in steps:
        name = names[0]
        decl = decls[name]
        doc = docstring(root, decl)
        if len(names) > 1:  # a structure and its fields
            field_list = ", ".join(n.rsplit(".", 1)[1] for n in names[1:])
            text = (f"Lean step with no counterpart in the paper's numbering: the structure {name.removeprefix(PREFIX)} "
                    f"with fields {field_list}. {doc + ' ' if doc else ''}")
            label = f"Lean: {name.removeprefix(PREFIX)} (structure, {len(names) - 1} fields)"
        else:
            text = f"Lean step with no counterpart in the paper's numbering. {doc + ' ' if doc else ''}Lean statement: {decl['statement']}"
            label = f"Lean: {name.removeprefix(PREFIX)}"
        nodes.append({"id": sid, "label": label, "kind": "lemma", "text": " ".join(text.split()), "lean": names})
    nodes.extend(COMPARATOR)

    mapping = {
        "format": "pwb-mapping",
        "version": 1,
        "paper": {
            "title": "The abc conjecture",
            "url": "https://github.com/openai/math/tree/main/preprints/The-abc-conjecture-December-11-2026",
            "macros": extract_macros(tex),
        },
        "main": "cmp-classical",
        "external": external,
        "nodes": nodes,
    }

    # "uses" of the Lean steps come from the Lean dependencies themselves.
    ctx = make_context(export, mapping)
    order = [n["id"] for n in nodes]
    for node in nodes:
        if node["id"].startswith("lean-"):
            used, _ = lean_dependencies(ctx, node["id"])
            if used:
                node["uses"] = sorted(used, key=order.index)

    header = (
        "# DRAFT for review: abc mapping generated by build_mapping.py. Do not treat as verified.\n"
        "# - Paper steps: one per numbered result of the paper (LaTeX source), including Theorems A-D,\n"
        "#   'uses' from the references in each proof, plus the unnumbered classical deduction.\n"
        "# - external: results in other papers or releases that a proof cites (\\cite); a step's\n"
        "#   external_uses name them. Each is a claim to follow to its source.\n"
        "# - flags: no-proof-environment marks results with no proof environment of their own.\n"
        "# - Lean steps (lean-*): project theorems the comparator theorems' proofs call directly;\n"
        "#   a structure's fields are folded into one step for the structure.\n"
        "# - No paper step is linked to Lean: no numbered result has the same statement as a Lean\n"
        "#   theorem. Confirming or adding links is the paper-lean-linking review task.\n"
    )
    sys.stdout.write(header + yaml.safe_dump(mapping, sort_keys=False, allow_unicode=True, width=100))


if __name__ == "__main__":
    main(*sys.argv[1:4])
