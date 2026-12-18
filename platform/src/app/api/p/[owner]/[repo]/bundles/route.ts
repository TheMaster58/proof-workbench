import { type NextRequest } from "next/server";
import { audit } from "@/lib/audit";
import { BundleError, readBundle, saveBundle } from "@/lib/bundles";
import { verifyRunToken, type RunClaims } from "@/lib/oidc";
import { normalizeOrcid } from "@/lib/orcid";
import { confirmClaim, getProject, mayUpload } from "@/lib/projects";
import { allow, LIMITS } from "@/lib/ratelimit";

const json = (status: number, body: object) => Response.json(body, { status });

/**
 * Upload from CI. Authorization is a GitHub Actions OIDC token for this site, which says which
 * repository and commit the run is for. Uploads come from the project's own repository (the bundle
 * must then be for the run's commit) or from the builder repository the project names. Body: the
 * gzipped proofgraph.json. The first upload also names the ORCID iD that asked for the project
 * (header X-PWB-Orcid).
 */
export async function POST(req: NextRequest, ctx: RouteContext<"/api/p/[owner]/[repo]/bundles">) {
  const { owner, repo } = await ctx.params;
  const path = `${owner}/${repo}`;
  const token = req.headers.get("authorization")?.match(/^Bearer (.+)$/)?.[1];
  if (!token) return json(401, { error: "Send a GitHub Actions OIDC token as Authorization: Bearer <token>" });
  let run: RunClaims;
  try {
    run = await verifyRunToken(token);
  } catch (e) {
    return json(401, { error: `The token was not accepted: ${(e as Error).message}` });
  }
  if (!(await allow(`upload:${run.repository.toLowerCase()}`, LIMITS.upload.limit, LIMITS.upload.window)))
    return json(429, { error: "Too many uploads from this repository in the last hour" });
  if (Number(req.headers.get("content-length") ?? 0) > 4 * 1024 * 1024) return json(413, { error: "Bundle is over 4 MB gzipped" });

  try {
    let project = await getProject(path);
    const own = run.repository.toLowerCase() === path.toLowerCase();
    if (project && !mayUpload(project, run.repository))
      return json(403, { error: `${run.repository} may not upload bundles for ${project.repo}` });
    const bundle = readBundle(new Uint8Array(await req.arrayBuffer()), project?.repo ?? path, own ? run.sha : null);

    let confirmed = false;
    if (!project) {
      const orcid = normalizeOrcid(req.headers.get("x-pwb-orcid") ?? "");
      if (!orcid)
        return json(404, { error: `No project for ${path} yet. Ask for it on the site, then set the orcid input of the upload step to your ORCID iD.` });
      project = await confirmClaim(path, orcid, run.repository);
      if (!project)
        return json(404, {
          error: `${orcid} has not asked for a project for ${path}${own ? "" : ` built by ${run.repository}`} in the last 14 days. Ask for it on the site first.`,
        });
      confirmed = true;
      await audit({ actor: `ci:${run.repository}`, action: "project.confirm", repo: project.repo, detail: orcid });
    }

    const { record, created } = await saveBundle(
      project.repo,
      bundle.commit,
      { ...run, builtBy: own ? undefined : run.repository },
      bundle.json,
      bundle.graph,
    );
    if (created) await audit({ actor: `ci:${run.repository}`, action: "bundle.upload", repo: project.repo, detail: record.commit });
    const base = process.env.APP_URL ?? req.nextUrl.origin;
    return json(created ? 201 : 200, {
      project: project.repo,
      confirmed,
      created,
      commit: record.commit,
      sha256: record.sha256,
      url: `${base}/p/${project.repo}/b/${record.commit}`,
    });
  } catch (e) {
    if (e instanceof BundleError) return json(e.status, { error: e.message });
    throw e;
  }
}
