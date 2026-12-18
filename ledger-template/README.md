# Proof review ledger

The public, append-only record of human review of AI-generated proofs: who checked which step
of which proof, what they concluded, and when. Every entry is one JSON file; nothing is ever
edited or deleted. A correction is a new entry.

## Layout

```text
ledger/YYYY/MM/DD/<seq>.json   one entry per file, seq is 8 digits (00000001, 00000002, ...)
policy/                        versioned definitions of "verified"
```

Entry format: [`ledger-entry.schema.json`](https://github.com/TheMaster58/proof-workbench/blob/main/schema/ledger-entry.schema.json).
Each entry includes `prev_hash` (the previous entry's `entry_hash`) and its own `entry_hash`
(SHA-256 of the entry in canonical JSON without `entry_hash`), so the ledger is a hash chain
on its own, independent of git.

## Check it yourself

```sh
git clone https://github.com/TheMaster58/proof-ledger
pip install "proof-workbench @ git+https://github.com/TheMaster58/proof-workbench#subdirectory=cli"
pwb ledger verify proof-ledger --git
```

This recomputes every hash and link, checks each reference (resolutions point at objections,
people only retract their own entries, sealed reviews match their reveals), and checks that git
history only ever added entries, one per commit. CI runs the same check on every push.

## Repository settings (set these when creating the repo)

- [ ] Public repository
- [ ] Branch protection on `main`: block force pushes and deletions, require the `verify` check
- [ ] Only the ledger bot (a GitHub App) may push to `main`; nobody else has write access
- [ ] Require signed commits
- [ ] Monthly release archived to Zenodo (GitHub integration) for an independent copy

## Data licence

Open question: CC0 or CC BY 4.0. Decide before the first real entry.
