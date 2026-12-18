from __future__ import annotations

import copy
import json
from pathlib import Path

import pytest
import yaml

REPO_ROOT = Path(__file__).resolve().parents[2]
EXAMPLE = REPO_ROOT / "examples" / "tiny"

# ORCID's documented fictional test iD, and two iDs in a range ORCID does not issue.
ALICE = "0000-0002-1825-0097"
BOB = "0000-0000-0000-001X"
CAROL = "0000-0000-0000-0028"


@pytest.fixture
def export() -> dict:
    return json.loads((EXAMPLE / "export.json").read_text(encoding="utf-8"))


@pytest.fixture
def mapping() -> dict:
    return yaml.safe_load((EXAMPLE / "mapping.yaml").read_text(encoding="utf-8"))


def review(orcid: str = ALICE, verdict: str = "approve", refers_to: int | None = None, node: str = "lem-factor") -> dict:
    body = {
        "reviewer": {"orcid": orcid},
        "project": "example/tiny-primes",
        "bundle": "3f2a9c1",
        "node": node,
        "content_hash": "a" * 64,
        "task_type": "statement-alignment",
        "verdict": verdict,
        "note": "Checked the Lean statement against the paper.",
    }
    if refers_to is not None:
        body["refers_to"] = refers_to
    return {"kind": "review", "review": body}


@pytest.fixture
def make_review():
    return lambda *a, **k: copy.deepcopy(review(*a, **k))
