from __future__ import annotations

import copy

import pytest

from pwb.build import InputError, build_proofgraph
from pwb.schemas import schema_errors

from conftest import REPO_ROOT


def _findings(graph, check=None):
    return [f for f in graph["findings"] if check is None or f["check"] == check]


def _node(graph, nid):
    return next(n for n in graph["nodes"] if n["id"] == nid)


def test_schemas_in_package_match_repo():
    for path in (REPO_ROOT / "schema").glob("*.json"):
        packaged = REPO_ROOT / "cli" / "src" / "pwb" / "schemas" / path.name
        assert packaged.read_text(encoding="utf-8") == path.read_text(encoding="utf-8"), f"{path.name} out of sync"


def test_example_builds_and_validates(export, mapping):
    graph = build_proofgraph(export, mapping, {"repo": "example/tiny-primes", "commit": "3f2a9c1"})
    assert schema_errors("proofgraph", graph) == []
    assert graph["source"]["commit"] == "3f2a9c1"


def test_example_statuses(export, mapping):
    graph = build_proofgraph(export, mapping)
    statuses = {n["id"]: n["status"] for n in graph["nodes"]}
    assert statuses == {
        "lem-factor": "lean-checked",
        "lem-not-dvd": "lean-checked",
        "lem-fact-pos": "mathlib",
        "lem-bound": "uses-sorry",
        "thm-main": "uses-sorry",
        "cor-infinite": "not-formalized",
    }


def test_graph_diff_finds_both_directions(export, mapping):
    diffs = _findings(build_proofgraph(export, mapping), "graph-diff")
    assert {tuple(f["details"].get("paper_only", [])) for f in diffs} >= {("lem-not-dvd",)}
    assert {tuple(f["details"].get("lean_only", [])) for f in diffs} >= {("lem-bound",)}
    assert all(f["node"] == "thm-main" for f in diffs)


def test_mathlib_citation_is_matched_against_external_deps(export, mapping):
    # thm-main cites lem-fact-pos (Nat.factorial_pos) and its Lean proof does use it.
    diffs = _findings(build_proofgraph(export, mapping), "graph-diff")
    assert not any("lem-fact-pos" in f["details"].get("paper_only", []) for f in diffs)


def test_sorry_on_main_theorem_is_an_error(export, mapping):
    sorry = _findings(build_proofgraph(export, mapping), "sorry")
    by_node = {f["node"]: f["severity"] for f in sorry}
    assert by_node == {"thm-main": "error", "lem-bound": "warning"}


def test_main_statement_mismatch(export, mapping):
    mapping["main_statement"] = "∀ (n : ℕ), ∃ p, Nat.Prime p ∧ n ≤ p"
    found = _findings(build_proofgraph(export, mapping), "main-statement")
    assert len(found) == 1 and found[0]["severity"] == "error"


def test_main_statement_ignores_whitespace(export, mapping):
    mapping["main_statement"] = "∀ (n : ℕ),\n   ∃ p,  Nat.Prime p ∧ n < p"
    assert _findings(build_proofgraph(export, mapping), "main-statement") == []


def test_nonstandard_axiom_is_an_error(export, mapping):
    export["declarations"][0]["axioms"].append("Tiny.myAxiom")
    found = _findings(build_proofgraph(export, mapping), "axioms")
    assert len(found) == 1 and "Tiny.myAxiom" in found[0]["message"]


def test_missing_declaration_breaks_link(export, mapping):
    mapping["nodes"][0]["lean"] = ["Tiny.does_not_exist"]
    graph = build_proofgraph(export, mapping)
    assert _node(graph, "lem-factor")["status"] == "broken-link"
    assert any(f["severity"] == "error" for f in _findings(graph, "link"))


def test_cycle_and_unknown_step(export, mapping):
    mapping["nodes"][0]["uses"] = ["thm-main", "nope"]
    structure = _findings(build_proofgraph(export, mapping), "structure")
    messages = " | ".join(f["message"] for f in structure)
    assert "Circular dependency" in messages and "unknown step 'nope'" in messages


