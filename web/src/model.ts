import type { Finding, ProofGraph, Severity, Status, Step } from "./types";

export const STATUS_LABEL: Record<Status, string> = {
  "lean-checked": "Checked by Lean",
  "uses-sorry": "Lean proof uses sorry",
  mathlib: "Cites Mathlib",
  "not-formalized": "Not formalized",
  "broken-link": "Lean link broken",
};

/** "16 checked by Lean": how each status reads after a count. */
export const STATUS_COUNT_LABEL: Record<Status, string> = {
  "lean-checked": "checked by Lean",
  "uses-sorry": "with sorry in Lean",
  mathlib: "citing Mathlib",
  "not-formalized": "not formalized",
  "broken-link": "with a broken Lean link",
};

/** What a reviewer has to do about a step in each status. */
export const STATUS_HINT: Record<Status, string> = {
  "lean-checked": "Lean has checked the proof. Check that the statement says what the paper says.",
  "uses-sorry": "The Lean proof is unfinished. Read the paper's argument for the missing part.",
  mathlib: "Relies on an existing Mathlib result. Check that it is the right one.",
  "not-formalized": "Only the written argument exists. A person has to check it.",
  "broken-link": "The linked Lean declaration does not exist. Fix the mapping first.",
};

export interface OutlineItem {
  id: string;
  depth: number;
  /** Already shown higher up in the outline; its dependencies are listed there. */
  repeat: boolean;
  children: OutlineItem[];
}

export interface Edge {
  from: string; // the step that is used
  to: string; // the step that uses it
  kind: "paper" | "lean-only" | "paper-only";
}

export interface Model {
  graph: ProofGraph;
  steps: Step[];
  byId: Map<string, Step>;
  usedBy: Map<string, string[]>;
  findingsByStep: Map<string, Finding[]>;
  generalFindings: Finding[];
  attention: Step[];
  outline: OutlineItem;
  offPath: string[];
  edges: Edge[];
  counts: { status: Record<Status, number>; severity: Record<Severity, number> };
}

export class GraphError extends Error {}

/** Check the parts of a proof graph the viewer relies on, with messages a person can act on. */
export function parseGraph(value: unknown): ProofGraph {
  if (typeof value !== "object" || value === null) throw new GraphError("The file is not a JSON object.");
  const g = value as Partial<ProofGraph>;
  if (g.format !== "pwb-proofgraph") {
    throw new GraphError("This is not a proof graph. Open the proofgraph.json written by `pwb build`.");
  }
  if (g.version !== 1) throw new GraphError(`This viewer reads proof graph version 1; the file is version ${String(g.version)}.`);
  if (!Array.isArray(g.nodes) || !Array.isArray(g.findings) || typeof g.main !== "string") {
    throw new GraphError("The proof graph is missing its steps, findings or main result.");
  }
  if (!g.nodes.some((n) => n.id === g.main)) throw new GraphError(`The main result '${g.main}' is not one of the steps.`);
  return g as ProofGraph;
}

export function buildModel(graph: ProofGraph): Model {
  const steps = graph.nodes;
  const byId = new Map(steps.map((s) => [s.id, s]));

  const usedBy = new Map<string, string[]>(steps.map((s) => [s.id, []]));
  for (const s of steps) for (const u of s.uses) usedBy.get(u)?.push(s.id);

  const findingsByStep = new Map<string, Finding[]>();
  const generalFindings: Finding[] = [];
  for (const f of graph.findings) {
    if (f.node && byId.has(f.node)) {
      const list = findingsByStep.get(f.node) ?? [];
      list.push(f);
      findingsByStep.set(f.node, list);
    } else generalFindings.push(f);
  }

  const attention = [...steps].sort((a, b) => b.rank.score - a.rank.score || a.id.localeCompare(b.id));

  // Outline: the main result, then what it uses, recursively. A step met again is shown once more
  // as a reference, without repeating its subtree.
  const seen = new Set<string>();
  const walk = (id: string, depth: number): OutlineItem => {
    const repeat = seen.has(id);
    seen.add(id);
    const step = byId.get(id);
    const children = repeat || !step ? [] : step.uses.filter((u) => byId.has(u)).map((u) => walk(u, depth + 1));
    return { id, depth, repeat, children };
  };
  const outline = walk(graph.main, 0);
  const offPath = steps.filter((s) => !seen.has(s.id)).map((s) => s.id);

  const edges: Edge[] = [];
  const flagged = new Map<string, Set<string>>(); // "from>to" pairs flagged as paper-only
  for (const f of graph.findings) {
    if (f.check !== "graph-diff" || !f.node) continue;
    const details = f.details ?? {};
    for (const dep of (details.lean_only as string[] | undefined) ?? []) {
      if (byId.has(dep)) edges.push({ from: dep, to: f.node, kind: "lean-only" });
    }
    for (const dep of (details.paper_only as string[] | undefined) ?? []) {
      const set = flagged.get(f.node) ?? new Set<string>();
      set.add(dep);
      flagged.set(f.node, set);
    }
  }
  for (const s of steps) {
    for (const u of s.uses) {
      if (byId.has(u)) edges.push({ from: u, to: s.id, kind: flagged.get(s.id)?.has(u) ? "paper-only" : "paper" });
    }
  }

  const status = { "lean-checked": 0, "uses-sorry": 0, mathlib: 0, "not-formalized": 0, "broken-link": 0 } as Record<Status, number>;
  for (const s of steps) status[s.status] += 1;
  const severity = { error: 0, warning: 0, info: 0 } as Record<Severity, number>;
  for (const f of graph.findings) severity[f.severity] += 1;

  return {
    graph,
    steps,
    byId,
    usedBy,
    findingsByStep,
    generalFindings,
    attention,
    outline,
    offPath,
    edges,
    counts: { status, severity },
  };
}

export function stepTitle(step: Step): string {
  return step.label ?? step.id;
}

/** Case-insensitive search over a step's label, id, text and Lean names. */
export function matches(step: Step, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [step.label ?? "", step.id, step.text, ...step.lean.map((l) => l.name)].some((s) => s.toLowerCase().includes(q));
}
