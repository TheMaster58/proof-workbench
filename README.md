# proof-workbench

Tools for **human** review of AI-generated mathematical proofs.

AI systems now release papers that claim proofs of open problems together with Lean
formalizations. Checking them is slow: the paper and the Lean code can disagree, parts may be
unformalized or rely on `sorry`, and nobody knows which steps have actually been checked by a
person. proof-workbench does three things:

1. **Deterministic checks.** It links each step of the paper to its Lean code and reports, with
   certainty, what a program can establish: missing links, dependencies that appear only in the
   paper or only in Lean, non-standard axioms, `sorry`, and a changed main statement.
2. **Attention ranking.** It ranks steps by how much human attention they need, using
   published rules, with the reason shown for every score.
3. **A public sign-off ledger.** Every human verdict (approval, objection, resolution,
   retraction) is one file in a public git repo, hash-chained and bound to the exact content
   that was reviewed, so anyone can audit who verified what.

There is no AI in the product. Every judgement about meaning is a human task.

## Status

Phase 1 (extraction core) in progress.

| Part | Folder | State |
| --- | --- | --- |
| Schemas | [`schema/`](schema/) | v1 drafted |
| CLI `pwb`: build, checks, ranking, ledger | [`cli/`](cli/) | working, 44 tests |
| Lean exporter | [`exporter/`](exporter/) | works on Lean v4.34.1; tested end to end in CI |
| GitHub Action | [`action/`](action/) | builds the bundle; uploads it to the hosted app with a GitHub OIDC token |
| Ledger repo template | [`ledger-template/`](ledger-template/) | drafted |
| Home page and viewer | [`web/`](web/) | Phase 2, live on GitHub Pages: [home](https://themaster58.github.io/proof-workbench/), [viewer](https://themaster58.github.io/proof-workbench/viewer.html) |
| Hosted app: ORCID sign-in, projects, uploads | [`platform/`](platform/) | Phase 3, built; not deployed yet |

## Try it

```sh
python -m pip install -e "cli[dev]"

# build the example bundle: a toy proof with deliberate problems
pwb build --export examples/tiny/export.json --mapping examples/tiny/mapping.yaml \
          -o /tmp/proofgraph.json --fail-on never
pwb rank /tmp/proofgraph.json

# verify the sample ledger
pwb ledger verify examples/ledger
```

A second example, [`examples/tiny-lean`](examples/tiny-lean), is a real Lean project: CI builds it,
runs the exporter and checks that `pwb build` finds its planted problems.

The example's main theorem is flagged because its Lean proof takes a different route from the
paper (it skips Lemma 2 and goes through Lemma 4, which still uses `sorry`).

## How the pieces fit

```text
proof repo (Lean + mapping) --GitHub Action--> proofgraph.json --> web app (viewer, review tasks)
                                                                        |
reviewers (ORCID) ------------------------------------------------------+
                                                                        v
                         ledger bot (GitHub App) --one signed commit per entry--> public ledger repo
                                                                        |
                                                  anyone: git clone + pwb ledger verify --git
```

## Two repositories

- **proof-workbench** (this repo): the code, Apache-2.0.
- **proof-ledger**: the public ledger, created from [`ledger-template/`](ledger-template/).
  Both live under [TheMaster58](https://github.com/TheMaster58).

## Licence

Code: [Apache-2.0](LICENSE). Ledger data licence: to be decided (CC0 or CC BY 4.0).
