# "Verified" policy, v1 (proposal, to be tested in the pilot)

A proof is **verified under policy v1** at a given bundle (commit) when all of these hold for
that bundle's content hashes. Sign-offs on an older content hash do not count.

1. **Main statement.** At least 3 distinct reviewers approve `statement-alignment` for the main theorem.
2. **Linked statements.** Every step on the path to the main theorem that has Lean code has at
   least 2 distinct `statement-alignment` approvals.
3. **New definitions.** Every new definition those steps rely on has at least 2 distinct
   `definition-fidelity` approvals.
4. **Each step.** Every step on the path to the main theorem is either
   - Lean-checked (no `sorry`, only standard axioms), or
   - approved by at least 2 distinct reviewers for `informal-step`.
5. **Mismatches.** Every paper/Lean dependency mismatch on that path has at least 1
   `proof-equivalence` approval.
6. **No open objections.** Every objection on that path has a later resolution.
7. **Independence.** Reviewers who declared a conflict of interest for the proof do not count
   towards the numbers above.

Changes to this policy are made by publishing a new version file; old versions stay so past
results can be re-evaluated.
