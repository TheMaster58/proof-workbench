import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { edgesWithin, elkInput, filteredIds, focusIds, FOCUS_CAP, FOCUS_THRESHOLD } from "./mapgraph";
import { buildModel, parseGraph } from "./model";
import type { Status } from "./types";

const load = (name: string) => parseGraph(JSON.parse(readFileSync(new URL(`../public/data/${name}.json`, import.meta.url), "utf-8")));
const ALL: Status[] = ["lean-checked", "uses-sorry", "mathlib", "not-formalized", "broken-link"];

describe("map filters on the Beal pilot", () => {
  const model = buildModel(load("beal"));
  const all = { statuses: new Set(ALL), hideLeanOnly: false, onlyMainPath: false };

  it("keeps everything with no filter", () => {
    expect(filteredIds(model, all).size).toBe(45);
  });

  it("filters by status", () => {
    expect(filteredIds(model, { ...all, statuses: new Set<Status>(["not-formalized"]) }).size).toBe(29);
  });

  it("hides steps that exist only in Lean", () => {
    const ids = filteredIds(model, { ...all, hideLeanOnly: true });
    expect(ids.size).toBe(33);
    expect([...ids].some((id) => id.startsWith("lean-"))).toBe(false);
  });

  it("keeps only what the main result needs", () => {
    const ids = filteredIds(model, { ...all, onlyMainPath: true });
    expect(ids.has("cmp-flt")).toBe(false);
    expect(ids.has("lem-F4inc")).toBe(true);
  });

  it("builds ELK input with the main result's edges pointing down", () => {
    const ids = filteredIds(model, all);
    const input = elkInput(model, ids, edgesWithin(model.edges, ids));
    expect(input.children).toHaveLength(45);
    expect(input.edges.find((e) => e.sources[0] === "cmp-beal" && e.targets[0] === "thm-beal")).toBeTruthy();
  });
});

describe("the 5,708-step Lean graph", () => {
  const graph = load("beal-lean");
  const started = performance.now();
  const model = buildModel(graph);
  const took = performance.now() - started;

  it("loads quickly", () => {
    expect(model.steps.length).toBeGreaterThan(FOCUS_THRESHOLD);
    expect(model.steps).toHaveLength(5708);
    expect(took).toBeLessThan(2000);
  });

  it("focus mode keeps the selected step and its neighbours, within the cap", () => {
    const allowed = new Set(model.steps.map((s) => s.id));
    const main = model.graph.main;
    const f = focusIds(model, main, 1, allowed);
    expect(f.ids.has(main)).toBe(true);
    const direct = new Set([...model.byId.get(main)!.uses, ...(model.usedBy.get(main) ?? [])]);
    for (const id of f.ids) if (id !== main) expect(direct.has(id)).toBe(true);
    // The busiest step has far more neighbours than the cap.
    const hub = model.steps.reduce((a, b) =>
      a.uses.length + (model.usedBy.get(a.id)?.length ?? 0) >= b.uses.length + (model.usedBy.get(b.id)?.length ?? 0) ? a : b,
    );
    const wide = focusIds(model, hub.id, 1, allowed);
    expect(wide.ids.size).toBe(FOCUS_CAP);
    expect(wide.ids.has(hub.id)).toBe(true);
    expect(wide.hidden).toBeGreaterThan(0);
  });

  it("focus mode respects filters but always keeps the selected step", () => {
    const main = model.graph.main;
    const f = focusIds(model, main, 2, new Set());
    expect([...f.ids]).toEqual([main]);
  });
});

describe("focus layout", () => {
  const model = buildModel(load("beal-lean"));
  const allowed = new Set(model.steps.map((s) => s.id));
  const hub = model.steps.reduce((a, b) => ((model.usedBy.get(a.id)?.length ?? 0) >= (model.usedBy.get(b.id)?.length ?? 0) ? a : b));

  it("puts users above, dependencies below, and wraps wide bands", async () => {
    const { focusLayout } = await import("./mapgraph");
    const f = focusIds(model, hub.id, 1, allowed);
    const pos = focusLayout(model, f.ids, hub.id);
    expect(pos.size).toBe(f.ids.size);
    expect(pos.get(hub.id)).toEqual({ x: 0, y: 0 });
    for (const u of model.usedBy.get(hub.id) ?? []) if (pos.has(u)) expect(pos.get(u)!.y).toBeLessThan(0);
    for (const u of hub.uses) if (pos.has(u)) expect(pos.get(u)!.y).toBeGreaterThan(0);
    const xs = [...pos.values()].map((p) => p.x);
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(1600); // wrapped, not one long row
  });

  it("places farther links farther out", async () => {
    const { focusLayout } = await import("./mapgraph");
    const main = model.graph.main;
    const f = focusIds(model, main, 2, allowed);
    const pos = focusLayout(model, f.ids, main);
    const step = model.byId.get(main)!;
    const near = Math.max(...step.uses.filter((u) => pos.has(u)).map((u) => pos.get(u)!.y));
    const far = [...f.ids].filter((id) => id !== main && !step.uses.includes(id) && !(model.usedBy.get(main) ?? []).includes(id));
    for (const id of far) expect(Math.abs(pos.get(id)!.y)).toBeGreaterThan(near);
  });
});
