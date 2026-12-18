# pwb

Command line tool for proof-workbench.

| Command | What it does |
| --- | --- |
| `pwb build --export E --mapping M [--source-root DIR] -o proofgraph.json` | Combine a Lean export and a paper mapping, run every check, rank steps |
| `pwb check proofgraph.json` | Print findings; exits 1 if there are errors |
| `pwb rank proofgraph.json [--top N]` | Steps in order of attention needed, with reasons |
| `pwb summary --export E [--main NAME]...` | Whole-project report: size, `sorry`, unusual axioms, how much of the project the main result needs |
| `pwb validate KIND FILE` | Check a file against a schema (`lean-export`, `mapping`, `proofgraph`, `ledger-entry`) |
| `pwb ledger verify [REPO] [--git]` | Recompute the ledger's hash chain and rules; `--git` also checks history only added entries |
| `pwb ledger append REPO --body B` | Validate and write the next entry (used by the ledger bot) |
| `pwb ledger seal --review R` | Make a sealed entry for a private project's review |

Exit codes: 0 success, 1 findings or problems, 2 invalid input.
