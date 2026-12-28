# Home page and viewer (Phase 2)

The site has two pages. `index.html` is the home page (`src/HomePage.tsx`): what the project does, with
the toy proof from `examples/tiny` to try. Its scores, Lean statements and ledger entries are checked
against the repository's own files by `src/home.test.ts`; the abc and PFR figures come from the
`pilot-results` branch and are updated by hand. `viewer.html` is the viewer. Links to a proof or a step
at the site's root, where the viewer used to be, go on to `viewer.html`.

## Viewer

A static web app for reviewing a proof graph (`proofgraph.json` from `pwb build`):

- **Attention order**: steps ranked by the published rules, with the reason for each score
- **Outline**: the main result, then what each step uses
- **Findings**: every check result, linked to its step
- **Step page**: the paper's text (typeset with KaTeX and the paper's own macros) next to the Lean
  statement and the exact source lines, fetched from GitHub at the commit the bundle was built from
- **Map**: the dependency graph; blue dashed lines are dependencies only Lean has, red dashed lines
  dependencies only the paper has. Filters hide steps by status, steps that exist only in Lean, and
  steps the main result does not need

Large proofs: above 400 steps the map shows the neighbourhood of the chosen step (up to 60 steps,
nearest and highest-scoring first) instead of the whole graph, lists show 200 steps at a time, the
outline opens one branch at a time, and long Uses / Used by lists are cut to 30 until asked. Smaller
maps are laid out once, in a web worker, and filters only hide nodes. The fourth example,
`beal-lean` (every Lean declaration the Beal result needs, 5,708 steps), is built by
`pilots/beal/build_lean_graph.py` and serves as the stress test.

It opens four examples (the Beal pilot, `beal-lean`, `tiny-lean`, `tiny`) or any `proofgraph.json` you open or drop
on the page. Opened files stay in your browser. `?data=<url>` loads a proof graph from a URL, and
`#step=<id>` links to a step.

```sh
npm install
npm run dev        # local development
npm test           # unit tests (vitest)
npm run build      # static site in dist/
npm run e2e        # browser tests (Playwright) against the built site
```

Deployed to GitHub Pages by `.github/workflows/pages.yml`.

Stack: React, TypeScript and Vite; KaTeX for math; Cytoscape.js with the ELK layered layout (elkjs in a
web worker) for the map; STIX Two Text for paper text, Atkinson Hyperlegible for the interface and JuliaMono for Lean.
