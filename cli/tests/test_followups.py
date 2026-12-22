"""Tests for the changes that followed the abc, Beal and PFR pilot runs (Dec 2026):

1. graph-diff compares proof dependencies only, and reports definition-only
   differences at info level;
2. a mapping can name external results (another release, a cited paper) as uses;
3. structure fields are recognised, so pilots can fold them into one step;
4. results with no proof environment are flagged for tree-building.
"""

from __future__ import annotations

import copy
import sys

import pytest

from pwb.build import InputError, build_proofgraph, make_context
from pwb.checks import graph_diff, is_definition_step, lean_dependencies
from pwb.schemas import schema_errors
from pwb.structures import structure_of, structures

from conftest import REPO_ROOT


def decl(name, kind="theorem", type_deps=(), value_deps=(), **extra):
    return {"name": name, "kind": kind, "statement": name, "type_deps": list(type_deps),
            "value_deps": list(value_deps), "axioms": [], "uses_sorry": False,
            "statement_hash": "0" * 64, "proof_hash": "1" * 64, **extra}


def small_export():
    # Def.norm is a definition; Lem.a and Lem.b are lemmas; Thm.main's statement mentions
    # Def.norm and its proof uses Lem.a and Lem.b (via the unlinked helper Help.h).
    return {
        "format": "pwb-lean-export",
        "version": 1,
        "root_module": "Small",
        "declarations": [
            decl("Def.norm", "definition"),
            decl("Lem.a", type_deps=["Def.norm"]),
            decl("Lem.b"),
            decl("Help.h", value_deps=["Lem.b"]),
            decl("Thm.main", type_deps=["Def.norm"], value_deps=["Lem.a", "Help.h"]),
        ],
    }


def small_mapping(**main_extra):
    main = {"id": "main", "kind": "theorem", "text": "Main.", "uses": ["a"], "lean": ["Thm.main"], **main_extra}
    return {
        "format": "pwb-mapping",
        "version": 1,
        "main": "main",
        "nodes": [
            {"id": "norm", "kind": "definition", "text": "The norm.", "lean": ["Def.norm"]},
            {"id": "a", "kind": "lemma", "text": "A.", "uses": ["norm"], "lean": ["Lem.a"]},
            {"id": "b", "kind": "lemma", "text": "B.", "lean": ["Lem.b"]},
            main,
        ],
    }


# 1. graph-diff -----------------------------------------------------------------

def test_proof_only_walk_skips_what_the_statement_mentions():
    ctx = make_context(small_export(), small_mapping())
    full, _ = lean_dependencies(ctx, "main")
    proof, _ = lean_dependencies(ctx, "main", proof_only=True)
    assert full == {"norm", "a", "b"}
    assert proof == {"a", "b"}


def test_definition_steps_are_recognised():
    ctx = make_context(small_export(), small_mapping())
    assert is_definition_step(ctx, "norm")
    assert not is_definition_step(ctx, "a")


def test_lemma_differences_stay_warnings():
    ctx = make_context(small_export(), small_mapping())
    findings = [f for f in graph_diff(ctx) if f.node == "main"]
    assert [(f.severity, f.details) for f in findings] == [("warning", {"lean_only": ["b"]})]


def test_definition_only_differences_are_info():
    ctx = make_context(small_export(), small_mapping())
    # Lemma a's statement is written with the norm, and the paper says a uses it: both agree.
    assert not [f for f in graph_diff(ctx) if f.node == "a"]
    # Main's statement mentions the norm and the paper does not cite it: not a difference.
    assert not [f for f in graph_diff(ctx) if f.node == "main" and f.severity == "info"]
    # A paper that cites a definition no Lean code of the step mentions: info, not a warning.
    mapping = small_mapping()
    mapping["nodes"][2]["uses"] = ["norm"]
    findings = [f for f in graph_diff(make_context(small_export(), mapping)) if f.node == "b"]
    assert [(f.severity, f.details) for f in findings] == [("info", {"paper_only_definitions": ["norm"]})]
    # A proof that unfolds a definition the paper does not cite: info, not a warning.
    export = small_export()
    export["declarations"][2]["value_deps"] = ["Def.norm"]
    findings = [f for f in graph_diff(make_context(export, small_mapping())) if f.node == "b"]
    assert [(f.severity, f.details) for f in findings] == [("info", {"lean_only_definitions": ["norm"]})]


def test_info_differences_do_not_raise_the_rank():
    mapping = small_mapping()
    mapping["nodes"][2]["uses"] = ["norm"]
    graph = build_proofgraph(small_export(), mapping)
    b = next(n for n in graph["nodes"] if n["id"] == "b")
    assert any(f["node"] == "b" and f["severity"] == "info" for f in graph["findings"])
    assert "paper and Lean dependencies differ" not in b["rank"]["reasons"]
    assert graph["ranking_rules"] == "rank-v2"


# 2. external uses ---------------------------------------------------------------

EXTERNAL = [{"id": "Vojta-Theorem-A", "title": "Vojta's conjecture and strong Bombieri–Lang",
             "result": "Theorem A", "url": "https://example.org/vojta.pdf"}]


def test_external_uses_validate_and_are_reported():
    mapping = small_mapping(external_uses=["Vojta-Theorem-A"])
    mapping["external"] = copy.deepcopy(EXTERNAL)
    assert schema_errors("mapping", mapping) == []
    graph = build_proofgraph(small_export(), mapping)
    assert schema_errors("proofgraph", graph) == []
    assert graph["external"] == EXTERNAL
    main = next(n for n in graph["nodes"] if n["id"] == "main")
    assert main["external_uses"] == ["Vojta-Theorem-A"]
    ext = [f for f in graph["findings"] if f["check"] == "external"]
    assert len(ext) == 1 and ext[0]["severity"] == "info" and "(Theorem A)" in ext[0]["message"]


