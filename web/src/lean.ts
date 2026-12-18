import type { LeanEntry, ProofGraph } from "./types";

export interface SourceLinks {
  /** Page on GitHub showing the exact lines. */
  view: string;
  /** Raw file, for fetching the lines into the viewer. */
  raw: string;
  path: string;
}

/** Links to a declaration's source at the exact commit the bundle was built from. */
export function sourceLinks(graph: ProofGraph, entry: LeanEntry): SourceLinks | null {
  const src = graph.source;
  if (!src?.repo || !src.commit || !entry.file || !entry.line_start || !entry.line_end) return null;
  const path = [src.source_dir, entry.file].filter(Boolean).join("/");
  return {
    path,
    view: `https://github.com/${src.repo}/blob/${src.commit}/${path}#L${entry.line_start}-L${entry.line_end}`,
    raw: `https://raw.githubusercontent.com/${src.repo}/${src.commit}/${path}`,
  };
}

const fileCache = new Map<string, Promise<string[]>>();

/** Fetch lines [start, end] (1-based, inclusive) of a raw source file. Files are cached per session. */
export async function fetchLines(raw: string, start: number, end: number): Promise<string> {
  let lines = fileCache.get(raw);
  if (!lines) {
    lines = fetch(raw).then(async (r) => {
      if (!r.ok) throw new Error(`GitHub returned ${r.status} for ${raw}`);
      return (await r.text()).split("\n");
    });
    fileCache.set(raw, lines);
    lines.catch(() => fileCache.delete(raw));
  }
  return (await lines).slice(start - 1, end).join("\n");
}

const KEYWORDS = new Set(
  (
    "theorem lemma def abbrev structure inductive class instance where by have show fun match with let in if then else " +
    "do return namespace section end open import variable private public protected noncomputable example calc " +
    "deriving extends mutual universe set_option attribute local scoped macro syntax elab axiom opaque at from"
  ).split(" "),
);
const TACTICS = new Set(
  "intro intros exact apply refine obtain rcases rintro simp simp_all omega linarith nlinarith norm_num ring field_simp decide rfl constructor cases induction use exists unfold rw rwa positivity aesop gcongr push_cast exact_mod_cast tauto contradiction exfalso specialize subst congr ext funext".split(
    " ",
  ),
);

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** A small Lean highlighter: comments, strings, keywords, tactics, sorry and numbers. */
export function highlightLean(code: string): string {
  const token = /(\/-[\s\S]*?-\/|--[^\n]*|"(?:[^"\\]|\\.)*"|\b\d+(?:\.\d+)?\b|[A-Za-z_][A-Za-z0-9_'!?.]*)/g;
  let out = "";
  let last = 0;
  for (const m of code.matchAll(token)) {
    const t = m[0];
    out += escapeHtml(code.slice(last, m.index));
    last = (m.index ?? 0) + t.length;
    let cls = "";
    if (t.startsWith("/-") || t.startsWith("--")) cls = t.startsWith("/--") ? "lc-doc" : "lc-comment";
    else if (t.startsWith('"')) cls = "lc-string";
    else if (/^\d/.test(t)) cls = "lc-number";
    else if (t === "sorry" || t === "admit") cls = "lc-sorry";
    else if (KEYWORDS.has(t)) cls = "lc-keyword";
    else if (TACTICS.has(t)) cls = "lc-tactic";
    out += cls ? `<span class="${cls}">${escapeHtml(t)}</span>` : escapeHtml(t);
  }
  return out + escapeHtml(code.slice(last));
}
