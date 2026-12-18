import { type NextRequest } from "next/server";
import { back, clientKey, sameOrigin } from "./http";
import { access, getProject, type Access, type Project } from "./projects";
import { allow, LIMITS } from "./ratelimit";
import { currentUser, isSiteAdmin, type Session } from "./session";

export type Guarded =
  | { ok: true; user: Session; project: Project; access: Access; admin: boolean }
  | { ok: false; response: Response };

/** For form posts on a project: same origin, signed in, under the rate limit, project exists. */
export async function guardProjectPost(req: NextRequest, owner: string, repo: string): Promise<Guarded> {
  if (!sameOrigin(req)) return { ok: false, response: new Response("Forbidden", { status: 403 }) };
  const user = await currentUser();
  if (!user) return { ok: false, response: back(req, `/signin?next=/p/${owner}/${repo}`, "Sign in first.", "error") };
  if (!(await allow(`write:${user.orcid}:${clientKey(req)}`, LIMITS.write.limit, LIMITS.write.window)))
    return { ok: false, response: back(req, `/p/${owner}/${repo}`, "Too many changes in a short time. Try again in a few minutes.", "error") };
  const project = await getProject(`${owner}/${repo}`);
  if (!project) return { ok: false, response: new Response("Not found", { status: 404 }) };
  const admin = isSiteAdmin(user.orcid);
  return { ok: true, user, project, admin, access: await access(project, user.orcid, admin) };
}
