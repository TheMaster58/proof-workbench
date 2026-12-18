# GitHub Action

Builds a Lean proof, runs the exporter, and produces `proofgraph.json` as a workflow artifact.

```yaml
# .github/workflows/proof-review.yml in the proof's repository
name: Proof review bundle
on: [push, release]
jobs:
  bundle:
    runs-on: ubuntu-latest
    permissions:
      contents: read
      id-token: write   # used from Phase 3 to upload to the hosted service
    steps:
      - uses: actions/checkout@v4
      - uses: TheMaster58/proof-workbench/action@main
        with:
          mapping: mapping.yaml
          fail-on: never   # report findings without failing the build
```

The proof repository needs the exporter as a Lake dependency and an `Export.lean` file; see [`../exporter/README.md`](../exporter/README.md).
