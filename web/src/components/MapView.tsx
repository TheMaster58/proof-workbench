import cytoscape, { type Core } from "cytoscape";
import ELK from "elkjs/lib/elk-api";
import workerUrl from "elkjs/lib/elk-worker.min.js?url";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  edgesWithin,
  elkInput,
  filteredIds,
  focusIds,
  focusLayout,
  FOCUS_THRESHOLD,
  isLeanOnly,
  nodeWidth,
  shortLabel,
  type MapFilters,
} from "../mapgraph";
import { STATUS_COUNT_LABEL, stepTitle, type Model } from "../model";
import type { Status } from "../types";
import { StatusMark } from "./StatusMark";

const INK = "#1C2026";
const RULE = "#B9BEC7";
const STATUS_COLOR: Record<Status, string> = {
  "lean-checked": "#1F7A5C",
  "not-formalized": "#2546C8",
  "uses-sorry": "#A86B12",
  mathlib: "#6B7280",
  "broken-link": "#B8322A",
};
const STATUS_ORDER: Status[] = ["not-formalized", "uses-sorry", "broken-link", "mathlib", "lean-checked"];

type Positions = Map<string, { x: number; y: number }>;

// ELK runs in a worker so laying out a large map never freezes the page.
let elk: InstanceType<typeof ELK> | null = null;
const getElk = () => (elk ??= new ELK({ workerFactory: () => new Worker(workerUrl) }));

async function layout(model: Model, ids: Set<string>): Promise<Positions> {
  const edges = edgesWithin(model.edges, ids);
  const result = await getElk().layout(elkInput(model, ids, edges));
  const pos: Positions = new Map();
  for (const c of result.children ?? []) pos.set(c.id, { x: (c.x ?? 0) + (c.width ?? 0) / 2, y: (c.y ?? 0) + (c.height ?? 0) / 2 });
  return pos;
}

