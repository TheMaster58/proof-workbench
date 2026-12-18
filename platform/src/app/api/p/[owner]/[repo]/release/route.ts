import { type NextRequest } from "next/server";
import { audit } from "@/lib/audit";
import { guardProjectPost } from "@/lib/guard";
import { back } from "@/lib/http";
import { release } from "@/lib/projects";

/** Makes a private project public. This cannot be undone. */
export async function POST(req: NextRequest, ctx: RouteContext<"/api/p/[owner]/[repo]/release">) {
  const { owner, repo } = await ctx.params;
  const g = await guardProjectPost(req, owner, repo);
  if (!g.ok) return g.response;
  const page = `/p/${g.project.repo}`;
  if (!g.access.manage) return back(req, page, "Only the project's owners can make it public.", "error");
  const form = await req.formData();
  if (form.get("confirm") !== g.project.repo) return back(req, `${page}#visibility`, `Type ${g.project.repo} to confirm.`, "error");
  if (g.project.visibility === "public") return back(req, page);
  await release(g.project);
  await audit({ actor: g.user.orcid, action: "release", repo: g.project.repo });
  return back(req, page, "The project is now public.");
}
