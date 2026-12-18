import { useMemo } from "react";
import { stepTitle, type Model } from "../model";
import { renderPaperText } from "../tex";
import type { Finding, Step } from "../types";
import { StatusMark } from "./StatusMark";

/** A step's title, with any math in it typeset. */
export function StepLabel({ step, model }: { step: Step; model: Model }) {
  const title = stepTitle(step);
  const html = useMemo(
    () => (/\\\(|\$/.test(title) ? renderPaperText(title, { macros: model.graph.paper?.macros }) : null),
    [title, model],
  );
  return html ? <span dangerouslySetInnerHTML={{ __html: html }} /> : <>{title}</>;
}

export function StepChip({ id, model, onSelect }: { id: string; model: Model; onSelect: (id: string) => void }) {
  const s = model.byId.get(id);
  return (
    <button className="chip" onClick={() => onSelect(id)} disabled={!s}>
      {s && <StatusMark status={s.status} size={13} title={false} />}
      {s ? <StepLabel step={s} model={model} /> : id}
    </button>
  );
}

const listOf = (f: Finding, key: string): string[] => (Array.isArray(f.details?.[key]) ? (f.details![key] as string[]) : []);

/** One-line summary of a finding, naming steps by their titles rather than their ids. */
export function findingSummary(f: Finding, model: Model): string {
  const leanOnly = listOf(f, "lean_only");
  const paperOnly = listOf(f, "paper_only");
  if (f.check === "graph-diff" && leanOnly.length) {
    return `The Lean proof uses ${leanOnly.length} step${leanOnly.length === 1 ? "" : "s"} the paper does not cite here`;
  }
  if (f.check === "graph-diff" && paperOnly.length) {
    return `The paper cites ${paperOnly.length} step${paperOnly.length === 1 ? "" : "s"} here that the Lean proof does not use`;
  }
  let msg = f.message;
  for (const s of model.steps) msg = msg.replaceAll(`'${s.id}'`, `“${stepTitle(s)}”`);
  return msg;
}

/** A finding in full, with the steps it names as links. */
export function FindingView({ finding, model, onSelect }: { finding: Finding; model: Model; onSelect: (id: string) => void }) {
  const ids = [...listOf(finding, "lean_only"), ...listOf(finding, "paper_only")].filter((id) => model.byId.has(id));
  return (
    <div className={`finding-row sev-${finding.severity}`}>
      <p>
        {findingSummary(finding, model)}
        {ids.length > 0 ? ":" : "."}
      </p>
      {ids.length > 0 && (
        <ul className="chips">
          {ids.map((id) => (
            <li key={id}>
              <StepChip id={id} model={model} onSelect={onSelect} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
