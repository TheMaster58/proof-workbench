"""Recognise Lean structures and their fields in an export.

The exporter records every declaration on its own, so a structure such as

    structure EffectiveBound : Prop where
      bound : ...
      strict : ...

shows up as an inductive type plus one theorem (or definition) per field. When
steps are chosen from Lean code, those fields are one notion, not seven results.
This module finds them from the export alone: a field is a theorem or definition
named `S.f`, declared inside the source lines of the inductive type `S`, where `S`
has exactly one constructor (Lean's structures are one-constructor inductives).
"""

from __future__ import annotations

from typing import Any

# Declarations Lean generates for every inductive type; they are not fields.
GENERATED = frozenset({"rec", "recOn", "casesOn", "below", "brecOn", "binductionOn", "ibelow",
                       "noConfusion", "noConfusionType", "ctorIdx", "sizeOf_spec", "mk.injEq",
                       "mk.inj", "mk.sizeOf_spec", "ext", "ext_iff", "eta"})


def _within(inner: dict[str, Any], outer: dict[str, Any]) -> bool:
    if not all(k in d for d in (inner, outer) for k in ("line_start", "line_end")):
        return False
    same_file = inner.get("module") == outer.get("module") and inner.get("file") == outer.get("file")
    return same_file and outer["line_start"] <= inner["line_start"] and inner["line_end"] <= outer["line_end"]


def structures(decls: dict[str, dict[str, Any]]) -> dict[str, list[str]]:
    """Map each structure in the export to its fields, in source order."""
    constructors: dict[str, int] = {}
    for name, decl in decls.items():
        if decl["kind"] == "constructor" and "." in name:
            parent = name.rsplit(".", 1)[0]
            constructors[parent] = constructors.get(parent, 0) + 1
    out: dict[str, list[str]] = {}
    for name, decl in decls.items():
        if decl["kind"] not in {"theorem", "definition"} or "." not in name:
            continue
        parent, field = name.rsplit(".", 1)
        owner = decls.get(parent)
        if owner is None or owner["kind"] != "inductive" or constructors.get(parent) != 1:
            continue
        if field in GENERATED or field.startswith("_") or not _within(decl, owner):
            continue
        out.setdefault(parent, []).append(name)
    for fields in out.values():
        fields.sort(key=lambda n: (decls[n].get("line_start", 0), n))
    return out


def structure_of(decls: dict[str, dict[str, Any]], name: str,
                 index: dict[str, list[str]] | None = None) -> str | None:
    """The structure that `name` is a field of, or None."""
    index = structures(decls) if index is None else index
    if "." not in name:
        return None
    parent = name.rsplit(".", 1)[0]
    return parent if name in index.get(parent, ()) else None
