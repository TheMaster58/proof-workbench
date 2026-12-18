import { gzipSync } from "node:zlib";
import { exportJWK, generateKeyPair, SignJWT, createLocalJWKSet } from "jose";
import { beforeEach, describe, expect, it } from "vitest";
import { MemoryStore, useStore } from "./store";
import { isOrcid, normalizeOrcid } from "./orcid";
import { access, addClaim, claimsFor, confirmClaim, getProject, mayUpload, normalizeRepo, release, removeMember, setMember } from "./projects";
import { BundleError, bundleContent, bundleRecords, KEEP_CONTENT, readBundle, saveBundle } from "./bundles";
import { verifyRunToken, GITHUB_ISSUER } from "./oidc";
import { allow } from "./ratelimit";

const ME = "0000-0002-1825-0097"; // ORCID's documented example iD
const YOU = "0000-0001-5109-3700";

beforeEach(() => useStore(new MemoryStore()));

describe("ORCID iDs", () => {
  it("checks the check digit", () => {
    expect(isOrcid(ME)).toBe(true);
    expect(isOrcid("0000-0002-1694-233X")).toBe(true);
    expect(isOrcid("0000-0002-1825-0098")).toBe(false);
    expect(normalizeOrcid(" https://orcid.org/0000-0002-1825-0097 ")).toBe(ME);
    expect(normalizeOrcid("0000-0002-1694-233x")).toBe("0000-0002-1694-233X");
    expect(normalizeOrcid("not an id")).toBeNull();
  });
});

describe("repositories", () => {
  it("accepts owner/name and GitHub URLs only", () => {
    expect(normalizeRepo("https://github.com/openai/math.git")).toBe("openai/math");
    expect(normalizeRepo("openai/math/")).toBe("openai/math");
    expect(normalizeRepo("openai")).toBeNull();
    expect(normalizeRepo("a/../b")).toBeNull();
    expect(normalizeRepo("evil.com/x")).toBeNull();
  });
});

describe("projects", () => {
  it("exist only after the repository's CI confirms a claim", async () => {
    expect(await addClaim("Acme/Proof", { orcid: ME, name: "Me", title: "T", visibility: "private" })).toBe("claimed");
    expect(await getProject("acme/proof")).toBeNull();
    expect((await claimsFor(ME)).map((c) => c.repo)).toEqual(["Acme/Proof"]);
    expect(await confirmClaim("Acme/Proof", YOU)).toBeNull(); // not this iD's claim
    const p = await confirmClaim("Acme/Proof", ME);
    expect(p).toMatchObject({ repo: "Acme/Proof", owner: ME, visibility: "private" });
    expect(await claimsFor(ME)).toEqual([]);
    expect(await addClaim("acme/proof", { orcid: YOU, name: "You", title: "", visibility: "public" })).toBe("exists");
  });

  it("can be built by another repository the claim names", async () => {
    await addClaim("openai/math", { orcid: ME, name: "Me", title: "Beal", visibility: "public", builder: "me/pilots" });
    expect(await confirmClaim("openai/math", ME, "someone/else")).toBeNull();
    const p = (await confirmClaim("openai/math", ME, "Me/Pilots"))!;
    expect(p.builder).toBe("me/pilots");
    expect(mayUpload(p, "openai/math")).toBe("own");
    expect(mayUpload(p, "me/pilots")).toBe("builder");
    expect(mayUpload(p, "someone/else")).toBeNull();
  });

  it("decides who may see, review and manage", async () => {
    await addClaim("acme/proof", { orcid: ME, name: "Me", title: "T", visibility: "private" });
    const p = (await confirmClaim("acme/proof", ME))!;
    expect(await access(p, undefined, false)).toMatchObject({ view: false, review: false, manage: false });
    expect(await access(p, ME, false)).toMatchObject({ view: true, review: true, manage: true, role: "owner" });
    await setMember(p.repo, YOU, { role: "observer", name: "You", addedBy: ME, addedAt: "" });
    expect(await access(p, YOU, false)).toMatchObject({ view: true, review: false, manage: false });
    expect(await access(p, "0000-0003-1415-9269", true)).toMatchObject({ view: true, review: false, manage: true });
    await removeMember(p.repo, YOU);
    expect((await access(p, YOU, false)).view).toBe(false);
    const pub = await release(p);
    expect(pub.visibility).toBe("public");
    expect(pub.releasedAt).toBeTruthy();
    expect((await access(pub, undefined, false)).view).toBe(true);
  });
});

const graph = (commit: string, extra: object = {}) => ({
  format: "pwb-proofgraph",
  version: 1,
  main: "a",
  source: { repo: "acme/proof", commit },
  paper: { title: "A proof" },
  nodes: [{ id: "a", status: "lean-checked" }, { id: "b", status: "not-formalized" }],
  findings: [{ severity: "error" }, { severity: "warning" }, { severity: "warning" }],
  ...extra,
});
const gz = (o: object) => new Uint8Array(gzipSync(JSON.stringify(o)));
const run = (sha: string) => ({ sha, ref: "refs/heads/main", runId: "1", workflowRef: "acme/proof/.github/workflows/pwb.yml@refs/heads/main" });

