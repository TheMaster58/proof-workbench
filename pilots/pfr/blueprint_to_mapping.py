"""Turn the PFR blueprint into a pwb mapping (mapping.yaml), as a human-written control.

    python blueprint_to_mapping.py BLUEPRINT_SRC PFR_EXPORT_JSON [REPORT_JSON] > mapping.yaml

PFR (teorth/pfr) is a human-written proof, formalized by a team of people, with a
leanblueprint: every result in blueprint/src/chapter/*.tex carries \\label, and where it
is formalized \\lean{...} with the Lean names, \\leanok, and \\uses{...} for the results
it depends on (in the statement and in the proof). So unlike the AI releases, the
paper-Lean links here were written by people, and this script only copies them:

- one step per theorem, lemma, sub-lemma, proposition, corollary and definition, in
  blueprint order, numbered like the blueprint (chapter.counter);
- "uses" = the \\uses of the statement and of its proof;
- "lean" = the \\lean names that the PFR export defines. Names it does not define
  (results that live in Mathlib or in a dependency such as AddCombi) go under
  "mathlib", the field for results a step cites from outside the project.

The optional report lists what the blueprint claims (\\leanok) next to what the export
shows, for the write-up. Nothing here judges the mathematics.
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

import yaml

COUNTED = ["theorem", "definition", "proposition", "lemma", "sublemma", "corollary", "remark", "example"]
KEPT = {"theorem": "theorem", "definition": "definition", "proposition": "proposition",
        "lemma": "lemma", "sublemma": "lemma", "corollary": "corollary"}
NAMES = {"theorem": "Theorem", "definition": "Definition", "proposition": "Proposition",
         "lemma": "Lemma", "sublemma": "Sub-lemma", "corollary": "Corollary"}

TOKEN = re.compile(r"\\begin\{(" + "|".join(COUNTED) + r"|proof)\}")
CMD = {name: re.compile(r"\\" + name + r"\{([^}]*)\}") for name in ("label", "lean", "uses")}
FLAG = re.compile(r"\\(leanok|mathlibok|notready)\b")


def strip_comments(tex: str) -> str:
    return re.sub(r"(?<!\\)%.*", "", tex)


def optional_arg(tex: str, pos: int) -> tuple[str, int]:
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


def names(pattern: re.Pattern[str], text: str) -> list[str]:
    out: list[str] = []
    for group in pattern.findall(text):
        for item in group.split(","):
            item = item.strip()
            if item and item not in out:
                out.append(item)
    return out


def clean(text: str) -> str:
    for pattern in CMD.values():
        text = pattern.sub("", text)
    return " ".join(FLAG.sub("", text).split())


def node_id(label: str) -> str:
    return re.sub(r"[\s#/?]", "-", label)


def chapters(src: Path) -> list[Path]:
    main = strip_comments((src / "chapter" / "main.tex").read_text(encoding="utf-8"))
    return [src / f"{name}.tex" for name in re.findall(r"\\input\{([^}]*)\}", main)]


def parse(src: Path) -> list[dict]:
    results: list[dict] = []
    for chapter_no, path in enumerate(chapters(src), start=1):
        tex = strip_comments(path.read_text(encoding="utf-8"))
        counter, last, pos = 0, None, 0
        while (m := TOKEN.search(tex, pos)):
            env = m.group(1)
            title, body_start = optional_arg(tex, m.end())
            end = tex.find(f"\\end{{{env}}}", body_start)
            body = tex[body_start:end]
            pos = end + len(env) + 6
            if env == "proof":
                if last is not None:
                    for u in names(CMD["uses"], body):
                        if u not in last["uses"]:
                            last["uses"].append(u)
                    last["proof_leanok"] = bool(re.search(r"\\leanok\b", body))
                continue
            counter += 1
            labels = names(CMD["label"], body)
            if env not in KEPT or not labels:
                last = None
                continue
            last = {
                "label": labels[0], "env": env, "number": f"{chapter_no}.{counter}",
                "title": " ".join(title.split()), "text": clean(body),
                "lean": names(CMD["lean"], body), "uses": names(CMD["uses"], body),
                "statement_leanok": bool(re.search(r"\\leanok\b", body)), "proof_leanok": False,
                "chapter": path.stem,
            }
            results.append(last)
    return results


def main(src: str, export_path: str, report_path: str | None = None) -> None:
    results = parse(Path(src))
    export = json.loads(Path(export_path).read_text(encoding="utf-8"))
    decls = {d["name"]: d for d in export["declarations"]}
    ids = {r["label"]: node_id(r["label"]) for r in results}

    nodes, outside, unknown_uses = [], [], []
    for r in results:
        node = {"id": ids[r["label"]],
                "label": f"{NAMES[r['env']]} {r['number']}" + (f" ({r['title']})" if r["title"] else ""),
                "kind": KEPT[r["env"]], "text": r["text"]}
        uses = []
        for u in r["uses"]:
            if u in ids and ids[u] != node["id"]:
                uses.append(ids[u])
            elif u not in ids:
                unknown_uses.append((r["label"], u))
        if uses:
            node["uses"] = uses
        lean = [n for n in r["lean"] if n in decls]
        other = [n for n in r["lean"] if n not in decls]
        if lean:
            node["lean"] = lean
        if other:
            node["mathlib"] = other
            outside.extend((r["label"], n) for n in other)
        nodes.append(node)

    mapping = {
        "format": "pwb-mapping",
        "version": 1,
        "paper": {"title": "Marton's conjecture (PFR) blueprint",
                  "url": "https://teorth.github.io/pfr/blueprint/"},
        "main": "pfr",
        "nodes": nodes,
    }
    header = (
        "# Generated by blueprint_to_mapping.py from the PFR blueprint (teorth/pfr), a human-written\n"
        "# control for the AI pilots. Steps, 'uses' and Lean links are copied from the blueprint's own\n"
        "# \\label, \\uses and \\lean annotations, which people wrote. Lean names that the PFR export does\n"
        "# not define (Mathlib or dependencies such as AddCombi) are listed under 'mathlib'.\n"
    )
    sys.stdout.write(header + yaml.safe_dump(mapping, sort_keys=False, allow_unicode=True, width=100))

    if report_path:
        sorry = {n for n, d in decls.items() if d.get("uses_sorry")}
        claimed = [r for r in results if r["proof_leanok"]]
        report = {
            "steps": len(results),
            "steps_with_lean_names": sum(1 for r in results if r["lean"]),
            "statement_leanok": sum(1 for r in results if r["statement_leanok"]),
            "proof_leanok": len(claimed),
            "proof_leanok_but_lean_uses_sorry": sorted(
                r["label"] for r in claimed if any(n in sorry for n in r["lean"])),
            "lean_names_outside_export": [{"step": s, "name": n} for s, n in outside],
            "uses_of_unknown_labels": [{"step": s, "label": u} for s, u in unknown_uses],
        }
        Path(report_path).write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main(*sys.argv[1:4])
