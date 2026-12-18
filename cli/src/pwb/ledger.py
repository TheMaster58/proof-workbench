"""The public sign-off ledger: one JSON file per entry in a git repository.

Layout of a ledger repo::

    ledger/YYYY/MM/DD/<seq, 8 digits>.json

Each entry carries `prev_hash` (the previous entry's `entry_hash`) and its own
`entry_hash` (SHA-256 of the entry in canonical JSON, without `entry_hash`),
so the ledger is a hash chain that does not depend on git. Git adds a second,
independent chain plus signatures; `verify(..., check_git=True)` also checks
that history only ever added ledger files, one per commit.

Three kinds of entry:

* ``review``: a public sign-off, objection, resolution or retraction
* ``sealed``: a review from a private project; only
  ``sha256(canonical({"review": ..., "salt": ...}))`` is public
* ``reveal``: publishes a sealed review once its project goes public
"""

from __future__ import annotations

import json
import secrets
import subprocess
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from .hashing import ZERO_HASH, hash_value
from .schemas import schema_errors

LEDGER_DIR = "ledger"
TOP_KEYS = {"format", "version", "seq", "prev_hash", "timestamp", "kind", "entry_hash"}
KIND_KEYS = {
    "review": {"review"},
    "sealed": {"sealed_hash"},
    "reveal": {"reveals", "review", "salt"},
}
NEEDS_REFERENCE = {"resolution", "retraction"}


class LedgerError(Exception):
    """The ledger is invalid, or an entry cannot be appended."""


@dataclass
class Report:
    entries: int = 0
    head: str | None = None
    problems: list[str] = field(default_factory=list)

    @property
    def ok(self) -> bool:
        return not self.problems


# ---------------------------------------------------------------- helpers

def orcid_is_valid(orcid: str) -> bool:
    """ISO 7064 MOD 11-2 checksum used by ORCID iDs."""
    digits = orcid.replace("-", "")
    if len(digits) != 16 or not digits[:15].isdigit():
        return False
    total = 0
    for ch in digits[:15]:
        total = (total + int(ch)) * 2
    check = (12 - total % 11) % 11
    expected = "X" if check == 10 else str(check)
    return digits[15] == expected


def entry_hash(entry: dict[str, Any]) -> str:
    return hash_value({k: v for k, v in entry.items() if k != "entry_hash"})


def sealed_hash(review: dict[str, Any], salt: str) -> str:
    return hash_value({"review": review, "salt": salt})


def new_salt() -> str:
    return secrets.token_hex(16)


def relative_path(entry: dict[str, Any]) -> str:
    day = entry["timestamp"][:10].split("-")
    return f"{LEDGER_DIR}/{day[0]}/{day[1]}/{day[2]}/{entry['seq']:08d}.json"


def _utc_now() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).strftime("%Y-%m-%dT%H:%M:%SZ")


def serialize(entry: dict[str, Any]) -> str:
    """How entries are written to disk. Formatting does not affect the hash."""
    return json.dumps(entry, indent=2, sort_keys=True, ensure_ascii=False) + "\n"


# ---------------------------------------------------------------- loading

def load_entries(repo: str | Path) -> tuple[list[tuple[str, dict[str, Any]]], list[str]]:
    root = Path(repo)
    base = root / LEDGER_DIR
    problems: list[str] = []
    loaded: list[tuple[str, dict[str, Any]]] = []
    if not base.is_dir():
        return loaded, problems
    for path in sorted(base.rglob("*")):
        if path.is_dir():
            continue
        rel = path.relative_to(root).as_posix()
        if path.name == ".gitkeep":
            continue
        if path.suffix != ".json":
            problems.append(f"{rel}: unexpected file in the ledger folder")
            continue
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as exc:
            problems.append(f"{rel}: cannot be read as JSON ({exc})")
            continue
        if not isinstance(data, dict) or not isinstance(data.get("seq"), int):
            problems.append(f"{rel}: not a ledger entry (no integer seq)")
            continue
        loaded.append((rel, data))
    loaded.sort(key=lambda item: item[1]["seq"])
    return loaded, problems


# ---------------------------------------------------------------- checking

