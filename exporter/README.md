# Lean exporter

Writes the `pwb-lean-export` JSON described in [`../schema/lean-export.schema.json`](../schema/lean-export.schema.json).

> **Status: first draft, not yet compiled.** Compiling it and fixing any API differences
> is the first Phase 1 task. Add a `lean-toolchain` file pinned to the same Lean
> version as the proofs you test against (the pilot repos' toolchain).

## Use in a proof repository

1. Add the package to the proof's `lakefile`:

   ```toml
   [[require]]
   name = "proofworkbench"
   git = "https://github.com/TheMaster58/proof-workbench"
   subDir = "exporter"
   ```

2. Create `Export.lean` next to the project's root module:

   ```lean
   import Tiny            -- the project's root module
   import ProofWorkbench
   #pwb_export Tiny "pwb-export.json"
   ```

3. Run it and build the bundle:

   ```sh
   lake build
   lake env lean Export.lean
   pwb build --export pwb-export.json --mapping mapping.yaml --source-root . -o proofgraph.json
   ```

## What it records per declaration

| Field | Source in Lean |
| --- | --- |
| `kind` | the `ConstantInfo` constructor |
| `statement` | `ppExpr` of the type |
| `type_deps` / `value_deps` | `Expr.getUsedConstants` on the type / the value |
| `axioms`, `uses_sorry` | `collectAxioms` (transitive), and whether it contains `sorryAx` |
| `module`, `line_start`, `line_end` | the module index and `findDeclarationRanges?` |

Hashes are computed by `pwb build --source-root`, which reads exactly those source lines.
