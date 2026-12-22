import { useEffect, useMemo, useState, type MouseEvent } from "react";
import { fetchLines, highlightLean, sourceLinks } from "../lean";
import { STATUS_HINT, STATUS_LABEL, type Model } from "../model";
import { refTargets, renderPaperText } from "../tex";
import type { LeanEntry, Step } from "../types";
import { FindingView, StepChip, StepLabel } from "./Bits";
import { StatusMark } from "./StatusMark";

const KIND_LABEL: Record<string, string> = {
  theorem: "Theorem",
  lemma: "Lemma",
  proposition: "Proposition",
  corollary: "Corollary",
  definition: "Definition",
  remark: "Remark",
};

const STANDARD_AXIOMS = new Set(["propext", "Classical.choice", "Quot.sound"]);

interface Props {
  model: Model;
  step: Step;
  onSelect: (id: string) => void;
  compact?: boolean;
}

export function StepDetail({ model, step, onSelect, compact = false }: Props) {
  const refs = useMemo(() => refTargets(model.steps), [model]);
  const html = useMemo(
    () => renderPaperText(step.text, { macros: model.graph.paper?.macros, refs }),
    [step.text, model, refs],
  );
  const findings = model.findingsByStep.get(step.id) ?? [];
  const usedBy = model.usedBy.get(step.id) ?? [];
  const isMain = step.id === model.graph.main;

  // References inside the rendered paper text are plain links; route them through onSelect.
  const onTextClick = (e: MouseEvent<HTMLDivElement>) => {
    const a = (e.target as HTMLElement).closest<HTMLAnchorElement>("a[data-step]");
    if (a?.dataset.step) {
      e.preventDefault();
      onSelect(a.dataset.step);
    }
  };

  return (
    <article className={`step${compact ? " compact" : ""}`} aria-labelledby="step-title">
      <header className="step-head">
        <div className="step-margin">
          <StatusMark status={step.status} size={compact ? 26 : 34} />
        </div>
        <div>
          <p className="step-kind">
            {isMain ? "Main result" : KIND_LABEL[step.kind] ?? step.kind}
            {step.label?.startsWith("Lean:") && " in the Lean proof"}
          </p>
          <h2 id="step-title">
            <StepLabel step={step} model={model} />
          </h2>
          <p className={`status-line status-${step.status}`}>
            <strong>{STATUS_LABEL[step.status]}.</strong> {STATUS_HINT[step.status]}
          </p>
        </div>
      </header>

      {findings.length > 0 && (
        <section className="step-findings" aria-label="Findings for this step">
          {findings.map((f, i) => (
            <FindingView key={i} finding={f} model={model} onSelect={onSelect} />
          ))}
        </section>
      )}

      <div className={compact ? "step-body" : "step-body two-col"}>
        <section className="paper" aria-labelledby="paper-h">
          <h3 id="paper-h">In the paper</h3>
          <div className="paper-text" onClick={onTextClick} dangerouslySetInnerHTML={{ __html: html }} />
          <Relations title="Uses" ids={step.uses} model={model} onSelect={onSelect} empty="Cites no other step." />
          {(step.external_uses?.length ?? 0) > 0 && (
            <div className="relations external-uses">
              <h4>Rests on results outside this proof</h4>
              <ul>
                {step.external_uses!.map((id) => {
                  const ext = model.graph.external?.find((e) => e.id === id);
                  const name = ext ? `${ext.title}${ext.result ? ` (${ext.result})` : ""}` : id;
                  return <li key={id}>{ext?.url ? <a href={ext.url} target="_blank" rel="noreferrer">{name}</a> : name}</li>;
                })}
              </ul>
            </div>
          )}
          <Relations title="Used by" ids={usedBy} model={model} onSelect={onSelect} empty="No other step uses it." />
        </section>

        <section className="lean" aria-labelledby="lean-h">
          <h3 id="lean-h">In Lean</h3>
          {step.lean.length === 0 && step.mathlib.length === 0 && <p className="muted">No Lean code is linked to this step.</p>}
          {step.lean.map((entry) => (
            <LeanBlock key={entry.name} model={model} entry={entry} />
          ))}
          {step.mathlib.length > 0 && (
            <div className="mathlib">
              <p>Cites Mathlib:</p>
              <ul>
                {step.mathlib.map((n) => (
                  <li key={n}>
                    <code>{n}</code>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className="hash" title="Sign-offs on this step are tied to this hash; any change to the text or the Lean code changes it.">
            Content hash <code>{step.content_hash.slice(0, 12)}</code>
          </p>
        </section>
      </div>
    </article>
  );
}

const CHIPS_SHOWN = 30;

function Relations({ title, ids, model, onSelect, empty }: { title: string; ids: string[]; model: Model; onSelect: (id: string) => void; empty: string }) {
  const [all, setAll] = useState(false);
  useEffect(() => setAll(false), [ids]);
  const shown = all ? ids : ids.slice(0, CHIPS_SHOWN);
  return (
    <div className="relations">
      <h4>
        {title}
        {ids.length > CHIPS_SHOWN && <span className="count"> {ids.length.toLocaleString()}</span>}
      </h4>
      {ids.length === 0 ? (
        <p className="muted">{empty}</p>
      ) : (
        <>
          <ul className="chips">
            {shown.map((id) => (
              <li key={id}>
                <StepChip id={id} model={model} onSelect={onSelect} />
              </li>
            ))}
          </ul>
          {shown.length < ids.length && (
            <button className="show-more" onClick={() => setAll(true)}>
              Show all {ids.length.toLocaleString()}
            </button>
          )}
        </>
      )}
    </div>
  );
}

function LeanBlock({ model, entry }: { model: Model; entry: LeanEntry }) {
  const links = sourceLinks(model.graph, entry);
  const [source, setSource] = useState<{ state: "idle" | "loading" | "done" | "failed"; text?: string; error?: string }>({ state: "idle" });

  useEffect(() => {
    if (!links || !entry.line_start || !entry.line_end) return;
    let live = true;
    setSource({ state: "loading" });
    fetchLines(links.raw, entry.line_start, entry.line_end)
      .then((text) => live && setSource({ state: "done", text }))
      .catch((err: Error) => live && setSource({ state: "failed", error: err.message }));
    return () => {
      live = false;
    };
  }, [links?.raw, entry.line_start, entry.line_end]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!entry.found) {
    return (
      <div className="lean-block broken">
        <p>
          <code>{entry.name}</code> is not in the Lean export. The mapping points at a declaration that does not exist.
        </p>
      </div>
    );
  }
  const unusual = (entry.axioms ?? []).filter((a) => !STANDARD_AXIOMS.has(a) && a !== "sorryAx");
  return (
    <div className="lean-block">
      <p className="lean-name">
        <code>{entry.name}</code>
      </p>
      {entry.statement && <pre className="lean-code statement" dangerouslySetInnerHTML={{ __html: highlightLean(entry.statement) }} />}
      <p className="lean-meta">
        {entry.uses_sorry ? <span className="sev-warning-text">Relies on sorry.</span> : <span>No sorry.</span>}{" "}
        {unusual.length ? (
          <span className="sev-error-text">Non-standard axioms: {unusual.join(", ")}.</span>
        ) : (
          <span>Standard axioms only.</span>
        )}
      </p>
      {links ? (
        <details className="source" open>
          <summary>
            Source, lines {entry.line_start}–{entry.line_end} of <code>{links.path}</code>
          </summary>
          {source.state === "loading" && <p className="muted">Loading the source from GitHub…</p>}
          {source.state === "failed" && (
            <p className="muted">
              Could not load the source ({source.error}). Open it on GitHub instead.
            </p>
          )}
          {source.state === "done" && <pre className="lean-code" dangerouslySetInnerHTML={{ __html: highlightLean(source.text ?? "") }} />}
          <a href={links.view} target="_blank" rel="noreferrer">
            Open these lines on GitHub
          </a>
        </details>
      ) : (
        entry.file && (
          <p className="muted">
            Defined in <code>{entry.file}</code>
            {entry.line_start ? `, lines ${entry.line_start}–${entry.line_end}` : ""}. This bundle does not name its repository, so the source cannot be shown here.
          </p>
        )
      )}
    </div>
  );
}
