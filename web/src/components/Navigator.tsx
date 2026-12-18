import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import { matches, type Model, type OutlineItem } from "../model";
import type { Finding } from "../types";
import { findingSummary, StepLabel } from "./Bits";
import { StatusMark } from "./StatusMark";

export type NavTab = "attention" | "outline" | "findings";

interface Props {
  model: Model;
  selected: string;
  onSelect: (id: string) => void;
  tab: NavTab;
  onTab: (tab: NavTab) => void;
}

/** Up/down arrows move between the buttons of a list. */
function arrowKeys(e: KeyboardEvent<HTMLElement>) {
  if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
  const buttons = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>("button.nav-item"));
  const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
  const next = buttons[e.key === "ArrowDown" ? Math.min(i + 1, buttons.length - 1) : Math.max(i - 1, 0)];
  if (next) {
    e.preventDefault();
    next.focus();
    next.click();
  }
}

export function Navigator({ model, selected, onSelect, tab, onTab }: Props) {
  const [query, setQuery] = useState("");
  const listRef = useRef<HTMLDivElement>(null);
  const tabs: { id: NavTab; label: string; count?: number }[] = [
    { id: "attention", label: "Attention order" },
    { id: "outline", label: "Outline" },
    { id: "findings", label: "Findings", count: model.graph.findings.length },
  ];

  return (
    <nav className="navigator" aria-label="Steps">
      <div className="nav-search">
        <label htmlFor="step-search" className="visually-hidden">
          Search steps
        </label>
        <input
          id="step-search"
          type="search"
          placeholder="Search steps, text or Lean names"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      <div className="tabs" role="tablist" aria-label="Ways to list the steps">
        {tabs.map((t) => (
          <button
            key={t.id}
            role="tab"
            id={`tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls="nav-panel"
            className={tab === t.id ? "tab active" : "tab"}
            onClick={() => onTab(t.id)}
          >
            {t.label}
            {t.count !== undefined && <span className="tab-count">{t.count}</span>}
          </button>
        ))}
      </div>
      <div id="nav-panel" role="tabpanel" aria-labelledby={`tab-${tab}`} className="nav-panel" ref={listRef} onKeyDown={arrowKeys}>
        {tab === "attention" && <AttentionList model={model} query={query} selected={selected} onSelect={onSelect} />}
        {tab === "outline" && <Outline model={model} query={query} selected={selected} onSelect={onSelect} />}
        {tab === "findings" && <FindingsList model={model} query={query} selected={selected} onSelect={onSelect} />}
      </div>
    </nav>
  );
}

interface ListProps {
  model: Model;
  query: string;
  selected: string;
  onSelect: (id: string) => void;
}

function AttentionList({ model, query, selected, onSelect }: ListProps) {
  const steps = model.attention.filter((s) => matches(s, query));
  if (!steps.length) return <p className="empty">No step matches "{query}".</p>;
  return (
    <>
      <p className="nav-note">Highest score first, by the published rules ({model.graph.ranking_rules}).</p>
      <ol className="attention">
        {steps.map((s) => (
          <li key={s.id}>
            <button className={`nav-item${s.id === selected ? " selected" : ""}`} aria-current={s.id === selected} onClick={() => onSelect(s.id)}>
              <StatusMark status={s.status} size={16} />
              <span className="nav-main">
                <span className="nav-title">
                  <StepLabel step={s} model={model} />
                </span>
                <span className="nav-reasons">{s.rank.reasons.join("; ")}</span>
              </span>
              <span className="score" aria-label={`score ${s.rank.score}`}>
                {s.rank.score}
              </span>
            </button>
          </li>
        ))}
      </ol>
    </>
  );
}

function Outline({ model, query, selected, onSelect }: ListProps) {
  const filtering = query.trim() !== "";
  const visible = useMemo(() => {
    if (!filtering) return null;
    return new Set(model.steps.filter((s) => matches(s, query)).map((s) => s.id));
  }, [model, query, filtering]);

  const render = (item: OutlineItem) => {
    const step = model.byId.get(item.id);
    if (!step) return null;
    const children = item.children.map(render).filter(Boolean);
    const shown = !visible || visible.has(item.id) || children.length > 0;
    if (!shown) return null;
    return (
      <li key={`${item.id}-${item.depth}`}>
        <button className={`nav-item${item.id === selected ? " selected" : ""}${item.repeat ? " repeat" : ""}`} aria-current={item.id === selected} onClick={() => onSelect(item.id)}>
          <StatusMark status={step.status} size={16} />
          <span className="nav-title">
            <StepLabel step={step} model={model} />
          </span>
          {item.repeat && <span className="repeat-note">listed above</span>}
        </button>
        {children.length > 0 && <ul>{children}</ul>}
      </li>
    );
  };

  const off = model.offPath.map((id) => model.byId.get(id)!).filter((s) => !visible || visible.has(s.id));
  return (
    <>
      <p className="nav-note">The main result, then what each step uses.</p>
      <ul className="outline">{render(model.outline)}</ul>
      {off.length > 0 && (
        <>
          <h3 className="nav-group">Not needed for the main result</h3>
          <ul className="outline">
            {off.map((s) => (
              <li key={s.id}>
                <button className={`nav-item${s.id === selected ? " selected" : ""}`} aria-current={s.id === selected} onClick={() => onSelect(s.id)}>
                  <StatusMark status={s.status} size={16} />
                  <span className="nav-title">
                  <StepLabel step={s} model={model} />
                </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

const SEVERITY_TITLE = { error: "Errors", warning: "Warnings", info: "Notes" } as const;

function FindingsList({ model, query, selected, onSelect }: ListProps) {
  const groups = (["error", "warning", "info"] as const).map((sev) => ({
    sev,
    items: model.graph.findings.filter(
      (f) => f.severity === sev && (!query.trim() || f.message.toLowerCase().includes(query.toLowerCase()) || (f.node && matches(model.byId.get(f.node)!, query))),
    ),
  }));
  if (groups.every((g) => !g.items.length)) return <p className="empty">{query ? `No finding matches "${query}".` : "No findings."}</p>;
  return (
    <>
      {groups
        .filter((g) => g.items.length)
        .map((g) => (
          <section key={g.sev}>
            <h3 className={`nav-group sev-${g.sev}`}>
              {SEVERITY_TITLE[g.sev]} <span className="tab-count">{g.items.length}</span>
            </h3>
            <ul className="findings">
              {g.items.map((f, i) => (
                <li key={i}>
                  <FindingButton finding={f} model={model} selected={selected} onSelect={onSelect} />
                </li>
              ))}
            </ul>
          </section>
        ))}
    </>
  );
}

function FindingButton({ finding, model, selected, onSelect }: { finding: Finding; model: Model; selected: string; onSelect: (id: string) => void }) {
  const step = finding.node ? model.byId.get(finding.node) : undefined;
  if (!step) return <p className="finding-text">{finding.message}</p>;
  return (
    <button className={`nav-item finding${step.id === selected ? " selected" : ""}`} onClick={() => onSelect(step.id)}>
      <span className="nav-main">
        <span className="nav-title">
            <StepLabel step={step} model={model} />
          </span>
        <span className="finding-text">{findingSummary(finding, model)}</span>
      </span>
    </button>
  );
}
