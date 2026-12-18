"""Canonical JSON and SHA-256 helpers.

Every hash in the project (node content hashes, ledger entry hashes, sealed
reviews) is computed over the same canonical form, so any implementation in
any language can reproduce it:

* keys sorted, no insignificant whitespace (separators "," and ":")
* UTF-8, non-ASCII characters written as-is
* no floats (the schemas only use integers), so number formatting is unambiguous
"""

from __future__ import annotations

import hashlib
import json
from typing import Any

ZERO_HASH = "0" * 64


def canonical_json(value: Any) -> bytes:
    return json.dumps(
        value,
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=False,
        allow_nan=False,
    ).encode("utf-8")


def sha256_hex(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def hash_value(value: Any) -> str:
    return sha256_hex(canonical_json(value))
