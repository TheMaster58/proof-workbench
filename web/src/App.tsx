import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { Navigator, type NavTab } from "./components/Navigator";
import { StatusMark } from "./components/StatusMark";
import { StepDetail } from "./components/StepDetail";
import { buildModel, GraphError, parseGraph, STATUS_COUNT_LABEL, type Model } from "./model";
import type { Status } from "./types";

/** Shown inside the hosted app: no example picker or file button. */
const EMBEDDED = new URLSearchParams(window.location.search).has("embed");

/** On the public site the viewer sits beside the home page; the hosted app serves it on its own. */
const HAS_HOME = !EMBEDDED && /\/viewer(\.html)?$/.test(window.location.pathname);

const MapView = lazy(() => import("./components/MapView"));

const EXAMPLES = [
  { id: "beal", title: "Beal's conjecture (OpenAI, Dec 2026)" },
  { id: "beal-lean", title: "Beal: every Lean declaration (5,708 steps)" },
  { id: "tiny-lean", title: "Tiny Lean example" },
  { id: "tiny", title: "Toy example: a prime above every n" },
];

const plural = (n: number, word: string) => `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;

type Loaded = { model: Model; source: string } | { error: string; source: string } | null;

function readHash(): { step?: string; view?: string } {
  const params = new URLSearchParams(window.location.hash.slice(1));
  return { step: params.get("step") ?? undefined, view: params.get("view") ?? undefined };
}

export default function App() {
  const [loaded, setLoaded] = useState<Loaded>(null);
  const [selected, setSelected] = useState<string>("");
  const [view, setView] = useState<"steps" | "map">(readHash().view === "map" ? "map" : "steps");
  const [tab, setTab] = useState<NavTab>("attention");
  const [dragging, setDragging] = useState(false);

  const show = useCallback((value: unknown, source: string) => {
    try {
      const model = buildModel(parseGraph(value));
      setLoaded({ model, source });
      const wanted = readHash().step;
      setSelected(wanted && model.byId.has(wanted) ? wanted : model.attention[0]?.id ?? model.graph.main);
    } catch (err) {
      setLoaded({ error: err instanceof GraphError ? err.message : `The file could not be read: ${(err as Error).message}`, source });
    }
  }, []);

  const loadUrl = useCallback(
    async (url: string, source: string) => {
      try {
        const r = await fetch(url);
        if (!r.ok) throw new Error(`the server answered ${r.status}`);
        show(await r.json(), source);
      } catch (err) {
        setLoaded({ error: `Could not load ${url}: ${(err as Error).message}.`, source });
      }
    },
    [show],
  );

  const loadFile = useCallback(
    async (file: File) => {
      try {
        show(JSON.parse(await file.text()), file.name);
      } catch {
        setLoaded({ error: `${file.name} is not valid JSON. Open the proofgraph.json written by pwb build.`, source: file.name });
      }
    },
    [show],
  );

  // First load: ?data=<url> or ?example=<id>, otherwise the Beal pilot.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const data = params.get("data");
    if (data) loadUrl(data, data);
    else {
      const ex = EXAMPLES.find((e) => e.id === params.get("example")) ?? EXAMPLES[0];
      loadUrl(`${import.meta.env.BASE_URL}data/${ex.id}.json`, ex.id);
    }
  }, [loadUrl]);

  // Keep the selected step and view in the address, so a link opens the same place.
  useEffect(() => {
    if (!selected) return;
    const params = new URLSearchParams();
    params.set("step", selected);
    if (view === "map") params.set("view", "map");
    history.replaceState(null, "", `${window.location.pathname}${window.location.search}#${params}`);
  }, [selected, view]);

  useEffect(() => {
    const onHash = () => {
      const { step } = readHash();
      if (step) setSelected(step);
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const select = useCallback((id: string) => {
    setSelected(id);
    document.querySelector(".detail")?.scrollTo({ top: 0 });
  }, []);

  const pickExample = (id: string) => {
    const url = new URL(window.location.href);
    url.searchParams.delete("data");
    url.searchParams.set("example", id);
    url.hash = "";
    history.replaceState(null, "", url);
    loadUrl(`${import.meta.env.BASE_URL}data/${id}.json`, id);
  };

  const model = loaded && "model" in loaded ? loaded.model : null;
  const step = model?.byId.get(selected);

  return (
    <div
      className={`app${dragging ? " dragging" : ""}`}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        const file = e.dataTransfer.files[0];
        if (file) loadFile(file);
      }}
    >
      <a className="skip" href="#detail">
        Skip to the step
      </a>
      <Header loaded={loaded} model={model} view={view} onView={setView} onExample={pickExample} onFile={loadFile} />
      {!loaded && <p className="loading">Loading the proof…</p>}
      {loaded && "error" in loaded && (
        <div className="load-error" role="alert">
          <h2>This proof graph could not be opened</h2>
          <p>{loaded.error}</p>
          <p>Pick an example above, or open a proofgraph.json from your computer. Files you open stay in your browser.</p>
        </div>
      )}
      {model && (
        <div className={`workspace view-${view}`}>
          <Navigator key={loaded!.source} model={model} selected={selected} onSelect={select} tab={tab} onTab={setTab} />
          <main id="detail" className="detail" tabIndex={-1}>
            {view === "map" && (
              <Suspense fallback={<p className="loading">Drawing the map…</p>}>
                <MapView key={loaded!.source} model={model} selected={selected} onSelect={select} />
              </Suspense>
            )}
            {step ? <StepDetail model={model} step={step} onSelect={select} compact={view === "map"} /> : <p className="empty">Choose a step on the left.</p>}
          </main>
        </div>
      )}
      {dragging && <div className="drop-hint">Drop a proofgraph.json to open it</div>}
    </div>
  );
}

