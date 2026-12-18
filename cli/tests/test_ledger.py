from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path

import pytest

from pwb import ledger
from pwb.cli import main
from pwb.hashing import ZERO_HASH

from conftest import ALICE, BOB, CAROL

T = ["2026-12-17T10:00:00Z", "2026-12-17T11:00:00Z", "2026-12-18T09:30:00Z", "2026-12-18T12:00:00Z"]


@pytest.fixture
def repo(tmp_path) -> Path:
    (tmp_path / "ledger").mkdir()
    return tmp_path


def _all(repo):
    return [e for _, e in ledger.load_entries(repo)[0]]


def test_orcid_checksum():
    assert ledger.orcid_is_valid(ALICE)
    assert ledger.orcid_is_valid(BOB)
    assert not ledger.orcid_is_valid("0000-0002-1825-0098")


def test_append_builds_a_chain(repo, make_review):
    p1, e1 = ledger.append(repo, make_review(ALICE), timestamp=T[0])
    p2, e2 = ledger.append(repo, make_review(BOB, "objection"), timestamp=T[1])
    p3, e3 = ledger.append(repo, make_review(ALICE, "resolution", refers_to=2), timestamp=T[2])

    assert e1["seq"] == 1 and e1["prev_hash"] == ZERO_HASH
    assert e2["prev_hash"] == e1["entry_hash"] and e3["prev_hash"] == e2["entry_hash"]
    assert p1.relative_to(repo).as_posix() == "ledger/2026/12/17/00000001.json"
    assert p3.relative_to(repo).as_posix() == "ledger/2026/12/18/00000003.json"

    report = ledger.verify(repo)
    assert report.ok, report.problems
    assert report.entries == 3 and report.head == e3["entry_hash"]


def test_hash_ignores_file_formatting(repo, make_review):
    path, _ = ledger.append(repo, make_review(), timestamp=T[0])
    data = json.loads(path.read_text(encoding="utf-8"))
    path.write_text(json.dumps(data), encoding="utf-8")  # compact, unsorted
    assert ledger.verify(repo).ok


def test_editing_an_entry_is_detected(repo, make_review):
    ledger.append(repo, make_review(), timestamp=T[0])
    path, _ = ledger.append(repo, make_review(BOB), timestamp=T[1])
    data = json.loads(path.read_text(encoding="utf-8"))
    data["review"]["verdict"] = "objection"
    path.write_text(json.dumps(data), encoding="utf-8")
    problems = ledger.verify(repo).problems
    assert any("entry_hash does not match" in p for p in problems)


def test_rewriting_an_entry_and_its_hash_breaks_the_chain(repo, make_review):
    p1, _ = ledger.append(repo, make_review(), timestamp=T[0])
    ledger.append(repo, make_review(BOB), timestamp=T[1])
    data = json.loads(p1.read_text(encoding="utf-8"))
    data["review"]["note"] = "rewritten"
    data["entry_hash"] = ledger.entry_hash(data)
    p1.write_text(json.dumps(data), encoding="utf-8")
    problems = ledger.verify(repo).problems
    assert any("prev_hash does not match" in p for p in problems)


def test_deleting_an_entry_is_detected(repo, make_review):
    ledger.append(repo, make_review(), timestamp=T[0])
    p2, _ = ledger.append(repo, make_review(BOB), timestamp=T[1])
    ledger.append(repo, make_review(CAROL), timestamp=T[2])
    p2.unlink()
    problems = ledger.verify(repo).problems
    assert any("expected seq 2" in p for p in problems)


def test_wrong_location_is_detected(repo, make_review):
    path, _ = ledger.append(repo, make_review(), timestamp=T[0])
    moved = repo / "ledger" / "2026" / "12" / "16" / path.name
    moved.parent.mkdir(parents=True)
    shutil.move(path, moved)
    assert any("expected ledger/2026/12/17" in p for p in ledger.verify(repo).problems)


def test_resolution_must_point_at_an_objection(repo, make_review):
    ledger.append(repo, make_review(), timestamp=T[0])
    with pytest.raises(ledger.LedgerError, match="must refer to an objection"):
        ledger.append(repo, make_review(BOB, "resolution", refers_to=1), timestamp=T[1])
    assert len(_all(repo)) == 1  # nothing written


def test_retraction_only_by_the_same_reviewer(repo, make_review):
    ledger.append(repo, make_review(ALICE), timestamp=T[0])
    with pytest.raises(ledger.LedgerError, match="only retract their own"):
        ledger.append(repo, make_review(BOB, "retraction", refers_to=1), timestamp=T[1])
    ledger.append(repo, make_review(ALICE, "retraction", refers_to=1), timestamp=T[1])
    assert ledger.verify(repo).ok


