# Control: a human-written proof (PFR)

To see what the workbench does with a proof people wrote, this runs the same pipeline on
[teorth/pfr](https://github.com/teorth/pfr): the formalization of Marton's conjecture
(the polynomial Freiman-Ruzsa conjecture) by Gowers, Green, Manners and Tao, formalized by a
team of people since November 2023. About 21,000 lines of Lean in 71 files.

Unlike the AI releases, PFR has a [blueprint](https://teorth.github.io/pfr/blueprint/): each
result in `blueprint/src/chapter/*.tex` has a `\label`, the Lean names that formalize it
(`\lean{...}`), `\leanok` when it is done, and `\uses{...}` for what it depends on. People
wrote those links, so [`blueprint_to_mapping.py`](blueprint_to_mapping.py) only copies them into
a pwb mapping. Lean names that PFR itself does not define (Mathlib, or dependencies such as
AddCombi) go under `mathlib`.

It runs in GitHub Actions ([`pilot-pfr.yml`](../../.github/workflows/pilot-pfr.yml)). PFR uses
a newer Lean than openai/math, so the run builds a copy of the exporter with PFR's toolchain.
Results go to `pfr/` on the
[`pilot-results`](https://github.com/TheMaster58/proof-workbench/tree/pilot-results/pfr)
branch, with `blueprint-report.json`, which sets the blueprint's own claims (`\leanok`) next
to what the export shows.
