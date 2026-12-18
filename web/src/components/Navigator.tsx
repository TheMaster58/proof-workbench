import { useEffect, useMemo, useRef, useState, type JSX, type KeyboardEvent } from "react";
import { matches, stepTitle, type Model, type OutlineItem } from "../model";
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

const PAGE = 200;
/** Outlines up to this size open fully; larger ones open one level and expand on demand. */
const OPEN_ALL_BELOW = 120;
/** "Expand all" is offered up to this size. */
const EXPAND_ALL_MAX = 1000;

/** Show long lists a page at a time. */
function usePaged<T>(items: T[], resetKey: string) {
  const [count, setCount] = useState(PAGE);
  useEffect(() => setCount(PAGE), [resetKey]);
  return { items: items.slice(0, count), left: Math.max(0, items.length - count), more: () => setCount((c) => c + PAGE) };
}

function ShowMore({ left, onClick }: { left: number; onClick: () => void }) {
  if (left <= 0) return null;
  return (
    <button className="show-more" onClick={onClick}>
      Show {Math.min(PAGE, left)} more ({left.toLocaleString()} not shown)
    </button>
  );
}

function AttentionList({ model, query, selected, onSelect }: ListProps) {
  const steps = useMemo(() => model.attention.filter((s) => matches(s, query)), [model, query]);
  const page = usePaged(steps, query);
  if (!steps.length) return <p className="empty">No step matches "{query}".</p>;
  return (
    <>
      <p className="nav-note">Highest score first, by the published rules ({model.graph.ranking_rules}).</p>
      <ol className="attention">
        {page.items.map((s) => (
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
      <ShowMore left={page.left} onClick={page.more} />
    </>
  );
}

function branchIds(item: OutlineItem, out: string[] = []): string[] {
  if (!item.repeat && item.children.length) {
    out.push(item.id);
    item.children.forEach((c) => branchIds(c, out));
  }
  return out;
}

function Disclosure({ open }: { open: boolean }) {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" className={open ? "chevron open" : "chevron"}>
      <path d="M4 2.5 L8 6 L4 9.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Outline({ model, query, selected, onSelect }: ListProps) {
  const filtering = query.trim() !== "";
  const visible = useMemo(() => {
    if (!filtering) return null;
    return new Set(model.steps.filter((s) => matches(s, query)).map((s) => s.id));
  }, [model, query, filtering]);
  const allBranches = useMemo(() => branchIds(model.outline), [model]);
  const [expanded, setExpanded] = useState<Set<string>>(() =>
    model.steps.length <= OPEN_ALL_BELOW ? new Set(allBranches) : new Set([model.outline.id]),
  );
  const toggle = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const render = (item: OutlineItem): JSX.Element | null => {
    const step = model.byId.get(item.id);
    if (!step) return null;
    const branch = !item.repeat && item.children.length > 0;
    // While searching, branches holding a match open by themselves.
    const open = branch && (filtering || expanded.has(item.id));
    const children = open ? item.children.map(render).filter((c): c is JSX.Element => c !== null) : [];
    const shown = !visible || visible.has(item.id) || children.length > 0;
    if (!shown) return null;
    return (
      <li key={`${item.id}-${item.depth}`}>
        <div className="outline-row">
          {branch && !filtering ? (
            <button
              className="disclosure"
              aria-expanded={open}
              aria-label={`${open ? "Hide" : "Show"} the ${item.children.length} steps ${stepTitle(step)} uses`}
              onClick={() => toggle(item.id)}
            >
              <Disclosure open={open} />
            </button>
          ) : (
            <span className="disclosure-space" />
          )}
          <button className={`nav-item${item.id === selected ? " selected" : ""}${item.repeat ? " repeat" : ""}`} aria-current={item.id === selected} onClick={() => onSelect(item.id)}>
            <StatusMark status={step.status} size={16} />
            <span className="nav-title">
              <StepLabel step={step} model={model} />
            </span>
            {item.repeat && <span className="repeat-note">listed above</span>}
            {branch && !open && <span className="repeat-note">{item.children.length}</span>}
          </button>
        </div>
        {children.length > 0 && <ul>{children}</ul>}
      </li>
    );
  };

  const off = useMemo(
    () => model.offPath.map((id) => model.byId.get(id)!).filter((s) => !visible || visible.has(s.id)),
    [model, visible],
  );
  const offPage = usePaged(off, query);
  return (
    <>
      <div className="nav-note outline-note">
        <span>The main result, then what each step uses.</span>
        {!filtering && allBranches.length > 1 && (
          <span className="outline-actions">
            {model.steps.length <= EXPAND_ALL_MAX && (
              <button className="link-button" onClick={() => setExpanded(new Set(allBranches))}>
                Expand all
              </button>
            )}
            <button className="link-button" onClick={() => setExpanded(new Set([model.outline.id]))}>
              Collapse all
            </button>
          </span>
        )}
      </div>
      <ul className="outline">{render(model.outline)}</ul>
      {off.length > 0 && (
        <>
          <h3 className="nav-group">Not needed for the main result</h3>
          <ul className="outline">
            {offPage.items.map((s) => (
              <li key={s.id}>
                <div className="outline-row">
                  <span className="disclosure-space" />
                  <button className={`nav-item${s.id === selected ? " selected" : ""}`} aria-current={s.id === selected} onClick={() => onSelect(s.id)}>
                    <StatusMark status={s.status} size={16} />
                    <span className="nav-title">
                      <StepLabel step={s} model={model} />
                    </span>
                  </button>
                </div>
              </li>
            ))}
          </ul>
          <ShowMore left={offPage.left} onClick={offPage.more} />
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
              {g.items.slice(0, PAGE * 5).map((f, i) => (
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