describe("bundles", () => {
  it("must be a gzipped proof graph from this repository at this commit", () => {
    expect(() => readBundle(new TextEncoder().encode("{}"), "acme/proof", "c1abcde")).toThrow(/gzipped/);
    expect(() => readBundle(gz({ format: "x" }), "acme/proof", "c1abcde")).toThrow(/not a proofgraph/);
    expect(() => readBundle(gz(graph("c1abcde")), "other/repo", "c1abcde")).toThrow(/built from acme\/proof/);
    expect(() => readBundle(gz(graph("c2abcde")), "acme/proof", "c1abcde")).toThrow(/for commit c2abcde/);
    expect(readBundle(gz(graph("c1abcde")), "ACME/proof", "c1abcde").graph.paper?.title).toBe("A proof");
    // From a builder repository: any commit of the proof's repository, named by the bundle.
    expect(readBundle(gz(graph("c2abcde")), "acme/proof", null).commit).toBe("c2abcde");
  });

  it("never change once stored, and summarize what they hold", async () => {
    const { json, graph: g } = readBundle(gz(graph("c1abcde")), "acme/proof", "c1abcde");
    const first = await saveBundle("acme/proof", "c1abcde", run("c1abcde"), json, g);
    expect(first.created).toBe(true);
    expect(first.record.summary).toEqual({ title: "A proof", steps: 2, errors: 1, warnings: 2, status: { "lean-checked": 1, "not-formalized": 1 } });
    expect((await saveBundle("acme/proof", "c1abcde", run("c1abcde"), json, g)).created).toBe(false);
    const changed = readBundle(gz(graph("c1abcde", { main: "b" })), "acme/proof", "c1abcde");
    await expect(saveBundle("acme/proof", "c1abcde", run("c1abcde"), changed.json, changed.graph)).rejects.toThrow(BundleError);
    expect(JSON.parse((await bundleContent("acme/proof", "c1abcde"))!.toString()).main).toBe("a");
  });

  it("keep the newest in full and the rest as records", async () => {
    for (let i = 0; i < KEEP_CONTENT + 3; i++) {
      const { json, graph: g } = readBundle(gz(graph(`c${i.toString(16).padStart(7, "0")}`)), "acme/proof", `c${i.toString(16).padStart(7, "0")}`);
      await saveBundle("acme/proof", `c${i.toString(16).padStart(7, "0")}`, run(`c${i.toString(16).padStart(7, "0")}`), json, g);
    }
    const recs = await bundleRecords("acme/proof", 100);
    expect(recs).toHaveLength(KEEP_CONTENT + 3);
    expect(recs[0].commit).toBe(`c${(KEEP_CONTENT + 2).toString(16).padStart(7, "0")}`);
    expect(recs.filter((r) => r.kept)).toHaveLength(KEEP_CONTENT);
    expect(await bundleContent("acme/proof", "c0000000")).toBeNull();
    expect(await bundleContent("acme/proof", `c${(KEEP_CONTENT + 2).toString(16).padStart(7, "0")}`)).not.toBeNull();
  });
});

describe("GitHub OIDC tokens", async () => {
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const jwks = createLocalJWKSet({ keys: [{ ...(await exportJWK(publicKey)), kid: "k1", alg: "RS256" }] });
  const claims = { repository: "acme/proof", repository_id: "42", sha: "c1", ref: "refs/heads/main", run_id: "7", workflow_ref: "acme/proof/.github/workflows/x.yml@refs/heads/main", actor: "someone" };
  const sign = (aud: string, iss = GITHUB_ISSUER, key = privateKey) =>
    new SignJWT(claims).setProtectedHeader({ alg: "RS256", kid: "k1" }).setIssuer(iss).setAudience(aud).setIssuedAt().setExpirationTime("5m").sign(key);

  it("are accepted for this site's audience and give the repository and commit", async () => {
    process.env.PWB_OIDC_AUDIENCE = "https://example.test";
    expect(await verifyRunToken(await sign("https://example.test"), jwks)).toMatchObject({ repository: "acme/proof", sha: "c1", runId: "7" });
  });

  it("are refused for another audience, issuer or key", async () => {
    process.env.PWB_OIDC_AUDIENCE = "https://example.test";
    await expect(verifyRunToken(await sign("https://other.test"), jwks)).rejects.toThrow();
    await expect(verifyRunToken(await sign("https://example.test", "https://evil.test"), jwks)).rejects.toThrow();
    const other = await generateKeyPair("RS256");
    await expect(verifyRunToken(await sign("https://example.test", GITHUB_ISSUER, other.privateKey), jwks)).rejects.toThrow();
  });
});

describe("rate limits", () => {
  it("count within a window", async () => {
    for (let i = 0; i < 3; i++) expect(await allow("t", 3, 60)).toBe(true);
    expect(await allow("t", 3, 60)).toBe(false);
  });
});
