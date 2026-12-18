# tiny-lean

A real (core-Lean, no Mathlib) project used to test the exporter end to end:

```sh
lake build ProofWorkbench Tiny
lake env lean Export.lean          # writes pwb-export.json
pwb build --export pwb-export.json --mapping mapping.yaml --source-root . -o proofgraph.json --fail-on never
```

Planted problems that `pwb` must find: `Tiny.lt_succ` uses `sorry` (so the main theorem does too),
and the main theorem's Lean proof uses a helper and Lemma 3 while the paper cites Lemmas 1 and 2.
