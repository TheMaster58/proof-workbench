# Web app (Phases 2 and 3)

Not started yet. Planned stack:

- Next.js (TypeScript) on Vercel
- Cytoscape.js with ELK layout for the proof graph, KaTeX for math, Shiki for Lean code
- ORCID sign-in (GitHub optional)
- Upstash Redis for task claims, locks, sessions and notification queues
- Sign-offs written to the public ledger repo by a GitHub App ("ledger bot") that queues
  entries and commits them one at a time using the `pwb ledger append` rules

Phase 2 starts as a static viewer that reads `proofgraph.json`
(see [`../examples/tiny/proofgraph.json`](../examples/tiny/proofgraph.json) for real input).
