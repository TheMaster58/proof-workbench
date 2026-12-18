"""Load and apply the JSON Schemas shipped with the package.

The canonical copies live in the repo's top-level `schema/` folder; the
package carries identical copies in `pwb/schemas/` (a test keeps them in sync).
"""

from __future__ import annotations

import json
from functools import lru_cache
from importlib import resources
from typing import Any

from jsonschema import Draft202012Validator

SCHEMA_FILES = {
    "lean-export": "lean-export.schema.json",
    "mapping": "mapping.schema.json",
    "proofgraph": "proofgraph.schema.json",
    "ledger-entry": "ledger-entry.schema.json",
}


@lru_cache(maxsize=None)
def load_schema(name: str) -> dict[str, Any]:
    filename = SCHEMA_FILES[name]
    text = resources.files("pwb").joinpath("schemas", filename).read_text(encoding="utf-8")
    return json.loads(text)


@lru_cache(maxsize=None)
def _validator(name: str) -> Draft202012Validator:
    return Draft202012Validator(load_schema(name))


def schema_errors(name: str, document: Any) -> list[str]:
    """Return human-readable schema errors (empty list when valid)."""
    errors = sorted(_validator(name).iter_errors(document), key=lambda e: list(e.absolute_path))
    out = []
    for err in errors:
        where = "/".join(str(p) for p in err.absolute_path) or "(root)"
        out.append(f"{where}: {err.message}")
    return out
