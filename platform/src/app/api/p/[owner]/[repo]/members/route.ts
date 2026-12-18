import { type NextRequest } from "next/server";
import { audit } from "@/lib/audit";
import { guardProjectPost } from "@/lib/guard";
import { back } from "@/lib/http";
import { normalizeOrcid } from "@/lib/orcid";
import { members, removeMember, ROLES, setMember, type Role } from "@/lib/projects";
import { userName } from "@/lib/users";

/** Owners add, change or remove members. A project always keeps at least one owner. */
export async function POST(req: NextRequest, ctx: RouteContext<"/api/p/[owner]/[repo]/members">) {
  const { owner, repo } = await ctx.params;
  const g = await guardProjectPost(req, owner, repo);
  if (!g.ok) return g.response;
  const page = `/p/${g.project.repo}#members`;
  if (!g.access.manage) return back(req, page, "Only the project's owners can change its members.", "error");
  const form = await req.formData();
  const orcid = normalizeOrcid(String(form.get("orcid") ?? ""));
  if (!orcid) return back(req, page, "That is not a valid ORCID iD.", "error");
  const current = await members(g.project.repo);
  const owners = Object.entries(current).filter(([, m]) => m.role === "owner").map(([id]) => id);
  const action = String(form.get("action") ?? "set");

  if (action === "remove") {
    if (!current[orcid]) return back(req, page);
    if (owners.length === 1 && owners[0] === orcid) return back(req, page, "Add another owner before removing the last one.", "error");
    await removeMember(g.project.repo, orcid);
    await audit({ actor: g.user.orcid, action: "member.remove", repo: g.project.repo, detail: orcid });
    return back(req, page, `Removed ${current[orcid].name}.`);
  }

  const role = String(form.get("role") ?? "") as Role;
  if (!ROLES.includes(role)) return back(req, page, "Pick a role.", "error");
  if (current[orcid]?.role === "owner" && role !== "owner" && owners.length === 1)
    return back(req, page, "Add another owner before changing the last one's role.", "error");
  const name = String(form.get("name") ?? "").trim().slice(0, 120) || current[orcid]?.name || (await userName(orcid)) || orcid;
  await setMember(g.project.repo, orcid, {
    role,
    name,
    addedBy: current[orcid]?.addedBy ?? g.user.orcid,
    addedAt: current[orcid]?.addedAt ?? new Date().toISOString(),
  });
  await audit({ actor: g.user.orcid, action: current[orcid] ? "member.role" : "member.add", repo: g.project.repo, detail: `${orcid} ${role}` });
  return back(req, page, current[orcid] ? `${name} is now ${role}.` : `Added ${name} as ${role}.`);
}
