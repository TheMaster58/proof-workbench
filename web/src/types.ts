// The proof graph written by `pwb build` (schema/proofgraph.schema.json, v1).

export type Status = "lean-checked" | "uses-sorry" | "mathlib" | "not-formalized" | "broken-link";
export type Severity = "error" | "warning" | "info";

export interface LeanEntry {
  name: string;
  found: boolean;
  statement?: string;
  file?: string;
  line_start?: number;
  line_end?: number;
  uses_sorry?: boolean;
  axioms?: string[];
}

export interface External {
  id: string;
  title: string;
  result?: string;
  url?: string;
}

export interface Step {
  id: string;
  label?: string;
  kind: string;
  text: string;
  uses: string[];
  external_uses?: string[];
  lean: LeanEntry[];
  mathlib: string[];
  content_hash: string;
  status: Status;
  rank: { score: number; reasons: string[] };
}

export interface Finding {
  check: "link" | "graph-diff" | "axioms" | "sorry" | "main-statement" | "structure" | "external";
  severity: Severity;
  node?: string;
  message: string;
  details?: Record<string, unknown>;
}

export interface ProofGraph {
  format: "pwb-proofgraph";
  version: 1;
  source?: {
    repo?: string;
    commit?: string;
    lean_version?: string;
    mathlib_rev?: string;
    source_dir?: string;
  };
  paper?: { title?: string; url?: string; macros?: Record<string, string> };
  main: string;
  external?: External[];
  ranking_rules: string;
  nodes: Step[];
  findings: Finding[];
}
