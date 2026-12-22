# Pilot: OpenAI's abc release

Runs the whole pipeline on "The abc conjecture" (OpenAI, December 11, 2026) in
[openai/math](https://github.com/openai/math): the paper's LaTeX source and the Lean files
under `OAI.NumberTheory.ABC` (333 files, about 36,000 lines; with what they import from
other OAI folders, about 570 modules).

It runs in GitHub Actions ([`pilot-abc.yml`](../../.github/workflows/pilot-abc.yml)). Start it
from the Actions tab ("pilot-abc" → Run workflow); a push to a branch named `pilot/...` that
changes these files also starts it.

The run:

1. checks out `lean/` and the abc paper's folder of openai/math at a pinned commit (by default
   the Beal pilot's commit, so it reuses that build cache; the abc files did not change between
   that commit and December 19)
2. downloads Mathlib's build cache and builds `OAI.NumberTheory.ABC.Main` (classical abc) and
   `OAI.NumberTheory.ABC.Effective.Main` (effective abc)
3. runs the exporter on every module under `OAI.NumberTheory.ABC`
4. drafts `mapping.yaml` with [`build_mapping.py`](build_mapping.py), from the paper and the export
5. runs `pwb summary`, `pwb build` and `pwb rank`
6. uploads the results and commits them to `abc/` on the
   [`pilot-results`](https://github.com/TheMaster58/proof-workbench/tree/pilot-results/abc) branch

## The mapping is a draft

The mapping is built in the run because its Lean steps are read from the export.

- **Paper steps:** every numbered result, including the lettered headline results Theorems A to D
  (the parser in [`../beal/tex_to_mapping.py`](../beal/tex_to_mapping.py) now reads `mainthm`),
  plus the classical abc inequality, which the paper deduces in an unnumbered proof after
  Proposition 4.1. Three references are dropped by hand because they point at the statement a
  result helps prove, not at something it uses; kept, two of them make circular dependencies.
  Each is explained in `build_mapping.py`.
- **Lean steps (`lean-*`):** project theorems that the comparator theorems' proofs call directly.
  Fields of a structure count as one step for the structure, so `Effective.EffectiveBound` is
  one step linked to the structure and its nine fields, not seven separate steps.
- **External results:** each `\cite` in a proof becomes an entry under `external`, named from the
  bibliography, and the step lists it in `external_uses`. Theorem A's proof now points at
  Theorem A and Appendix A of the Vojta release. pwb reports each such step at info level.
- **Flags:** a result with no proof environment of its own is flagged `no-proof-environment`
  (Proposition 4.1, proved in the running text, and Theorem 9.1, imported from another release).
  pwb reports it as a tree-building warning.
- **Comparator steps:** `cmp-classical` (ClassicalABC.lean, the main step) and `cmp-effective`
  (EffectiveABC.lean).

No paper step is linked to Lean, because no numbered result has the same statement as a Lean
theorem. Theorem A states its constant as a tower of height 6, while the Lean theorem
`explicit_abc_bound` uses `cutoff`, defined in `Effective/Statement.lean`. Linking is the
paper-Lean linking review task.