// Small maps are laid out once per proof; filters then hide steps without moving the others.
const fullLayouts = new WeakMap<Model, Promise<Positions>>();
const fullLayout = (model: Model) => {
  let p = fullLayouts.get(model);
  if (!p) {
    p = layout(model, new Set(model.steps.map((s) => s.id)));
    fullLayouts.set(model, p);
  }
  return p;
};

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
  const large = model.steps.length > FOCUS_THRESHOLD;
  const present = useMemo(() => STATUS_ORDER.filter((s) => model.counts.status[s] > 0), [model]);
  const hasLeanOnly = useMemo(() => model.steps.some((s) => isLeanOnly(s.label)), [model]);

  const [statuses, setStatuses] = useState<Set<Status>>(() => new Set(present));
  const [hideLeanOnly, setHideLeanOnly] = useState(false);
  const [onlyMainPath, setOnlyMainPath] = useState(false);
  const [depth, setDepth] = useState(1);
  const allowed = useMemo(() => {
    const filters: MapFilters = { statuses, hideLeanOnly, onlyMainPath };
    return filteredIds(model, filters);
  }, [model, statuses, hideLeanOnly, onlyMainPath]);

  const focus = useMemo(() => (large ? focusIds(model, selected, depth, allowed) : null), [large, model, selected, depth, allowed]);
  const shown = focus ? focus.ids : allowed;
  const layoutKey = large ? `${selected}#${[...shown].sort().join("|")}` : "all";

  const [positions, setPositions] = useState<{ key: string; pos: Positions } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setFailed(null);
    // Focus neighbourhoods use their own banded layout (instant); whole maps use ELK in a worker.
    (large ? Promise.resolve(focusLayout(model, shown, selected)) : fullLayout(model))
      .then((pos) => live && setPositions({ key: layoutKey, pos }))
      .catch((err: Error) => live && setFailed(err.message));
    return () => {
      live = false;
    };
  }, [model, layoutKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const allowedRef = useRef(allowed);
  const selectedRef = useRef(selected);

  // Draw (or redraw) the map when a new layout is ready.
  useEffect(() => {
    if (!container.current || !positions || positions.key !== layoutKey) return;
    const ids = large ? shown : new Set(model.steps.map((s) => s.id));
    const elements = [
      ...[...ids].map((id) => {
        const s = model.byId.get(id)!;
        return {
          data: {
            id,
            label: shortLabel(stepTitle(s)),
            w: nodeWidth(s.label ?? s.id),
            color: STATUS_COLOR[s.status],
            main: id === model.graph.main ? 1 : 0,
            lean: isLeanOnly(s.label) ? 1 : 0,
          },
          position: positions.pos.get(id) ?? { x: 0, y: 0 },
        };
      }),
      ...edgesWithin(model.edges, ids).map((e, i) => ({ data: { id: `e${i}`, source: e.to, target: e.from, kind: e.kind } })),
    ];
    const instance = cytoscape({
      container: container.current,
      elements,
      layout: { name: "preset" },
      minZoom: 0.1,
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
            "text-max-width": "270px",
            "text-wrap": "ellipsis",
          },
        },
        { selector: "node[lean = 1]", style: { "border-style": "dashed" } },
        { selector: "node[main = 1]", style: { "border-width": 3, "font-weight": "bold" } },
        { selector: "node:selected", style: { "background-color": "data(color)", color: "#FFFFFF", "border-color": "data(color)" } },
        { selector: ".hidden", style: { display: "none" } },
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
    cy.current = instance;
    applyView(instance, allowedRef.current, selectedRef.current, true, large);
    return () => {
      instance.destroy();
      cy.current = null;
    };
  }, [positions]); // eslint-disable-line react-hooks/exhaustive-deps

  // Filters and selection change what is shown, not where steps are.
  useEffect(() => {
    allowedRef.current = allowed;
    selectedRef.current = selected;
    if (cy.current) applyView(cy.current, allowed, selected, false);
  }, [allowed, selected]);

  const toggle = (s: Status) =>
    setStatuses((prev) => {
      const next = new Set(prev);
      if (next.has(s)) next.delete(s);
      else next.add(s);
      return next;
    });

  const selectedStep = model.byId.get(selected);
  const busy = (!positions || positions.key !== layoutKey) && !failed;
  return (
    <section className="map" aria-label="Dependency map">
      <div className="map-bar">
        <fieldset className="filters">
          <legend className="visually-hidden">Show steps that are</legend>
          {present.map((s) => (
            <label key={s} className="check">
              <input type="checkbox" checked={statuses.has(s)} onChange={() => toggle(s)} />
              <StatusMark status={s} size={14} title={false} />
              {model.counts.status[s].toLocaleString()} {STATUS_COUNT_LABEL[s]}
            </label>
          ))}
        </fieldset>
        {(hasLeanOnly || model.offPath.length > 0) && (
          <div className="filters">
            {hasLeanOnly && (
              <label className="check">
                <input type="checkbox" checked={hideLeanOnly} onChange={(e) => setHideLeanOnly(e.target.checked)} />
                Hide steps that exist only in Lean
              </label>
            )}
            {model.offPath.length > 0 && (
              <label className="check">
                <input type="checkbox" checked={onlyMainPath} onChange={(e) => setOnlyMainPath(e.target.checked)} />
                Only steps the main result needs
              </label>
            )}
          </div>
        )}
        {focus && selectedStep && (
          <div className="focus-note">
            <p>
              This proof has {model.steps.length.toLocaleString()} steps, so the map shows the {focus.ids.size} around{" "}
              <strong>{shortLabel(stepTitle(selectedStep))}</strong>
              {focus.hidden > 0 && (
                <>
                  , nearest and highest-scoring first. {focus.hidden.toLocaleString()} more are left out; the step page lists them all
                </>
              )}
              . Pick a step to move.
            </p>
            <label className="select">
              Show
              <select value={depth} onChange={(e) => setDepth(Number(e.target.value))}>
                <option value={1}>direct links</option>
                <option value={2}>two links away</option>
                <option value={3}>three links away</option>
              </select>
            </label>
          </div>
        )}
        <ul className="map-key" aria-label="Key">
          <li>
            <span className="key-line" /> Cited by the paper
          </li>
          <li>
            <span className="key-line lean-only" /> Used by Lean, not cited by the paper
          </li>
          <li>
            <span className="key-line paper-only" /> Cited by the paper, not used by Lean
          </li>
          {hasLeanOnly && (
            <li>
              <span className="key-box" /> Step that exists only in Lean
            </li>
          )}
        </ul>
      </div>
      <div className="map-canvas-wrap" aria-busy={busy}>
        {busy && <p className="map-status">Laying out the map…</p>}
        {failed && <p className="map-status">The map could not be laid out ({failed}). The lists on the left still work.</p>}
        <div ref={container} className="map-canvas" role="img" aria-label="Dependency graph of the steps; use the lists for keyboard navigation" />
      </div>
    </section>
  );
}

/** Hide filtered-out steps, select the current one and bring it into view. */
function applyView(c: Core, allowed: Set<string>, selected: string, first: boolean, focusMode = false) {
  c.batch(() => {
    c.nodes().forEach((n) => {
      if (allowed.has(n.id()) || n.id() === selected) n.removeClass("hidden");
      else n.addClass("hidden");
    });
  });
  c.nodes().unselect();
  // For tests and assistive tech: how many steps the map is showing now.
  c.container()?.setAttribute("data-shown", String(c.nodes().not(".hidden").length));
  const node = c.getElementById(selected);
  if (!node.nonempty()) {
    if (first) c.fit(c.nodes().not(".hidden"), 24);
    return;
  }
  node.select();
  if (first) {
    if (focusMode) {
      // Everything drawn is the neighbourhood: show all of it.
      c.fit(c.nodes().not(".hidden"), 24);
      c.zoom(Math.min(1.3, c.zoom()));
      return;
    }
    c.fit(node.closedNeighborhood().not(".hidden"), 32);
    c.zoom(Math.min(1.3, Math.max(0.8, c.zoom())));
    c.center(node);
    return;
  }
  const bb = node.renderedBoundingBox();
  if (bb.x1 < 0 || bb.y1 < 0 || bb.x2 > c.width() || bb.y2 > c.height()) {
    if (reducedMotion()) c.center(node);
    else c.animate({ center: { eles: node } }, { duration: 250 });
  }
}
