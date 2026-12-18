from __future__ import annotations

import json

import yaml

from pwb.build import build_proofgraph
from pwb.cli import main
from pwb.summary import summarize

from conftest import REPO_ROOT

TINY_LEAN = REPO_ROOT / "examples" / "tiny-lean"


def _export():
    return json.loads((TINY_LEAN / "pwb-export.json").read_text(encoding="utf-8"))


def _mapping():
    return yaml.safe_load((TINY_LEAN / "mapping.yaml").read_text(encoding="utf-8"))


def test_summary_of_real_export():
    report = summarize(_export(), main=["Tiny.main"])
    assert report["declarations"] == 6
    assert report["by_kind"] == {"definition": 1, "theorem": 5}
    assert report["uses_sorry"] == ["Tiny.lt_succ", "Tiny.main"]
    assert report["unusual_axioms"] == {}
    m = report["main"]
    assert m["missing"] == []
    assert m["depends_on"] == 3  # main, succ_pos, lt_succ
    assert m["not_needed"] == 3
    assert m["uses_sorry"] == ["Tiny.lt_succ", "Tiny.main"]


def test_summary_cli_reports_missing_main(capsys):
    assert main(["summary", "--export", str(TINY_LEAN / "pwb-export.json"), "--main", "Tiny.nope"]) == 1
    assert "NOT FOUND" in capsys.readouterr().out


def test_statement_definitions_are_flagged():
    mapping = _mapping()
    mapping["main"] = "lem-prime"  # statement mentions Tiny.IsPrime, a project definition
    mapping.pop("main_statement")
    graph = build_proofgraph(_export(), mapping, source_root=TINY_LEAN)
    found = [f for f in graph["findings"] if f["check"] == "main-statement"]
    assert len(found) == 1
    assert found[0]["details"]["definitions"] == ["Tiny.IsPrime"]


def test_no_statement_definition_warning_when_none_used():
    graph = build_proofgraph(_export(), _mapping(), source_root=TINY_LEAN)
    assert [f for f in graph["findings"] if f["check"] == "main-statement"] == []


def test_longest_lists_only_written_declarations():
    export = _export()
    export["declarations"].append(
        {**export["declarations"][0], "name": "Tiny.IsPrime.rec", "kind": "recursor", "line_start": 1, "line_end": 500}
    )
    names = [item["name"] for item in summarize(export)["longest"]]
    assert "Tiny.IsPrime.rec" not in names


def test_longest_skips_generated_definitions():
    export = _export()
    export["declarations"].append(
        {**export["declarations"][0], "name": "Tiny.IsPrime.casesOn", "kind": "definition", "line_start": 1, "line_end": 500}
    )
    names = [item["name"] for item in summarize(export)["longest"]]
    assert "Tiny.IsPrime.casesOn" not in names
