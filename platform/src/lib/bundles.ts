/**
 * Bundles (proofgraph.json) uploaded by a repository's CI. Each is tied to one commit and never
 * changes: a second upload for the same commit must be byte-identical. The newest few are kept in
 * full (gzipped); older ones keep their record (commit, hash, summary) so history stays visible.
 */
import { createHash } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";
import { store } from "./store";

export const MAX_GZIP_BYTES = 4 * 1024 * 1024; // under Vercel's 4.5 MB request limit
export const MAX_JSON_BYTES = 64 * 1024 * 1024;
export const KEEP_CONTENT = 10;
const KEEP_RECORDS = 500;

export interface BundleSummary {
  title: string;
  steps: number;
  errors: number;
  warnings: number;
  status: Record<string, number>;
}

export interface BundleRecord {
  commit: string;
  sha256: string; // of the uncompressed JSON
  bytes: number;
  uploadedAt: string;
  ref: string;
  runId: string;
  workflowRef: string;
  /** Set when another repository's CI built it: that repository and its commit. */
  builtBy?: { repo: string; sha: string };
  summary: BundleSummary;
  kept: boolean; // full content still stored
}

export class BundleError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}

const k = (repo: string) => repo.toLowerCase();
const recordsKey = (repo: string) => `bundles:${k(repo)}`;
const contentKey = (repo: string, commit: string) => `bundle:${k(repo)}:${commit}`;

export function sha256(data: Uint8Array | string): string {
  return createHash("sha256").update(data).digest("hex");
}

interface Graph {
  format?: string;
  version?: number;
  source?: { repo?: string; commit?: string };
  paper?: { title?: string };
  nodes?: { status?: string }[];
  findings?: { severity?: string }[];
}

/**
 * Checks the upload is a proof graph built from this repository, and (when the repository's own CI
 * sent it) at the commit the run is for. Returns the commit the bundle is for.
 */
export function readBundle(gz: Uint8Array, repo: string, commit: string | null): { json: Buffer; graph: Graph; commit: string } {
  if (gz.byteLength > MAX_GZIP_BYTES) throw new BundleError(`Bundle is over ${MAX_GZIP_BYTES / 1024 / 1024} MB gzipped`, 413);
  let json: Buffer;
  try {
    json = gunzipSync(gz, { maxOutputLength: MAX_JSON_BYTES });
  } catch {
    throw new BundleError("Send the bundle gzipped (Content-Type: application/gzip)");
  }
  let graph: Graph;
  try {
    graph = JSON.parse(json.toString("utf8")) as Graph;
  } catch {
    throw new BundleError("The bundle is not valid JSON");
  }
  if (graph.format !== "pwb-proofgraph" || graph.version !== 1) throw new BundleError("This is not a proofgraph.json (format pwb-proofgraph, version 1)");
  if (!Array.isArray(graph.nodes) || !Array.isArray(graph.findings)) throw new BundleError("The bundle has no nodes or findings");
  const src = graph.source ?? {};
  if ((src.repo ?? "").toLowerCase() !== repo.toLowerCase())
    throw new BundleError(`The bundle says it was built from ${src.repo ?? "no repository"}, but this run is in ${repo}`);
  if (!src.commit || !/^[0-9a-f]{7,64}$/i.test(src.commit)) throw new BundleError("The bundle does not name the commit it was built from");
  if (commit !== null && src.commit !== commit) throw new BundleError(`The bundle is for commit ${src.commit}, but this run is at ${commit}`);
  return { json, graph, commit: src.commit };
}

export function summarize(g: Graph): BundleSummary {
  const status: Record<string, number> = {};
  for (const n of g.nodes ?? []) status[n.status ?? "unknown"] = (status[n.status ?? "unknown"] ?? 0) + 1;
  const sev = (s: string) => (g.findings ?? []).filter((f) => f.severity === s).length;
  return { title: g.paper?.title ?? "", steps: g.nodes?.length ?? 0, errors: sev("error"), warnings: sev("warning"), status };
}

export async function bundleRecords(repo: string, n = 50): Promise<BundleRecord[]> {
  return store().lrange<BundleRecord>(recordsKey(repo), 0, n - 1);
}

export async function findBundle(repo: string, commit: string): Promise<BundleRecord | null> {
  return (await bundleRecords(repo, KEEP_RECORDS)).find((b) => b.commit === commit) ?? null;
}

/** The uncompressed JSON, if still kept. */
export async function bundleContent(repo: string, commit: string): Promise<Buffer | null> {
  const b64 = await store().get<string>(contentKey(repo, commit));
  return b64 ? gunzipSync(Buffer.from(b64, "base64"), { maxOutputLength: MAX_JSON_BYTES }) : null;
}

export async function saveBundle(
  repo: string,
  commit: string,
  run: { sha: string; ref: string; runId: string; workflowRef: string; builtBy?: string },
  json: Buffer,
  graph: Graph,
): Promise<{ record: BundleRecord; created: boolean }> {
  const digest = sha256(json);
  const existing = await findBundle(repo, commit);
  if (existing) {
    if (existing.sha256 !== digest)
      throw new BundleError(`A different bundle for commit ${commit.slice(0, 7)} is already stored; bundles never change once uploaded`, 409);
    return { record: existing, created: false };
  }
  const record: BundleRecord = {
    commit,
    sha256: digest,
    bytes: json.byteLength,
    uploadedAt: new Date().toISOString(),
    ref: run.ref,
    runId: run.runId,
    workflowRef: run.workflowRef,
    ...(run.builtBy ? { builtBy: { repo: run.builtBy, sha: run.sha } } : {}),
    summary: summarize(graph),
    kept: true,
  };
  await store().set(contentKey(repo, commit), gzipSync(json, { level: 9 }).toString("base64"));
  await store().lpush(recordsKey(repo), record);
  // Drop the full content of older bundles; keep their records.
  const all = await store().lrange<BundleRecord>(recordsKey(repo), 0, KEEP_RECORDS);
  const stale = all.slice(KEEP_CONTENT).filter((b) => b.kept);
  if (stale.length || all.length > KEEP_RECORDS) {
    for (const b of stale) await store().del(contentKey(repo, b.commit));
    const kept = all.slice(0, KEEP_RECORDS).map((b, i) => ({ ...b, kept: i < KEEP_CONTENT && b.kept }));
    await store().del(recordsKey(repo));
    for (const b of [...kept].reverse()) await store().lpush(recordsKey(repo), b);
  }
  return { record, created: true };
}