def check_entries(entries: list[tuple[str, dict[str, Any]]]) -> list[str]:
    """All chain and content rules. `entries` must be sorted by seq."""
    problems: list[str] = []
    by_seq: dict[int, dict[str, Any]] = {}
    revealed: set[int] = set()
    prev_hash = ZERO_HASH
    prev_time = ""

    for index, (rel, entry) in enumerate(entries, start=1):
        label = f"entry {entry.get('seq')} ({rel})"

        for err in schema_errors("ledger-entry", entry):
            problems.append(f"{label}: schema: {err}")
        kind = entry.get("kind")
        allowed = TOP_KEYS | KIND_KEYS.get(kind, set())
        extra = sorted(set(entry) - allowed)
        if extra:
            problems.append(f"{label}: unexpected fields {extra}")

        if entry.get("seq") != index:
            problems.append(f"{label}: expected seq {index} (entries must be numbered 1, 2, 3 ... with no gaps or repeats)")
        if entry.get("prev_hash") != prev_hash:
            problems.append(f"{label}: prev_hash does not match the previous entry's entry_hash")
        recomputed = entry_hash(entry)
        if entry.get("entry_hash") != recomputed:
            problems.append(f"{label}: entry_hash does not match its contents (expected {recomputed})")
        timestamp = entry.get("timestamp", "")
        if isinstance(timestamp, str) and len(timestamp) >= 10:
            if timestamp < prev_time:
                problems.append(f"{label}: timestamp is earlier than the previous entry's")
            prev_time = timestamp
            if rel != relative_path(entry):
                problems.append(f"{label}: stored at {rel}, expected {relative_path(entry)}")

        seq = entry.get("seq")
        review = entry.get("review")
        if isinstance(review, dict):
            orcid = review.get("reviewer", {}).get("orcid", "")
            if orcid and not orcid_is_valid(orcid):
                problems.append(f"{label}: ORCID iD {orcid} fails its checksum")
            verdict = review.get("verdict")
            ref = review.get("refers_to")
            if verdict in NEEDS_REFERENCE and ref is None:
                problems.append(f"{label}: a {verdict} must name the entry it refers to (refers_to)")
            if ref is not None:
                target = by_seq.get(ref)
                if target is None:
                    problems.append(f"{label}: refers_to {ref}, which is not an earlier entry")
                elif target.get("kind") not in ("review", "reveal"):
                    problems.append(f"{label}: refers_to {ref}, which is not a review")
                else:
                    target_review = target["review"]
                    if verdict == "resolution" and target_review.get("verdict") != "objection":
                        problems.append(f"{label}: a resolution must refer to an objection")
                    if verdict == "retraction" and target_review.get("reviewer", {}).get("orcid") != orcid:
                        problems.append(f"{label}: reviewers can only retract their own entries")

        if kind == "reveal":
            target_seq = entry.get("reveals")
            target = by_seq.get(target_seq)
            if target is None or target.get("kind") != "sealed":
                problems.append(f"{label}: reveals {target_seq}, which is not an earlier sealed entry")
            elif target_seq in revealed:
                problems.append(f"{label}: sealed entry {target_seq} was already revealed")
            elif isinstance(review, dict) and sealed_hash(review, entry.get("salt", "")) != target.get("sealed_hash"):
                problems.append(f"{label}: revealed review does not match sealed entry {target_seq}")
            else:
                revealed.add(target_seq)

        if isinstance(seq, int):
            by_seq[seq] = entry
        prev_hash = entry.get("entry_hash", "")

    return problems


def check_git_history(repo: str | Path) -> list[str]:
    """History may only ever add ledger files, at most one per commit."""
    try:
        out = subprocess.run(
            ["git", "-C", str(repo), "log", "--format=commit %H", "--name-status", "--no-renames", "--", LEDGER_DIR],
            check=True,
            capture_output=True,
            text=True,
        ).stdout
    except (OSError, subprocess.CalledProcessError) as exc:
        return [f"git history could not be read: {exc}"]

    problems: list[str] = []
    commit = None
    added_here = 0
    for line in out.splitlines():
        if line.startswith("commit "):
            commit = line.split()[1][:12]
            added_here = 0
            continue
        if not line.strip():
            continue
        status, _, path = line.partition("\t")
        if path.endswith(".gitkeep"):
            continue
        if status != "A":
            problems.append(f"commit {commit}: {path} was modified or deleted (status {status}); entries may only be added")
        else:
            added_here += 1
            if added_here == 2:
                problems.append(f"commit {commit}: adds more than one ledger entry")
    return problems


def verify(repo: str | Path, check_git: bool = False) -> Report:
    entries, problems = load_entries(repo)
    problems = problems + check_entries(entries)
    if check_git:
        problems += check_git_history(repo)
    head = entries[-1][1].get("entry_hash") if entries else None
    return Report(entries=len(entries), head=head, problems=problems)


# ---------------------------------------------------------------- appending

def append(repo: str | Path, body: dict[str, Any], timestamp: str | None = None) -> tuple[Path, dict[str, Any]]:
    """Validate `body` against the existing ledger and write it as the next entry.

    `body` holds the kind-specific fields, e.g. ``{"kind": "review", "review": {...}}``.
    The caller (the ledger bot) commits the returned file, one entry per commit.
    """
    entries, load_problems = load_entries(repo)
    problems = load_problems + check_entries(entries)
    if problems:
        raise LedgerError("refusing to append to an invalid ledger:\n  " + "\n  ".join(problems))

    reserved = TOP_KEYS & set(body) - {"kind"}
    if reserved:
        raise LedgerError(f"fields {sorted(reserved)} are set by the ledger, not the caller")

    last = entries[-1][1] if entries else None
    entry: dict[str, Any] = {
        "format": "pwb-ledger-entry",
        "version": 1,
        "seq": (last["seq"] + 1) if last else 1,
        "prev_hash": last["entry_hash"] if last else ZERO_HASH,
        "timestamp": timestamp or _utc_now(),
        **body,
    }
    if last and entry["timestamp"] < last["timestamp"]:
        entry["timestamp"] = last["timestamp"]
    entry["entry_hash"] = entry_hash(entry)

    rel = relative_path(entry)
    problems = check_entries(entries + [(rel, entry)])
    if problems:
        raise LedgerError("entry rejected:\n  " + "\n  ".join(problems))

    path = Path(repo) / rel
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "x", encoding="utf-8") as fh:  # never overwrite
        fh.write(serialize(entry))
    return path, entry