def test_duplicate_step_rejected(export, mapping):
    mapping["nodes"].append(copy.deepcopy(mapping["nodes"][0]))
    with pytest.raises(InputError):
        build_proofgraph(export, mapping)


def test_schema_violation_rejected(export, mapping):
    del mapping["main"]
    with pytest.raises(InputError, match="mapping schema"):
        build_proofgraph(export, mapping)


def test_content_hash_tracks_text_and_proof(export, mapping):
    before = _node(build_proofgraph(export, mapping), "lem-factor")["content_hash"]
    assert _node(build_proofgraph(export, mapping), "lem-factor")["content_hash"] == before

    mapping["nodes"][0]["text"] += " (edited)"
    assert _node(build_proofgraph(export, mapping), "lem-factor")["content_hash"] != before

    mapping["nodes"][0]["text"] = mapping["nodes"][0]["text"].removesuffix(" (edited)")
    export["declarations"][0]["proof_hash"] = "b" * 64
    assert _node(build_proofgraph(export, mapping), "lem-factor")["content_hash"] != before


def test_ranking_puts_main_theorem_first(export, mapping):
    graph = build_proofgraph(export, mapping)
    order = [n["id"] for n in sorted(graph["nodes"], key=lambda n: -n["rank"]["score"])]
    assert order[0] == "thm-main"
    assert order[-1] == "lem-fact-pos"
    assert "paper and Lean dependencies differ" in _node(graph, "thm-main")["rank"]["reasons"]


def _strip_hashes(export):
    for decl in export["declarations"]:
        decl.pop("statement_hash")
        decl.pop("proof_hash")
        decl.pop("file")


def test_hashes_computed_from_source(export, mapping, tmp_path):
    _strip_hashes(export)
    src = tmp_path / "Tiny"
    src.mkdir()
    (src / "Basic.lean").write_text("".join(f"line {i}\n" for i in range(1, 61)), encoding="utf-8")
    graph = build_proofgraph(export, mapping, source_root=tmp_path)
    first = _node(graph, "lem-factor")["content_hash"]

    (src / "Basic.lean").write_text(
        "".join(("changed\n" if i == 12 else f"line {i}\n") for i in range(1, 61)), encoding="utf-8"
    )
    assert _node(build_proofgraph(export, mapping, source_root=tmp_path), "lem-factor")["content_hash"] != first
    # a line outside lem-factor's range (10-14) changes other steps, not this one
    (src / "Basic.lean").write_text(
        "".join(("changed\n" if i == 30 else f"line {i}\n") for i in range(1, 61)), encoding="utf-8"
    )
    assert _node(build_proofgraph(export, mapping, source_root=tmp_path), "lem-factor")["content_hash"] == first


def test_missing_hashes_without_source_root(export, mapping):
    _strip_hashes(export)
    with pytest.raises(InputError, match="source-root"):
        build_proofgraph(export, mapping)


def test_generated_declaration_without_source_lines(export, mapping, tmp_path):
    _strip_hashes(export)
    src = tmp_path / "Tiny"
    src.mkdir()
    (src / "Basic.lean").write_text("".join(f"line {i}\n" for i in range(1, 61)), encoding="utf-8")
    generated = export["declarations"][1]  # pretend Lean generated it: no source range
    generated.pop("line_start")
    generated.pop("line_end")
    graph = build_proofgraph(export, mapping, source_root=tmp_path)
    assert schema_errors("proofgraph", graph) == []


def test_step_ids_may_use_lean_unicode(export, mapping):
    mapping["nodes"][0]["id"] = "Tiny-h₁'"
    mapping["nodes"][4]["uses"] = ["Tiny-h₁'", "lem-not-dvd", "lem-fact-pos"]
    assert schema_errors("mapping", mapping) == []
    mapping["nodes"][0]["id"] = "has space"
    assert schema_errors("mapping", mapping) != []
