import { type NextRequest } from "next/server";
import { audit } from "@/lib/audit";
import { back, clientKey, sameOrigin } from "@/lib/http";
import { addClaim, normalizeRepo, type Visibility } from "@/lib/projects";
import { allow, LIMITS } from "@/lib/ratelimit";
import { currentUser } from "@/lib/session";

/** Asks for a project for a repository. It appears once that repository's CI uploads a bundle naming this iD. */
export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return new Response("Forbidden", { status: 403 });
  const user = await currentUser();
  if (!user) return back(req, "/signin?next=/me", "Sign in first.", "error");
  if (!(await allow(`write:${user.orcid}:${clientKey(req)}`, LIMITS.write.limit, LIMITS.write.window)))
    return back(req, "/me", "Too many changes in a short time. Try again in a few minutes.", "error");
  const form = await req.formData();
  const repo = normalizeRepo(String(form.get("repo") ?? ""));
  if (!repo) return back(req, "/me#new", "Give the repository as owner/name, for example openai/math.", "error");
  const visibility: Visibility = form.get("visibility") === "private" ? "private" : "public";
  const title = String(form.get("title") ?? "").trim().slice(0, 200);
  const builderInput = String(form.get("builder") ?? "").trim();
  const builder = builderInput ? normalizeRepo(builderInput) : null;
  if (builderInput && !builder) return back(req, "/me#new", "Give the builder repository as owner/name.", "error");
  const r = await addClaim(repo, {
    orcid: user.orcid,
    name: user.name,
    title,
    visibility,
    ...(builder && builder.toLowerCase() !== repo.toLowerCase() ? { builder } : {}),
  });
  if (r === "exists") return back(req, `/p/${repo}`, `${repo} already has a project here. Ask its owner to add you.`, "error");
  await audit({ actor: user.orcid, action: "claim", repo, detail: visibility });
  return back(req, `/me#claim-${repo}`, `Asked for ${repo}. Add the upload step to its workflow to confirm it.`);
}
