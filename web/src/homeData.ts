import toy from "../../examples/tiny/proofgraph.json";
import type { ProofGraph, Status, Step } from "./types";

/** The toy proof from examples/tiny: scores, statuses and Lean statements come from `pwb build`. */
export const TOY = toy as unknown as ProofGraph;

interface Copy {
  text: string;
  proof?: string;
  /** What the program found, in plain words: one line per finding, or one saying there is nothing to report. */
  found: { mark: Status; text: string }[];
  /** The question that is left for a person. */
  ask: string;
  /** Why the step has its place in the attention order. */
  why: string;
}

/** Plain-language wording for each step of the toy proof. home.test.ts checks it against the graph. */
export const COPY: Record<string, Copy> = {
  "lem-factor": {
    text: "Every integer n ≥ 2 has a prime factor.",
    found: [{ mark: "lean-checked", text: "Lean has checked this proof, with standard axioms only." }],
    ask: "Does the Lean statement say what Lemma 1 says?",
    why: "Two steps depend on it",
  },
  "lem-not-dvd": {
    text: "If p is prime and p ≤ n, then p does not divide n! + 1.",
    found: [{ mark: "lean-checked", text: "Lean has checked this proof, with standard axioms only." }],
    ask: "Does the Lean statement say what Lemma 2 says?",
    why: "Two steps depend on it",
  },
  "lem-fact-pos": {
    text: "n! > 0 for every n.",
    found: [{ mark: "mathlib", text: "The paper step points to a result in Mathlib, Lean’s shared library." }],
    ask: "Is this the Mathlib result that the step needs?",
    why: "Cites Mathlib",
  },
  "lem-bound": {
    text: "n < n! + 1 for every n.",
    found: [{ mark: "uses-sorry", text: "The Lean proof is a placeholder: it relies on sorry." }],
    ask: "Is Lemma 4 true, and can you show why?",
    why: "Lean proof is unfinished",
  },
  "thm-main": {
    text: "For every n there is a prime p > n.",
    proof: "Proof. Let p be a prime factor of n! + 1 (Lemma 1, using Fact 3). By Lemma 2, p > n.",
    found: [
      { mark: "broken-link", text: "The main theorem relies on sorry, so Lean has not finished checking it." },
      { mark: "uses-sorry", text: "The paper uses Lemma 2. The Lean proof does not." },
      { mark: "uses-sorry", text: "The Lean proof uses Lemma 4. The paper does not cite it here." },
    ],
    ask: "The two proofs take different routes. Do both reach Theorem 5?",
    why: "Main theorem, unfinished in Lean, and the paper and Lean take different routes",
  },
  "cor-infinite": {
    text: "There are infinitely many primes.",
    found: [{ mark: "not-formalized", text: "The step has no Lean code and cites no Mathlib result." }],
    ask: "Does Corollary 6 follow from Theorem 5?",
    why: "Not formalized",
  },
};

export function leanSide(step: Step): { name: string; statement: string } {
  if (step.lean[0]) return { name: step.lean[0].name, statement: step.lean[0].statement ?? "" };
  if (step.mathlib[0]) return { name: step.mathlib[0], statement: "A result from Mathlib" };
  return { name: "No Lean code", statement: "This step exists only in the paper." };
}

/** Highest score first, as `pwb rank` lists them. */
export const RANKED = [...TOY.nodes].sort((a, b) => b.rank.score - a.rank.score);

/**
 * Pilot runs of December 2026, from summary.json (sorry) and proofgraph.json (links) on the
 * pilot-results branch. `steps` counts the paper's own steps, not the lean-* and cmp-* ones.
 */
export const PILOTS = [
  { id: "beal", by: "AI release, December 2026", sorry: 0, linked: 1, steps: 30 },
  { id: "abc", by: "AI release, December 2026", sorry: 0, linked: 0, steps: 47 },
  { id: "pfr", by: "Written and formalized by people", sorry: 0, linked: 206, steps: 219 },
] as const;

/** Paper steps, and how many of them have Lean code. */
export function paperLinks(graph: ProofGraph): { linked: number; steps: number } {
  const paper = graph.nodes.filter((n) => !/^(lean|cmp)-/.test(n.id));
  return { linked: paper.filter((n) => n.lean.length > 0).length, steps: paper.length };
}

/** The first three entries of examples/ledger; home.test.ts checks the fingerprints. */
export const ENTRIES = [
  {
    mark: "lean-checked" as Status,
    verdict: "Approved Lemma 1",
    note: "Lean statement matches Lemma 1: every n >= 2 has a prime factor.",
    who: "Josiah Carberry (fictional)",
    prev: "00000000",
    hash: "8c0d9c58",
  },
  {
    mark: "broken-link" as Status,
    verdict: "Objected to Theorem 5",
    note: "The Lean proof goes through Tiny.factorial_bound (Lemma 4, which uses sorry) instead of Lemma 2 as the paper says.",
    who: "Test Reviewer B",
    prev: "8c0d9c58",
    hash: "fe1fed3b",
  },
  {
    mark: "lean-checked" as Status,
    verdict: "Approved Corollary 6",
    note: "Corollary 6 follows immediately from Theorem 5.",
    who: "Test Reviewer C",
    prev: "fe1fed3b",
    hash: "c35153d5",
  },
];
