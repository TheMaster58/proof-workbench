"""Lean-only links the paper already reaches through the steps it cites are info, not warnings."""

from __future__ import annotations

from pwb.build import build_proofgraph, make_context
from pwb.checks import graph_diff, structure_check


def decl(name, kind="theorem", value_deps=()):
    return {"name": name, "kind": kind, "statement": name, "type_deps": [], "value_deps": list(value_deps),
            "axioms": [], "uses_sorry": False, "statement_hash": "0" * 64, "proof_hash": "1" * 64}


def project(paper, lean, definitions=()):
    """An export and mapping with one step per key. `paper` and `lean` say what each step uses on
    each side; step x links the declaration L.x."""
    export = {
        "format": "pwb-lean-export", "version": 1, "root_module": "L",
        "declarations": [
            decl(f"L.{s}", "definition" if s in definitions else "theorem", [f"L.{u}" for u in lean.get(s, [])])
            for s in paper
        ],
    }
    mapping = {
        "format": "pwb-mapping", "version": 1, "main": "main",
        "nodes": [
            {"id": s, "kind": "definition" if s in definitions else "lemma", "text": s, "uses": uses, "lean": [f"L.{s}"]}
            for s, uses in paper.items()
        ],
    }
    return export, mapping


def diff(paper, lean, node="main", **kw):
    export, mapping = project(paper, lean, **kw)
    return [(f.severity, f.details) for f in graph_diff(make_context(export, mapping)) if f.node == node]


def test_link_reached_through_a_cited_step_is_info_with_its_path():
    paper = {"c": [], "b": ["c"], "a": ["b"], "main": ["a"]}
    assert diff(paper, {"a": ["b"], "b": ["c"], "main": ["a", "c"]}) == [
        ("info", {"lean_only_covered": ["c"], "covered_by": {"c": ["a", "b", "c"]}})
    ]


def test_link_with_no_path_still_warns_next_to_a_covered_one():
    paper = {"gap": [], "b": [], "a": ["b"], "main": ["a"]}
    assert diff(paper, {"a": ["b"], "main": ["a", "b", "gap"]}) == [
        ("warning", {"lean_only": ["gap"]}),
        ("info", {"lean_only_covered": ["b"], "covered_by": {"b": ["a", "b"]}}),
    ]


def test_a_path_only_in_lean_does_not_cover():
    # Lean's a uses b, but the paper never says so.
    paper = {"b": [], "a": [], "main": ["a"]}
    assert ("warning", {"lean_only": ["b"]}) in diff(paper, {"a": ["b"], "main": ["a", "b"]})


def test_a_path_through_a_definition_does_not_cover():
    # d is a notion main is written with; the lemma behind d is not part of main's argument.
    paper = {"lem": [], "d": ["lem"], "main": ["d"]}
    lean = {"d": ["lem"], "main": ["d", "lem"]}
    assert diff(paper, lean, definitions=("d",)) == [("warning", {"lean_only": ["lem"]})]


def test_paper_only_links_still_warn_when_they_lead_to_a_covered_link():
    # The paper goes main -> a -> b; Lean skips a and uses b directly. Skipping a must stay a warning.
    paper = {"b": [], "a": ["b"], "main": ["a"]}
    assert diff(paper, {"a": ["b"], "main": ["b"]}) == [
        ("warning", {"paper_only": ["a"]}),
        ("info", {"lean_only_covered": ["b"], "covered_by": {"b": ["a", "b"]}}),
    ]


def test_cycles_end_and_never_cover_a_link_that_leads_back():
    # The paper is circular: main -> a -> b -> main. b rests on main, so main's proof using b
    # is not something the paper accounts for.
    paper = {"c": [], "b": ["main"], "a": ["b", "c"], "main": ["a"]}
    lean = {"main": ["a", "b", "c"]}
    export, mapping = project(paper, lean)
    assert any("Circular" in f.message for f in structure_check(make_context(export, mapping)))
    assert diff(paper, lean) == [
        ("warning", {"lean_only": ["b"]}),
        ("info", {"lean_only_covered": ["c"], "covered_by": {"c": ["a", "c"]}}),
    ]


def test_covered_links_name_their_route_and_do_not_raise_the_rank():
    paper = {"b": [], "a": ["b"], "main": ["a"]}
    graph = build_proofgraph(*project(paper, {"a": ["b"], "main": ["a", "b"]}))
    finding = next(f for f in graph["findings"] if f.get("node") == "main" and f["check"] == "graph-diff")
    assert finding["severity"] == "info"
    assert "'b' (through 'a')" in finding["message"]
    main = next(n for n in graph["nodes"] if n["id"] == "main")
    assert "paper and Lean dependencies differ" not in main["rank"]["reasons"]
    assert graph["ranking_rules"] == "rank-v3"