def test_reference_must_exist(repo, make_review):
    with pytest.raises(ledger.LedgerError, match="not an earlier entry"):
        ledger.append(repo, make_review(ALICE, "retraction", refers_to=5), timestamp=T[0])


def test_bad_orcid_rejected(repo, make_review):
    with pytest.raises(ledger.LedgerError, match="checksum"):
        ledger.append(repo, make_review("0000-0002-1825-0098"), timestamp=T[0])


def test_caller_cannot_set_chain_fields(repo, make_review):
    body = make_review()
    body["seq"] = 7
    with pytest.raises(ledger.LedgerError, match="set by the ledger"):
        ledger.append(repo, body, timestamp=T[0])


def test_sealed_then_revealed(repo, make_review):
    private = make_review(CAROL)["review"]
    salt = "s" * 32
    ledger.append(repo, {"kind": "sealed", "sealed_hash": ledger.sealed_hash(private, salt)}, timestamp=T[0])
    ledger.append(repo, make_review(ALICE), timestamp=T[1])

    with pytest.raises(ledger.LedgerError, match="does not match sealed entry"):
        ledger.append(repo, {"kind": "reveal", "reveals": 1, "review": private, "salt": "t" * 32}, timestamp=T[2])

    ledger.append(repo, {"kind": "reveal", "reveals": 1, "review": private, "salt": salt}, timestamp=T[2])
    assert ledger.verify(repo).ok

    with pytest.raises(ledger.LedgerError, match="already revealed"):
        ledger.append(repo, {"kind": "reveal", "reveals": 1, "review": private, "salt": salt}, timestamp=T[3])


def test_append_refuses_a_broken_ledger(repo, make_review):
    path, _ = ledger.append(repo, make_review(), timestamp=T[0])
    path.write_text("{ not json", encoding="utf-8")
    with pytest.raises(ledger.LedgerError, match="invalid ledger"):
        ledger.append(repo, make_review(BOB), timestamp=T[1])


# ------------------------------------------------------------ git history

def _git(repo, *args):
    subprocess.run(["git", "-C", str(repo), *args], check=True, capture_output=True)


@pytest.fixture
def git_repo(repo):
    _git(repo, "init", "-q", "-b", "main")
    _git(repo, "config", "user.email", "bot@example.org")
    _git(repo, "config", "user.name", "ledger-bot")
    _git(repo, "config", "commit.gpgsign", "false")
    return repo


def _commit_entry(repo, body, ts):
    path, entry = ledger.append(repo, body, timestamp=ts)
    _git(repo, "add", str(path))
    _git(repo, "commit", "-q", "-m", f"ledger: entry {entry['seq']}")
    return path


def test_git_history_ok(git_repo, make_review):
    _commit_entry(git_repo, make_review(), T[0])
    _commit_entry(git_repo, make_review(BOB), T[1])
    assert ledger.verify(git_repo, check_git=True).ok


def test_git_history_flags_modification(git_repo, make_review):
    path = _commit_entry(git_repo, make_review(), T[0])
    path.write_text(path.read_text(encoding="utf-8").replace("Checked", "Re-checked"), encoding="utf-8")
    _git(git_repo, "commit", "-q", "-am", "edit")
    problems = ledger.verify(git_repo, check_git=True).problems
    assert any("modified or deleted" in p for p in problems)


def test_git_history_flags_two_entries_in_one_commit(git_repo, make_review):
    ledger.append(git_repo, make_review(), timestamp=T[0])
    ledger.append(git_repo, make_review(BOB), timestamp=T[1])
    _git(git_repo, "add", "ledger")
    _git(git_repo, "commit", "-q", "-m", "two at once")
    problems = ledger.verify(git_repo, check_git=True).problems
    assert any("more than one ledger entry" in p for p in problems)


# ------------------------------------------------------------ CLI

def test_cli_append_and_verify(repo, make_review, tmp_path, capsys):
    body = tmp_path / "body.json"
    body.write_text(json.dumps(make_review()), encoding="utf-8")
    assert main(["ledger", "append", str(repo), "--body", str(body), "--timestamp", T[0]]) == 0
    assert main(["ledger", "verify", str(repo)]) == 0
    assert "Ledger OK: 1 entry" in capsys.readouterr().out


def test_cli_verify_fails_on_tampering(repo, make_review, capsys):
    path, _ = ledger.append(repo, make_review(), timestamp=T[0])
    path.write_text(path.read_text(encoding="utf-8").replace("approve", "objection"), encoding="utf-8")
    assert main(["ledger", "verify", str(repo)]) == 1
