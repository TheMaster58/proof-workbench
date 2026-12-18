import type { Edge, Model } from "./model";
import type { Status } from "./types";

/** Above this many steps, the map shows the selected step's neighbourhood instead of everything. */
export const FOCUS_THRESHOLD = 400;
/** Most steps drawn at once in focus mode. */
export const FOCUS_CAP = 60;

export interface MapFilters {
  statuses: Set<Status>;
  hideLeanOnly: boolean;
  onlyMainPath: boolean;
}

export const isLeanOnly = (label: string | undefined) => !!label?.startsWith("Lean:");

/** Steps that pass the filters. */
export function filteredIds(model: Model, f: MapFilters): Set<string> {
  const off = f.onlyMainPath ? new Set(model.offPath) : new Set<string>();
  const ids = new Set<string>();
  for (const s of model.steps) {
    if (!f.statuses.has(s.status)) continue;
    if (f.hideLeanOnly && isLeanOnly(s.label)) continue;
    if (off.has(s.id)) continue;
    ids.add(s.id);
  }
  return ids;
}

export interface Focus {
  ids: Set<string>;
  /** Neighbours left out because of the cap. */
  hidden: number;
}

/**
 * The selected step and the steps within `depth` links of it (what it uses and what uses it),
 * keeping at most `cap` steps: nearer steps first, then higher attention scores.
 */
export function focusIds(model: Model, center: string, depth: number, allowed: Set<string>, cap = FOCUS_CAP): Focus {
  const dist = new Map<string, number>([[center, 0]]);
  let frontier = [center];
  for (let d = 1; d <= depth; d++) {
    const next: string[] = [];
    for (const id of frontier) {
      const step = model.byId.get(id);
      const around = [...(step?.uses ?? []), ...(model.usedBy.get(id) ?? [])];
      for (const n of around) {
        if (!dist.has(n) && model.byId.has(n) && (allowed.has(n) || n === center)) {
          dist.set(n, d);
          next.push(n);
        }
      }
    }
    frontier = next;
  }
  const ranked = [...dist.keys()].sort(
    (a, b) => dist.get(a)! - dist.get(b)! || model.byId.get(b)!.rank.score - model.byId.get(a)!.rank.score || a.localeCompare(b),
  );
  const kept = ranked.slice(0, cap);
  return { ids: new Set(kept), hidden: ranked.length - kept.length };
}

/** Edges whose two ends are both shown. */
export function edgesWithin(edges: Edge[], ids: Set<string>): Edge[] {
  return edges.filter((e) => ids.has(e.from) && ids.has(e.to));
}

export const shortLabel = (label: string) =>
  label
    .replace(/\s*\(.*\)$/, "")
    .replace(/^Lean: /, "")
    .replace(/\\[()]/g, "");

export const nodeWidth = (label: string) => Math.max(56, Math.min(280, shortLabel(label).length * 6.6 + 20));
export const NODE_HEIGHT = 26;

/** The ELK input for a set of steps: the step that uses points to the step it uses, so the main result is on top. */
export function elkInput(model: Model, ids: Set<string>, edges: Edge[]) {
  return {
    id: "root",
    layoutOptions: {
      "elk.algorithm": "layered",
      "elk.direction": "DOWN",
      "elk.layered.spacing.nodeNodeBetweenLayers": "48",
      "elk.spacing.nodeNode": "18",
      "elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
    },
    children: [...ids].map((id) => {
      const s = model.byId.get(id)!;
      return { id, width: nodeWidth(s.label ?? s.id), height: NODE_HEIGHT };
    }),
    edges: edges.map((e, i) => ({ id: `e${i}`, sources: [e.to], targets: [e.from] })),
  };
}

export interface FocusPlacement {
  x: number;
  y: number;
}

/**
 * Lay out a focus neighbourhood: the selected step in the middle, steps that use it in rows above,
 * steps it uses in rows below, farther links farther out. Each band wraps into rows, so a step
 * used by hundreds of others still reads as a compact block instead of one very wide row.
 */
export function focusLayout(model: Model, ids: Set<string>, center: string, perRow = 8): Map<string, FocusPlacement> {
  // Side and distance of each step, from the first link out of the centre on its shortest path.
  const where = new Map<string, { side: -1 | 1; dist: number }>();
  const queue: string[] = [];
  const visit = (id: string, side: -1 | 1, dist: number) => {
    if (id === center || where.has(id) || !ids.has(id)) return;
    where.set(id, { side, dist });
    queue.push(id);
  };
  const c = model.byId.get(center);
  for (const u of model.usedBy.get(center) ?? []) visit(u, -1, 1); // users above
  for (const u of c?.uses ?? []) visit(u, 1, 1); // dependencies below
  for (let i = 0; i < queue.length; i++) {
    const id = queue[i];
    const { side, dist } = where.get(id)!;
    for (const n of [...(model.usedBy.get(id) ?? []), ...(model.byId.get(id)?.uses ?? [])]) visit(n, side, dist + 1);
  }

  const bands = new Map<string, string[]>();
  for (const [id, { side, dist }] of where) {
    const key = `${side}:${dist}`;
    bands.set(key, [...(bands.get(key) ?? []), id]);
  }
  const gapX = 16;
  const rowH = 44;
  const bandGap = 40;
  const pos = new Map<string, FocusPlacement>([[center, { x: 0, y: 0 }]]);
  for (const side of [-1, 1] as const) {
    let offset = rowH + bandGap / 2; // distance from the centre row
    const dists = [...bands.keys()].filter((k) => k.startsWith(`${side}:`)).map((k) => Number(k.split(":")[1])).sort((a, b) => a - b);
    for (const d of dists) {
      const members = bands
        .get(`${side}:${d}`)!
        .sort((a, b) => model.byId.get(b)!.rank.score - model.byId.get(a)!.rank.score || a.localeCompare(b));
      for (let r = 0; r * perRow < members.length; r++) {
        const row = members.slice(r * perRow, (r + 1) * perRow);
        const widths = row.map((id) => nodeWidth(model.byId.get(id)!.label ?? id));
        const total = widths.reduce((a, b) => a + b, 0) + gapX * (row.length - 1);
        let x = -total / 2;
        row.forEach((id, i) => {
          pos.set(id, { x: x + widths[i] / 2, y: side * offset });
          x += widths[i] + gapX;
        });
        offset += rowH;
      }
      offset += bandGap;
    }
  }
  return pos;
}
