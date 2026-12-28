import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { COPY, ENTRIES, PILOTS, paperLinks, RANKED, TOY } from "./homeData";
import { parseGraph } from "./model";

const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf-8"));

describe("home page", () => {
  it("has wording for every step of the toy proof, one line per finding", () => {
    expect(Object.keys(COPY).sort()).toEqual(TOY.nodes.map((n) => n.id).sort());
    for (const n of TOY.nodes) {
      const findings = TOY.findings.filter((f) => f.node === n.id && f.severity !== "info");
      expect(COPY[n.id].found, n.id).toHaveLength(Math.max(1, findings.length));
    }
  });

  it("ranks the toy proof as pwb does", () => {
    expect(RANKED.map((n) => [n.label, n.rank.score])).toEqual([
      ["Theorem 5", 83],
      ["Corollary 6", 40],
      ["Lemma 4", 35],
      ["Lemma 1", 24],
      ["Lemma 2", 24],
      ["Fact 3", 14],
    ]);
  });

  it("gives the Beal pilot's figures as its proof graph has them", () => {
    const { linked, steps } = PILOTS[0];
    expect(paperLinks(parseGraph(read("../public/data/beal.json")))).toEqual({ linked, steps });
  });

  it("quotes the sample ledger", () => {
    ENTRIES.forEach((e, i) => {
      const entry = read(`../../examples/ledger/ledger/2026/12/17/0000000${i + 1}.json`);
      expect(e).toMatchObject({
        note: entry.review.note,
        who: entry.review.reviewer.name,
        prev: entry.prev_hash.slice(0, 8),
        hash: entry.entry_hash.slice(0, 8),
      });
    });
  });
});
