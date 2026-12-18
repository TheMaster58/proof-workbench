import katex from "katex";

/**
 * Render a step's paper text (LaTeX prose with inline and display math) to HTML.
 *
 * Math is rendered with KaTeX using the paper's own macros. Common text commands are
 * turned into HTML; references to other steps become links (data-step attributes).
 * Anything unrecognised is shown as written rather than dropped.
 */

export interface RefTarget {
  id: string;
  label: string;
}

export interface TexOptions {
  macros?: Record<string, string>;
  /** LaTeX label (e.g. "lem:Fpair") -> step it names. */
  refs?: Map<string, RefTarget>;
}

const DISPLAY_ENVS = ["equation", "equation*", "align", "align*", "gather", "gather*", "multline", "multline*", "displaymath"];

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function renderMath(src: string, display: boolean, macros: Record<string, string>): string {
  return katex.renderToString(src.replace(/\\label\{[^}]*\}/g, "").trim(), {
    displayMode: display,
    macros: { ...macros }, // KaTeX may add \def's to the object it is given
    throwOnError: false,
    strict: "ignore",
    trust: false,
  });
}

interface Segment {
  math: boolean;
  display: boolean;
  text: string;
}

/** Split into prose and math segments. */
export function splitMath(text: string): Segment[] {
  const out: Segment[] = [];
  let i = 0;
  let prose = "";
  const push = (seg: Segment) => {
    if (prose) out.push({ math: false, display: false, text: prose });
    prose = "";
    out.push(seg);
  };
  while (i < text.length) {
    const rest = text.slice(i);
    let m: RegExpMatchArray | null;
    if (rest.startsWith("\\(") || rest.startsWith("\\[")) {
      const close = rest.startsWith("\\(") ? "\\)" : "\\]";
      const end = text.indexOf(close, i + 2);
      if (end >= 0) {
        push({ math: true, display: close === "\\]", text: text.slice(i + 2, end) });
        i = end + 2;
        continue;
      }
    } else if (rest.startsWith("$$")) {
      const end = text.indexOf("$$", i + 2);
      if (end >= 0) {
        push({ math: true, display: true, text: text.slice(i + 2, end) });
        i = end + 2;
        continue;
      }
    } else if (rest.startsWith("$") && text[i - 1] !== "\\") {
      let end = i + 1;
      while (end < text.length && !(text[end] === "$" && text[end - 1] !== "\\")) end++;
      if (end < text.length) {
        push({ math: true, display: false, text: text.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
    } else if ((m = rest.match(/^\\begin\{([a-z]+\*?)\}/)) && DISPLAY_ENVS.includes(m[1])) {
      const env = m[1];
      const endTag = `\\end{${env}}`;
      const end = text.indexOf(endTag, i);
      if (end >= 0) {
        let body = text.slice(i + m[0].length, end);
        if (env.startsWith("align")) body = `\\begin{aligned}${body}\\end{aligned}`;
        if (env.startsWith("gather")) body = `\\begin{gathered}${body}\\end{gathered}`;
        push({ math: true, display: true, text: body });
        i = end + endTag.length;
        continue;
      }
    }
    prose += text[i];
    i++;
  }
  if (prose) out.push({ math: false, display: false, text: prose });
  return out;
}

function renderProse(src: string, refs: Map<string, RefTarget>): string {
  let s = escapeHtml(src);
  const refLink = (labels: string) =>
    labels
      .split(",")
      .map((l) => l.trim())
      .map((l) => {
        const t = refs.get(l);
        return t
          ? `<a href="#step=${encodeURIComponent(t.id)}" class="ref" data-step="${escapeHtml(t.id)}">${escapeHtml(t.label)}</a>`
          : `<span class="ref-unknown">${escapeHtml(l)}</span>`;
      })
      .join(", ");

  s = s.replace(/\\label\{[^}]*\}/g, "");
  // "Lemma~\ref{x}": the link text already names the result, so drop the word in front.
  s = s.replace(/(?:Theorems?|Lemmas?|Propositions?|Corollar(?:y|ies)|Definitions?|Claims?)~?\s*\\(?:[cC]ref|ref|autoref)\{([^}]*)\}/g, (_m, l) => refLink(l));
  s = s.replace(/\\(?:[cC]ref|autoref|ref)\{([^}]*)\}/g, (_m, l) => refLink(l));
  s = s.replace(/(?:Equations?~?\s*)?\\eqref\{([^}]*)\}/g, (_m, l) => `equation (${escapeHtml(l)})`);
  s = s.replace(/\\cite(?:\[[^\]]*\])?\{([^}]*)\}/g, (_m, l) => `<cite>[${escapeHtml(l)}]</cite>`);
  s = s.replace(/\\(?:emph|textit)\{([^{}]*)\}/g, "<em>$1</em>");
  s = s.replace(/\\textbf\{([^{}]*)\}/g, "<strong>$1</strong>");
  s = s.replace(/\\(?:textup|textrm|text|mbox|textnormal)\{([^{}]*)\}/g, "$1");
  s = s.replace(/\\begin\{enumerate\}(?:\[[^\]]*\])?/g, "<ol>").replace(/\\end\{enumerate\}/g, "</li></ol>");
  s = s.replace(/\\begin\{itemize\}(?:\[[^\]]*\])?/g, "<ul>").replace(/\\end\{itemize\}/g, "</li></ul>");
  s = s.replace(/\\item(?:\[[^\]]*\])?/g, "</li><li>").replace(/<(ol|ul)>\s*<\/li>/g, "<$1>");
  s = s.replace(/\\(?:hfill|qedhere|noindent|medskip|smallskip|bigskip|quad|qquad)\b/g, " ");
  s = s.replace(/\\\\/g, "<br>");
  s = s.replace(/---/g, "\u2014").replace(/--/g, "\u2013").replace(/~/g, "\u00a0");
  s = s.replace(/``/g, "\u201c").replace(/''/g, "\u201d");
  return s;
}

export function renderPaperText(text: string, opts: TexOptions = {}): string {
  const macros = opts.macros ?? {};
  const refs = opts.refs ?? new Map();
  // Render math into placeholders first, so text commands that wrap math still match.
  const rendered: string[] = [];
  const withHoles = splitMath(text)
    .map((seg) => {
      if (!seg.math) return seg.text;
      rendered.push(renderMath(seg.text, seg.display, macros));
      return `\u0000${rendered.length - 1}\u0000`;
    })
    .join("");
  return renderProse(withHoles, refs).replace(/\u0000(\d+)\u0000/g, (_m, n) => rendered[Number(n)]);
}

/** Map LaTeX labels to steps: step ids are labels with ':' replaced by '-' (see tex_to_mapping.py). */
export function refTargets(steps: { id: string; label?: string }[]): Map<string, RefTarget> {
  const map = new Map<string, RefTarget>();
  for (const s of steps) {
    const target = { id: s.id, label: (s.label ?? s.id).replace(/\s*\(.*\)$/, "") };
    map.set(s.id, target);
    const dash = s.id.indexOf("-");
    if (dash > 0) map.set(`${s.id.slice(0, dash)}:${s.id.slice(dash + 1)}`, target);
  }
  return map;
}
