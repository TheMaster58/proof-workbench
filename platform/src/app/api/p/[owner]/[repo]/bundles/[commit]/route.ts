import { type NextRequest } from "next/server";
import { bundleContent, findBundle } from "@/lib/bundles";
import { access, getProject } from "@/lib/projects";
import { currentUser, isSiteAdmin } from "@/lib/session";

/** The bundle's proofgraph.json, for the viewer. Private projects: members only. */
export async function GET(_req: NextRequest, ctx: RouteContext<"/api/p/[owner]/[repo]/bundles/[commit]">) {
  const { owner, repo, commit } = await ctx.params;
  const project = await getProject(`${owner}/${repo}`);
  const user = await currentUser();
  if (!project || !(await access(project, user?.orcid, isSiteAdmin(user?.orcid))).view)
    return new Response("Not found", { status: 404 });
  const record = await findBundle(project.repo, commit);
  const body = record && (await bundleContent(project.repo, commit));
  if (!record || !body) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(body), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ETag: `"${record.sha256}"`,
      "Cache-Control": project.visibility === "public" ? "public, max-age=300, immutable" : "private, no-store",
    },
  });
}
