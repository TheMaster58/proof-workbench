import { useState } from "react";
import { StatusMark } from "./components/StatusMark";
import { COPY, ENTRIES, leanSide, PILOTS, RANKED, TOY } from "./homeData";
import type { Status } from "./types";

const VIEWER = "./viewer.html";

export default function HomePage() {
  return (
    <div className="home" id="top">
      <header className="site-head wrap">
        <a className="brand" href="#top">
          <StatusMark status="lean-checked" size={26} title={false} />
          <span>Proof Workbench</span>
        </a>
        <nav aria-label="Main">
          <a href="#pilots">Pilots</a>
          <a href="#review">How review works</a>
          <a href="#ledger">Ledger</a>
        </nav>
      </header>
      <main>
        <section className="hero wrap">
          <h1>Check AI-generated proofs, one step at a time</h1>
          <div className="hero-foot">
            <p>
              Proof Workbench sets each step of a paper beside its Lean code, shows where the two disagree, and keeps a
              public record of which person checked what.
            </p>
            <a className="cta" href={VIEWER}>
              Open the viewer
            </a>
          </div>
        </section>
        <Example />
        <Pilots />
        <Ranking />
        <section className="no-ai">
          <div className="wrap">
            <h2>There is no AI in this tool</h2>
            <p>
              The software reports only what a program can establish for certain. Whether a statement means what the paper
              says is always a person’s call, made under their own name.
            </p>
          </div>
        </section>
        <Ledger />
        <section className="closing wrap">
          <div>
            <h2>Read the Beal proof step by step</h2>
            <p>
              The viewer is open now and needs no account. Signing off on steps comes later, when reviewers can sign in with
              ORCID.
            </p>
          </div>
          <a className="cta" href={VIEWER}>
            Open the viewer
          </a>
        </section>
      </main>
      <footer>
        <div className="wrap">
          <span>Proof Workbench is free, open source and non-commercial.</span>
          <span>Code under Apache 2.0</span>
        </div>
      </footer>
    </div>
  );
}

const LEGEND: [Status, string][] = [
  ["lean-checked", "Lean has checked it"],
  ["not-formalized", "Not in Lean, so a person must read it"],
  ["uses-sorry", "Lean proof is unfinished"],
  ["mathlib", "Cites Mathlib"],
  ["broken-link", "Error"],
];

/** The toy proof as a marked-up page: choose a step to see its Lean side and what is left to decide. */
function Example() {
  const [chosen, setChosen] = useState(TOY.main);
  const step = TOY.nodes.find((n) => n.id === chosen)!;
  const copy = COPY[step.id];
  const lean = leanSide(step);
  return (
    <section className="wrap" aria-label="Example proof">
      <div className="example">
        <div className="paper">
          <h2>
            There is a prime above every <i>n</i>
          </h2>
          <p className="note">A toy proof with planted problems. Select a step to check it.</p>
          {TOY.nodes.map((n) => (
            <button key={n.id} type="button" className="paper-step" aria-pressed={n.id === chosen} onClick={() => setChosen(n.id)}>
              <StatusMark status={n.status} size={26} title={false} />
              <span>
                <b>{n.label}.</b> <i>{COPY[n.id].text}</i>
                {COPY[n.id].proof && <span className="paper-proof">{COPY[n.id].proof}</span>}
              </span>
            </button>
          ))}
        </div>
        <div className="check" aria-live="polite">
          <div className="check-head">
            <h3>{step.label}</h3>
            <span>
              Needs attention: <b>{step.rank.score}</b>
            </span>
          </div>
          <div>
            <h4>In Lean</h4>
            <p className="lean">
              <span className="lean-decl">{lean.name}</span>
              {lean.statement}
            </p>
          </div>
          <div>
            <h4>What the program found</h4>
            <ul>
              {copy.found.map((f) => (
                <li key={f.text}>
                  <StatusMark status={f.mark} size={18} title={false} />
                  <span>{f.text}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="ask">
            <h4>What a person decides</h4>
            <p>{copy.ask}</p>
          </div>
        </div>
      </div>
      <ul className="legend" aria-label="What the marks mean">
        {LEGEND.map(([status, text]) => (
          <li key={status}>
            <StatusMark status={status} size={20} title={false} />
            <span>{text}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

const PILOT_NAME = {
  beal: <>Beal’s conjecture</>,
  abc: (
    <>
      The <i>abc</i> conjecture
    </>
  ),
  pfr: <>Marton’s conjecture</>,
};

function Pilots() {
  return (
    <section className="wrap part" id="pilots">
      <div className="part-head">
        <h2>Lean can pass while the paper goes unchecked</h2>
        <p>
          We ran three large proofs. None of them leaves a gap in its Lean code. What differs is how much of the paper anyone
          can trace to that code.
        </p>
      </div>
      <div className="scroll">
        <table className="pilots">
          <thead>
            <tr>
              <th scope="col">Proof</th>
              <th scope="col">Unfinished Lean proofs</th>
              <th scope="col">Paper steps linked to Lean</th>
            </tr>
          </thead>
          <tbody>
            {PILOTS.map((p) => (
              <tr key={p.id}>
                <th scope="row">
                  <span className="pilot-name">{PILOT_NAME[p.id]}</span>
                  <span className="note">{p.by}</span>
                </th>
                <td className="figure">{p.sorry}</td>
                <td>
                  <span className="figure">
                    {p.linked} of {p.steps}
                  </span>
                  <span className="bar" aria-hidden="true">
                    <span style={{ width: `${(100 * p.linked) / p.steps}%` }} />
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="note">
        Pilot runs from December 2026. Links for the two AI releases are a first draft: we link a step only when its statement
        matches the Lean code exactly, and finding the rest is a job for reviewers.
      </p>
    </section>
  );
}

function Ranking() {
  return (
    <section className="wrap part ranking" id="review">
      <div>
        <h2>Start where a person is needed most</h2>
        <p>
          Every step gets a score from published rules, and the reasons sit next to it. You see why a step is at the top, and
          you can disagree with the order.
        </p>
        <p className="note">These are the scores for the toy proof above.</p>
      </div>
      <table>
        <thead>
          <tr>
            <th scope="col">Score</th>
            <th scope="col">Step</th>
            <th scope="col">Why</th>
          </tr>
        </thead>
        <tbody>
          {RANKED.map((n) => (
            <tr key={n.id}>
              <td className="score">{n.rank.score}</td>
              <th scope="row">{n.label}</th>
              <td>{COPY[n.id].why}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function Ledger() {
  return (
    <section className="wrap part" id="ledger">
      <div className="part-head">
        <h2>Every verdict stays on the record</h2>
        <p>
          Approvals and objections go into a public ledger. Each entry carries the fingerprint of the one before it, so nobody
          can quietly change an old one. A correction is a new entry.
        </p>
      </div>
      <ol className="entries">
        {ENTRIES.map((e) => (
          <li key={e.hash}>
            <p className={`verdict mark-${e.mark}`}>
              <StatusMark status={e.mark} size={24} title={false} />
              <span>{e.verdict}</span>
            </p>
            <blockquote>“{e.note.replace(">=", "≥")}”</blockquote>
            <p className="note">{e.who}, 17 December 2026</p>
            <p className="chain">
              <span>
                after <b>{e.prev}</b>
              </span>
              <span>
                this <b>{e.hash}</b>
              </span>
            </p>
          </li>
        ))}
      </ol>
      <p className="note">
        Sample entries for the toy proof, with test reviewers. The proposed rule for calling a proof verified asks for at least
        three people to approve its main statement and for every objection to be resolved.
      </p>
    </section>
  );
}
