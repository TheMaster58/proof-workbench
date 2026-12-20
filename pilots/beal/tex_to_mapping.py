"""Draft a pwb mapping from a LaTeX paper: one step per numbered result, "uses" from the refs in its proof.

This is a starting point for the human tree-building task, not a finished mapping:
it only sees what the source states explicitly (environments, labels, \\ref in proofs).
Lean links are added separately, by hand, and must be confirmed by a reviewer.

Usage: python tex_to_mapping.py main.tex > draft.yaml
"""

from __future__ import annotations

import re
import sys
from dataclasses import dataclass, field

COUNTED = ["theorem", "proposition", "lemma", "corollary", "claim", "definition",
           "convention", "example", "remark", "notation"]  # share one counter per section
# Headline results with a counter of their own, printed as letters (Theorem A, B, ...):
# \newtheorem{mainthm}{Theorem} with \renewcommand{\themainthm}{\Alph{mainthm}}.
LETTERED = ["mainthm"]
KEPT = {"theorem": "theorem", "proposition": "proposition", "lemma": "lemma",
        "corollary": "corollary", "claim": "lemma", "definition": "definition",
        "mainthm": "theorem"}
LABEL_NAMES = {"theorem": "Theorem", "proposition": "Proposition", "lemma": "Lemma",
               "corollary": "Corollary", "claim": "Claim", "definition": "Definition",
               "mainthm": "Theorem"}

TOKEN = re.compile(
    r"\\section\*?\{"
    r"|\\begin\{(" + "|".join(COUNTED + LETTERED) + r")\}"
    r"|\\begin\{proof\}"
)
REF = re.compile(r"\\(?:[cC]ref|ref|autoref|eqref)\{([^}]*)\}")
LABEL = re.compile(r"\\label\{([^}]*)\}")


@dataclass
class Result:
    env: str
    number: str
    title: str
    label: str | None
    body: str
    uses: list[str] = field(default_factory=list)


def _strip_comments(tex: str) -> str:
    return re.sub(r"(?<!\\)%.*", "", tex)


def _optional_arg(tex: str, pos: int) -> tuple[str, int]:
    """Read a [...] argument starting at pos (balanced), if present."""
    if pos < len(tex) and tex[pos] == "[":
        depth = 0
        for i in range(pos, len(tex)):
            if tex[i] == "[":
                depth += 1
            elif tex[i] == "]":
                depth -= 1
                if depth == 0:
                    return tex[pos + 1 : i], i + 1
    return "", pos


def _refs(text: str) -> list[str]:
    out: list[str] = []
    for group in REF.findall(text):
        for label in group.split(","):
            label = label.strip()
            if label and label not in out:
                out.append(label)
    return out


def parse(tex: str) -> list[Result]:
    tex = _strip_comments(tex)
    start = tex.find("\\begin{document}")
    tex = tex[start:] if start >= 0 else tex
    section, counter, lettered = 0, 0, 0
    results: list[Result] = []
    by_label: dict[str, Result] = {}
    last: Result | None = None
    pos = 0
    while True:
        m = TOKEN.search(tex, pos)
        if not m:
            break
        if m.group(0).startswith("\\section"):
            if not m.group(0).startswith("\\section*"):
                section += 1
                counter = 0
            pos = m.end()
            continue
        if m.group(1):  # a counted environment
            env = m.group(1)
            if env in LETTERED:
                lettered += 1
                number = chr(ord("A") + lettered - 1)
            else:
                counter += 1
                number = f"{section}.{counter}"
            title, body_start = _optional_arg(tex, m.end())
            end = tex.find(f"\\end{{{env}}}", body_start)
            body = tex[body_start:end].strip()
            label_m = LABEL.search(body)
            label = label_m.group(1) if label_m else None
            body = LABEL.sub("", body).strip()
            pos = end + len(env) + 6
            if env in KEPT:
                r = Result(env, number, title.strip(), label, body)
                r.uses.extend(u for u in _refs(body) if u != label)
                results.append(r)
                if label:
                    by_label[label] = r
                last = r
            continue
        # a proof: attach to the result named in its optional argument, else the last result
        arg, body_start = _optional_arg(tex, m.end())
        end = tex.find("\\end{proof}", body_start)
        target = last
        for ref in _refs(arg):
            if ref in by_label:
                target = by_label[ref]
        if target is not None:
            for ref in _refs(tex[body_start:end]):
                if ref != target.label and ref not in target.uses:
                    target.uses.append(ref)
        pos = end + len("\\end{proof}")
    return results


def _braced(tex: str, pos: int) -> tuple[str, int] | None:
    """Read a {...} group starting at pos (balanced). Returns (content, end) or None."""
    while pos < len(tex) and tex[pos].isspace():
        pos += 1
    if pos >= len(tex) or tex[pos] != "{":
        return None
    depth = 0
    for i in range(pos, len(tex)):
        if tex[i] == "{" and tex[i - 1] != "\\":
            depth += 1
        elif tex[i] == "}" and tex[i - 1] != "\\":
            depth -= 1
            if depth == 0:
                return tex[pos + 1 : i], i + 1
    return None


MACRO_DEF = re.compile(r"\\(?:re)?newcommand\*?|\\DeclareMathOperator\*?")


def extract_macros(tex: str) -> dict[str, str]:
    """Zero- and n-argument macros from the preamble, in the form KaTeX accepts."""
    tex = _strip_comments(tex)
    preamble = tex.split("\\begin{document}", 1)[0]
    macros: dict[str, str] = {}
    for m in MACRO_DEF.finditer(preamble):
        name = _braced(preamble, m.end())
        if name is None:
            continue
        pos = name[1]
        opt = re.match(r"\s*\[\d\]", preamble[pos:])
        if opt:
            pos += opt.end()
        body = _braced(preamble, pos)
        if body is None or not name[0].startswith("\\"):
            continue
        if "\\mark" in body[0] or name[0].endswith("rulewidth"):
            continue  # page-layout commands, not mathematics
        if m.group(0).startswith("\\DeclareMathOperator"):
            star = m.group(0).endswith("*")
            macros[name[0]] = f"\\operatorname{'*' if star else ''}{{{body[0]}}}"
        else:
            macros[name[0]] = body[0]
    return macros


def node_id(r: Result) -> str:
    return r.label.replace(":", "-") if r.label else f"{r.env[:3]}-{r.number}"


def to_yaml(results: list[Result]) -> str:
    ids = {r.label: node_id(r) for r in results if r.label}
    lines = []
    for r in results:
        uses = [ids[u] for u in r.uses if u in ids and ids[u] != node_id(r)]
        label = f"{LABEL_NAMES[r.env]} {r.number}" + (f" ({r.title})" if r.title else "")
        text = " ".join(r.body.split())
        lines.append(f"  - id: {node_id(r)}")
        lines.append(f"    label: {yaml_str(label)}")
        lines.append(f"    kind: {KEPT[r.env]}")
        lines.append(f"    text: {yaml_str(text)}")
        if uses:
            lines.append(f"    uses: [{', '.join(uses)}]")
        lines.append("")
    return "\n".join(lines)


def yaml_str(s: str) -> str:
    return '"' + s.replace("\\", "\\\\").replace('"', '\\"') + '"'


if __name__ == "__main__":
    print(to_yaml(parse(open(sys.argv[1], encoding="utf-8").read())))