def test_external_uses_do_not_change_the_content_hash():
    plain = build_proofgraph(small_export(), small_mapping())
    mapping = small_mapping(external_uses=["Vojta-Theorem-A"])
    mapping["external"] = copy.deepcopy(EXTERNAL)
    cited = build_proofgraph(small_export(), mapping)
    assert [n["content_hash"] for n in plain["nodes"]] == [n["content_hash"] for n in cited["nodes"]]


def test_unknown_or_clashing_external_ids_are_errors():
    mapping = small_mapping(external_uses=["nowhere"])
    mapping["external"] = [{"id": "b", "title": "Same id as a step"}]
    errors = [f for f in build_proofgraph(small_export(), mapping)["findings"] if f["severity"] == "error"]
    messages = " ".join(f["message"] for f in errors)
    assert "unknown external result 'nowhere'" in messages
    assert "same id as a step" in messages


def test_duplicate_external_ids_are_rejected():
    mapping = small_mapping()
    mapping["external"] = copy.deepcopy(EXTERNAL) * 2
    with pytest.raises(InputError):
        build_proofgraph(small_export(), mapping)


# 3. structure fields --------------------------------------------------------------

def structure_export():
    common = {"module": "M", "file": "M.lean"}
    return {
        "S": decl("S", "inductive", line_start=10, line_end=20, **common),
        "S.mk": decl("S.mk", "constructor", line_start=11, line_end=11, **common),
        "S.rec": decl("S.rec", "recursor", line_start=10, line_end=20, **common),
        "S.casesOn": decl("S.casesOn", "definition", line_start=10, line_end=20, **common),
        "S.bound": decl("S.bound", type_deps=["S"], line_start=12, line_end=12, **common),
        "S.strict": decl("S.strict", type_deps=["S"], line_start=14, line_end=14, **common),
        "S.later": decl("S.later", type_deps=["S"], line_start=30, line_end=31, **common),
        "T": decl("T", "inductive", line_start=40, line_end=50, **common),
        "T.a": decl("T.a", "constructor", line_start=41, line_end=41, **common),
        "T.b": decl("T.b", "constructor", line_start=42, line_end=42, **common),
        "T.size": decl("T.size", "definition", line_start=43, line_end=43, **common),
    }


def test_structure_fields_are_found():
    decls = structure_export()
    assert structures(decls) == {"S": ["S.bound", "S.strict"]}
    assert structure_of(decls, "S.bound") == "S"
    assert structure_of(decls, "S.later") is None  # declared after the structure
    assert structure_of(decls, "S.casesOn") is None  # generated by Lean
    assert structure_of(decls, "T.size") is None  # T has two constructors


# 4. no proof environment -------------------------------------------------------------

def test_no_proof_environment_flag_is_a_warning():
    mapping = small_mapping(flags=["no-proof-environment"])
    assert schema_errors("mapping", mapping) == []
    graph = build_proofgraph(small_export(), mapping)
    flagged = [f for f in graph["findings"] if f.get("details", {}).get("flag") == "no-proof-environment"]
    assert [(f["node"], f["severity"], f["check"]) for f in flagged] == [("main", "warning", "structure")]


# The paper parser used by the pilots ------------------------------------------------

sys.path.insert(0, str(REPO_ROOT / "pilots" / "beal"))
import tex_to_mapping as tex  # noqa: E402

PAPER = r"""
\begin{document}
\section{Intro}
\begin{theorem}\label{thm:main} Main. \end{theorem}
\begin{proof} By Lemma~\ref{lem:a} and \cite[Theorem~A]{Vojta}. \end{proof}
\begin{lemma}\label{lem:a} A. \end{lemma}
\begin{proof} Direct, see also \cite{Old,Vojta}. \end{proof}
\begin{proposition}\label{prop:text} Proved in the text. \end{proposition}
\begin{proof}[Deduction of something else] Uses Lemma~\ref{lem:a}. \end{proof}
\begin{corollary}\label{cor:late} Later. \end{corollary}
\begin{definition}\label{def:d} A definition needs no proof. \end{definition}
Some text.
\begin{proof}[Proof of Corollary~\ref{cor:late}] Done. \end{proof}
\begin{thebibliography}{9}
\bibitem{Vojta} OpenAI, \href{https://example.org/vojta.pdf}{\emph{Vojta's conjecture and strong Bombieri--Lang}}, 2026.
\bibitem{Old} A. Person, \emph{An old paper}, 1990.
\end{thebibliography}
\end{document}
"""


def test_parser_records_cites_and_missing_proofs():
    results = {r.label: r for r in tex.parse(PAPER)}
    assert results["thm:main"].cites == [("Vojta", "Theorem A")]
    assert results["lem:a"].cites == [("Old", ""), ("Vojta", "")]
    flagged = sorted(label for label, r in results.items() if tex.needs_proof_review(r))
    # prop:text only has a titled argument that names no result; def:d needs no proof;
    # cor:late is proved later in a proof that names it.
    assert flagged == ["prop:text"]


def test_parser_builds_external_entries_from_the_bibliography():
    results = tex.parse(PAPER)
    external, cited = tex.external_uses(results, tex.parse_bibliography(PAPER))
    assert external[0] == {"id": "Vojta-Theorem-A", "title": "Vojta's conjecture and strong Bombieri–Lang",
                           "result": "Theorem A", "url": "https://example.org/vojta.pdf"}
    assert {e["id"] for e in external} == {"Vojta-Theorem-A", "Old", "Vojta"}
    assert cited["thm-main"] == ["Vojta-Theorem-A"]
    assert cited["lem-a"] == ["Old", "Vojta"]
