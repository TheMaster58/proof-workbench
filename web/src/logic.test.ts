import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { highlightLean, sourceLinks } from "./lean";
import { buildModel, GraphError, matches, parseGraph } from "./model";
import { refTargets, renderPaperText, splitMath } from "./tex";
import type { ProofGraph } from "./types";

const load = (name: string): ProofGraph =>
  parseGraph(JSON.parse(readFileSync(new URL(`../public/data/${name}.json`, import.meta.url), "utf-8")));

describe("parseGraph", () => {
  it("rejects files that are not proof graphs, with a usable message", () => {
    expect(() => parseGraph({ format: "pwb-lean-export" })).toThrow(GraphError);
    expect(() => parseGraph({ format: "pwb-lean-export" })).toThrow(/pwb build/);
    expect(() => parseGraph({ format: "pwb-proofgraph", version: 2 })).toThrow(/version 1/);
  });
});

describe("model on the Beal pilot", () => {
  const model = buildModel(load("beal"));

  it("counts steps and findings", () => {
    expect(model.steps).toHaveLength(45);
    expect(model.counts.severity).toEqual({ error: 0, warning: 31, info: 0 });
    expect(model.counts.status["lean-checked"]).toBe(16); // 12 Lean steps, 3 comparator steps, Theorem 1.1
  });

  it("builds the outline from the main result without repeating subtrees", () => {
    expect(model.outline.id).toBe("cmp-beal");
    expect(model.outline.children.map((c) => c.id)).toEqual(["cmp-statement", "thm-beal"]);
    const all: string[] = [];
    const walk = (i: typeof model.outline) => {
      if (!i.repeat) all.push(i.id);
      i.children.forEach(walk);
    };
    walk(model.outline);
    expect(new Set(all).size).toBe(all.length); // each step expanded once
    expect(all.length + model.offPath.length).toBe(45);
    expect(model.offPath).toContain("cmp-flt"); // uses the main result, is not used by it
  });

  it("turns graph-diff findings into Lean-only edges", () => {
    const leanOnly = model.edges.filter((e) => e.kind === "lean-only");
    expect(leanOnly).toHaveLength(12);
    expect(leanOnly.every((e) => e.to === "thm-beal" && e.from.startsWith("lean-"))).toBe(true);
  });

  it("lists who uses a step", () => {
    expect(model.usedBy.get("thm-beal")).toEqual(expect.arrayContaining(["cmp-beal", "thm-catalan", "cor-repeat"]));
  });

  it("orders attention by score", () => {
    const scores = model.attention.map((s) => s.rank.score);
    expect([...scores].sort((a, b) => b - a)).toEqual(scores);
  });

  it("searches labels, text and Lean names", () => {
    expect(model.steps.filter((s) => matches(s, "Increments")).map((s) => s.id)).toEqual(["lem-F4inc"]);
    expect(model.steps.filter((s) => matches(s, "exclude345")).map((s) => s.id)).toEqual(["lean-345"]);
  });

  it("links Lean declarations to the right lines on GitHub", () => {
    const entry = model.byId.get("thm-beal")!.lean[0];
    const links = sourceLinks(model.graph, entry)!;
    expect(links.path).toBe("lean/OAI/NumberTheory/Beal/Main.lean");
    expect(links.view).toMatch(/^https:\/\/github\.com\/openai\/math\/blob\/d8a83e9[0-9a-f]+\/lean\/OAI\/NumberTheory\/Beal\/Main\.lean#L\d+-L\d+$/);
    expect(links.raw).toMatch(/^https:\/\/raw\.githubusercontent\.com\/openai\/math\//);
  });
});

describe("paper text", () => {
  const graph = load("beal");
  const refs = refTargets(graph.nodes);
  const macros = graph.paper?.macros ?? {};

  it("splits inline and display math", () => {
    const segs = splitMath("If \\(x>0\\) then \\[x^2>0\\] and $y$.");
    expect(segs.map((s) => [s.math, s.display])).toEqual([
      [false, false], [true, false], [false, false], [true, true], [false, false], [true, false], [false, false],
    ]);
  });

  it("renders every step without KaTeX errors", () => {
    for (const step of graph.nodes) {
      const html = renderPaperText(step.text, { macros, refs });
      expect(html, step.id).not.toContain("katex-error");
    }
  });

  it("uses the paper's macros", () => {
    expect(renderPaperText("\\(i,j,k\\in\\Z\\)", { macros })).toContain("mathbb");
  });

  it("turns references into links to steps", () => {
    const html = renderPaperText("By Lemma~\\ref{lem:Fpair} and Theorem~\\ref{nope}.", { refs });
    expect(html).toContain('data-step="lem-Fpair"');
    expect(html).toContain(">Lemma 4.2<");
    expect(html).not.toContain("Lemma Lemma");
    expect(html).toContain('class="ref-unknown"');
  });

  it("escapes HTML in prose", () => {
    expect(renderPaperText("a <script>x</script> b")).not.toContain("<script>");
  });
});

describe("Lean highlighting", () => {
  it("marks keywords, comments and sorry, and escapes HTML", () => {
    const html = highlightLean("theorem t : 1 < 2 := by\n  sorry -- todo");
    expect(html).toContain('<span class="lc-keyword">theorem</span>');
    expect(html).toContain('<span class="lc-sorry">sorry</span>');
    expect(html).toContain('<span class="lc-comment">-- todo</span>');
    expect(html).toContain("&lt;");
  });
});
