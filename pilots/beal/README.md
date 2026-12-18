# Pilot: OpenAI's Beal release

Runs the whole pipeline on the Lean formalization of "Beal's conjecture and primes of order
three" in [openai/math](https://github.com/openai/math) (655 Lean files, about 98,000 lines,
Lean v4.34.1, Mathlib).

It runs in GitHub Actions ([`pilot-beal.yml`](../../.github/workflows/pilot-beal.yml)) because it
needs Mathlib's build cache. Start it from the Actions tab ("pilot-beal" → Run workflow).

The run:

1. checks out only the `lean/` folder of openai/math at a pinned commit
2. downloads Mathlib's build cache and builds `OAI.NumberTheory.Beal.FermatLastTheorem` and
   everything it imports (the build folder is cached between runs)
3. runs the exporter on every module under `OAI.NumberTheory.Beal`
4. runs `pwb summary` (whole-project report) and `pwb build` with [`mapping.yaml`](mapping.yaml)
5. uploads `beal-export.json`, `summary.json`, `summary.txt` and `proofgraph.json` as artifacts

Results are also committed to the [`pilot-results`](https://github.com/TheMaster58/proof-workbench/tree/pilot-results/beal)
branch, so they can be read with plain git.
