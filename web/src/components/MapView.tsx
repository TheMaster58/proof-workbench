import cytoscape, { type Core } from "cytoscape";
import elk from "cytoscape-elk";
import { useEffect, useMemo, useRef, useState } from "react";
import { stepTitle, type Model } from "../model";
import type { Status } from "../types";

cytoscape.use(elk);

const INK = "#1C2026";
const RULE = "#B9BEC7";
const STATUS_COLOR: Record<Status, string> = {
  "lean-checked": "#1F7A5C",
  "not-formalized": "#2546C8",
  "uses-sorry": "#A86B12",
  mathlib: "#6B7280",
  "broken-link": "#B8322A",
};

const shortLabel = (label: string) =>
  label
    .replace(/\s*\(.*\)$/, "")
    .replace(/^Lean: /, "")
    .replace(/\\[()]/g, "");

const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

interface Props {
  model: Model;
  selected: string;
  onSelect: (id: string) => void;
}

/** The dependency map: the main result at the top, what it uses below. */
export default function MapView({ model, selected, onSelect }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const cy = useRef<Core | null>(null);
  const selectedRef = useRef(selected);
  const [onlyMainPath, setOnlyMainPath] = useState(false);

  const elements = useMemo(() => {
    const off = new Set(onlyMainPath ? model.offPath : []);
    const nodes = model.steps
      .filter((s) => !off.has(s.id))
      .map((s) => ({
        data: {
          id: s.id,
          label: shortLabel(stepTitle(s)),
          w: Math.max(56, shortLabel(stepTitle(s)).length * 6.6 + 20),
          color: STATUS_COLOR[s.status],
          main: s.id === model.graph.main ? 1 : 0,
          lean: s.label?.startsWith("Lean:") ? 1 : 0,
        },
      }));
    const edges = model.edges
      .filter((e) => !off.has(e.from) && !off.has(e.to))
      // Edge points from the step that uses to the step it uses, so the main result lays out on top.
      .map((e, i) => ({ data: { id: `e${i}`, source: e.to, target: e.from, kind: e.kind } }));
    return [...nodes, ...edges];
  }, [model, onlyMainPath]);

  useEffect(() => {
    if (!container.current) return;
    const instance = cytoscape({
      container: container.current,
      elements,
      minZoom: 0.15,
      maxZoom: 2.5,
      style: [
        {
          selector: "node",
          style: {
            shape: "round-rectangle",
            width: "data(w)",
            height: 26,
            "background-color": "#FFFFFF",
            "border-width": 1.5,
            "border-color": "data(color)",
            label: "data(label)",
            color: INK,
            "font-family": "Atkinson Hyperlegible, system-ui, sans-serif",
            "font-size": 12,
            "text-valign": "center",
            "text-halign": "center",
          },
        },
        { selector: "node[lean = 1]", style: { "border-style": "dashed" } },
        { selector: "node[main = 1]", style: { "border-width": 3, "font-weight": "bold" } },
        { selector: "node:selected", style: { "background-color": "data(color)", color: "#FFFFFF", "border-color": "data(color)" } },
        {
          selector: "edge",
          style: {
            width: 1.2,
            "line-color": RULE,
            "target-arrow-color": RULE,
            "target-arrow-shape": "triangle",
            "arrow-scale": 0.8,
            "curve-style": "bezier",
          },
        },
        { selector: "edge[kind = 'lean-only']", style: { "line-color": "#2546C8", "target-arrow-color": "#2546C8", "line-style": "dashed", width: 1.6 } },
        { selector: "edge[kind = 'paper-only']", style: { "line-color": "#B8322A", "target-arrow-color": "#B8322A", "line-style": "dashed", width: 1.6 } },
      ],
    });
    instance.on("tap", "node", (e) => onSelect(e.target.id()));
    const layout = instance.layout({
      name: "elk",
      nodeDimensionsIncludeLabels: true,
      elk: {
        algorithm: "layered",
        "elk.direction": "DOWN",
        "elk.layered.spacing.nodeNodeBetweenLayers": 48,
        "elk.spacing.nodeNode": 18,
      },
    } as cytoscape.LayoutOptions);
    // Open at a readable zoom around the selected step, once ELK has placed the nodes.
    layout.one("layoutstop", () =>
      requestAnimationFrame(() => {
        instance.resize();
        const node = instance.getElementById(selectedRef.current);
        const focus = node.nonempty() ? node : instance.getElementById(model.graph.main);
        instance.fit(focus.closedNeighborhood(), 32);
        if (instance.zoom() < 0.8) instance.zoom(0.8);
        if (instance.zoom() > 1.3) instance.zoom(1.3);
        instance.center(focus);
      }),
    );
    layout.run();
    cy.current = instance;
    return () => instance.destroy();
    // onSelect is stable for the lifetime of the map
  }, [elements]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    selectedRef.current = selected;
    const c = cy.current;
    if (!c) return;
    c.nodes().unselect();
    const node = c.getElementById(selected);
    if (!node.nonempty()) return;
    node.select();
    // Bring the step into view when it was chosen from the lists.
    const bb = node.renderedBoundingBox();
    if (bb.x1 < 0 || bb.y1 < 0 || bb.x2 > c.width() || bb.y2 > c.height()) {
      if (reducedMotion()) c.center(node);
      else c.animate({ center: { eles: node } }, { duration: 250 });
    }
  }, [selected, elements]);

  return (
    <section className="map" aria-label="Dependency map">
      <div className="map-bar">
        <label className="check">
          <input type="checkbox" checked={onlyMainPath} onChange={(e) => setOnlyMainPath(e.target.checked)} />
          Only steps the main result needs
        </label>
        <ul className="map-key" aria-label="Key">
          <li>
            <span className="key-line" /> The paper cites it
          </li>
          <li>
            <span className="key-line lean-only" /> Lean uses it, the paper does not cite it
          </li>
          <li>
            <span className="key-line paper-only" /> The paper cites it, Lean does not use it
          </li>
          <li>
            <span className="key-box" /> Dashed box: a step that exists only in Lean
          </li>
        </ul>
      </div>
      <div ref={container} className="map-canvas" role="img" aria-label="Dependency graph of the steps; use the lists for keyboard navigation" />
    </section>
  );
}