function Header({
  loaded,
  model,
  view,
  onView,
  onExample,
  onFile,
}: {
  loaded: Loaded;
  model: Model | null;
  view: "steps" | "map";
  onView: (v: "steps" | "map") => void;
  onExample: (id: string) => void;
  onFile: (f: File) => void;
}) {
  const src = model?.graph.source;
  const exampleId = loaded && EXAMPLES.some((e) => e.id === loaded.source) ? loaded.source : "";
  const statuses = useMemo(
    () => (model ? (Object.entries(model.counts.status) as [Status, number][]).filter(([, n]) => n > 0) : []),
    [model],
  );
  return (
    <header className="top">
      <div className="top-title">
        <p className="product">{HAS_HOME ? <a href="./">Proof workbench</a> : "Proof workbench"}</p>
        <h1>{model?.graph.paper?.title ?? (loaded && "error" in loaded ? "No proof open" : "Loading")}</h1>
        {src && (
          <dl className="provenance">
            {src.repo && (
              <div>
                <dt>Repository</dt>
                <dd>
                  {src.commit ? (
                    <a href={`https://github.com/${src.repo}/tree/${src.commit}`} target="_blank" rel="noreferrer">
                      {src.repo} at {src.commit.slice(0, 7)}
                    </a>
                  ) : (
                    src.repo
                  )}
                </dd>
              </div>
            )}
            {src.lean_version && (
              <div>
                <dt>Lean</dt>
                <dd>{src.lean_version}</dd>
              </div>
            )}
            {src.mathlib_rev && src.mathlib_rev !== "sample" && (
              <div>
                <dt>Mathlib</dt>
                <dd>{src.mathlib_rev.slice(0, 7)}</dd>
              </div>
            )}
          </dl>
        )}
      </div>
      {model && (
        <div className="top-summary">
          <ul className="status-counts" aria-label="Steps by status">
            {statuses.map(([status, n]) => (
              <li key={status}>
                <StatusMark status={status} size={15} title={false} />
                <span>
                  {n.toLocaleString()} {STATUS_COUNT_LABEL[status]}
                </span>
              </li>
            ))}
          </ul>
          <p className="finding-counts">
            {plural(model.counts.severity.error, "error")}, {plural(model.counts.severity.warning, "warning")} across {plural(model.steps.length, "step")}
          </p>
        </div>
      )}
      <div className="top-controls">
        <div className="segmented" role="group" aria-label="View">
          <button aria-pressed={view === "steps"} onClick={() => onView("steps")} disabled={!model}>
            Steps
          </button>
          <button aria-pressed={view === "map"} onClick={() => onView("map")} disabled={!model}>
            Map
          </button>
        </div>
        {!EMBEDDED && (
          <>
          <label className="select">
            <span className="visually-hidden">Example proof</span>
            <select value={exampleId} onChange={(e) => e.target.value && onExample(e.target.value)}>
              {!exampleId && <option value="">Your file</option>}
              {EXAMPLES.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.title}
                </option>
              ))}
            </select>
          </label>
          <label className="file-button">
            Open proofgraph.json
            <input
              type="file"
              accept=".json,application/json"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) onFile(f);
                e.target.value = "";
              }}
            />
          </label>
          </>
        )}
      </div>
    </header>
  );
}
