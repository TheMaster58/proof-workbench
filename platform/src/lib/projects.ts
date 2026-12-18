/**
 * Projects, members and roles. A project is one GitHub repository. It exists once the repository's
 * own CI has uploaded a bundle naming the ORCID iD of the person who asked for it (a claim), so only
 * someone who can change the repository's workflows can attach it to their account.
 */
import { store } from "./store";

export type Visibility = "public" | "private";
export type Role = "owner" | "reviewer" | "observer";
export const ROLES: Role[] = ["owner", "reviewer", "observer"];
export const ROLE_LABEL: Record<Role, string> = { owner: "Owner", reviewer: "Reviewer", observer: "Observer" };

export interface Project {
  repo: string; // as GitHub spells it, e.g. "openai/math"
  title: string;
  visibility: Visibility;
  owner: string; // ORCID iD of the person who claimed it
  createdAt: string;
  releasedAt?: string; // when a private project was made public
  /** Another repository whose CI builds this proof (for proofs whose authors do not run the tool). */
  builder?: string;
}

export interface Member {
  role: Role;
  name: string;
  addedBy: string;
  addedAt: string;
}

export interface Claim {
  orcid: string;
  name: string;
  title: string;
  visibility: Visibility;
  builder?: string;
  createdAt: string;
}

const REPO = /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/;
export const CLAIM_DAYS = 14;

export function normalizeRepo(input: string): string | null {
  const repo = input
    .trim()
    .replace(/^https?:\/\/github\.com\//i, "")
    .replace(/\.git$/i, "")
    .replace(/\/+$/, "");
  return REPO.test(repo) && !repo.includes("..") ? repo : null;
}

const k = (repo: string) => repo.toLowerCase();
const keys = {
  project: (repo: string) => `project:${k(repo)}`,
  members: (repo: string) => `members:${k(repo)}`,
  claims: (repo: string) => `claims:${k(repo)}`,
  userProjects: (orcid: string) => `user:${orcid}:projects`,
  userClaims: (orcid: string) => `user:${orcid}:claims`,
  all: "projects:all",
  public: "projects:public",
};
export { keys as projectKeys };

const now = () => new Date().toISOString();

export async function getProject(repo: string): Promise<Project | null> {
  return store().get<Project>(keys.project(repo));
}

export async function members(repo: string): Promise<Record<string, Member>> {
  return store().hgetall<Member>(keys.members(repo));
}

export async function roleOf(repo: string, orcid: string | undefined): Promise<Role | null> {
  if (!orcid) return null;
  return (await store().hget<Member>(keys.members(repo), orcid))?.role ?? null;
}

export interface Access {
  view: boolean;
  review: boolean;
  manage: boolean;
  role: Role | null;
}

/** What a signed-in user (or nobody) may do on a project. Site admins may view and manage, not review. */
export async function access(p: Project, orcid: string | undefined, siteAdmin: boolean): Promise<Access> {
  const role = await roleOf(p.repo, orcid);
  return {
    role,
    view: p.visibility === "public" || role !== null || siteAdmin,
    review: role === "owner" || role === "reviewer",
    manage: role === "owner" || siteAdmin,
  };
}

/** Asks for a project: the repository's CI confirms it by uploading a bundle that names this iD. */
export async function addClaim(repo: string, c: Omit<Claim, "createdAt">): Promise<"claimed" | "exists"> {
  if (await getProject(repo)) return "exists";
  await store().hset(keys.claims(repo), c.orcid, { ...c, createdAt: now() });
  await store().sadd(keys.userClaims(c.orcid), repo);
  return "claimed";
}

export async function claimsFor(orcid: string): Promise<(Claim & { repo: string })[]> {
  const repos = await store().smembers(keys.userClaims(orcid));
  const out: (Claim & { repo: string })[] = [];
  for (const repo of repos) {
    const c = await store().hget<Claim>(keys.claims(repo), orcid);
    if (c && fresh(c)) out.push({ ...c, repo });
    else await store().srem(keys.userClaims(orcid), repo);
  }
  return out;
}

const fresh = (c: Claim) => Date.now() - Date.parse(c.createdAt) < CLAIM_DAYS * 86400_000;

/**
 * Called on the first upload for a repository: turns the named iD's claim into a project. The upload
 * must come from the repository's own CI, or from the builder repository the claim names.
 */
export async function confirmClaim(repo: string, orcid: string, uploadedFrom: string = repo): Promise<Project | null> {
  const c = await store().hget<Claim>(keys.claims(repo), orcid);
  if (!c || !fresh(c)) return null;
  const from = uploadedFrom.toLowerCase();
  if (from !== repo.toLowerCase() && from !== c.builder?.toLowerCase()) return null;
  const p: Project = { repo, title: c.title || repo, visibility: c.visibility, owner: orcid, createdAt: now(), ...(c.builder ? { builder: c.builder } : {}) };
  const created = await store().set(keys.project(repo), p, { nx: true });
  if (!created) return getProject(repo);
  await store().hset(keys.members(repo), orcid, { role: "owner", name: c.name, addedBy: orcid, addedAt: now() } satisfies Member);
  await store().sadd(keys.userProjects(orcid), repo);
  await store().sadd(keys.all, repo);
  if (p.visibility === "public") await store().sadd(keys.public, repo);
  await store().del(keys.claims(repo));
  await store().srem(keys.userClaims(orcid), repo);
  return p;
}

export async function setMember(repo: string, orcid: string, m: Member) {
  await store().hset(keys.members(repo), orcid, m);
  await store().sadd(keys.userProjects(orcid), repo);
}

export async function removeMember(repo: string, orcid: string) {
  await store().hdel(keys.members(repo), orcid);
  await store().srem(keys.userProjects(orcid), repo);
}

/** Which repository's CI may upload bundles for this project. */
export function mayUpload(p: Project, uploadedFrom: string): "own" | "builder" | null {
  const from = uploadedFrom.toLowerCase();
  if (from === p.repo.toLowerCase()) return "own";
  if (p.builder && from === p.builder.toLowerCase()) return "builder";
  return null;
}

/** Private to public, once. Public projects stay public: their sign-offs are on the public record. */
export async function release(p: Project): Promise<Project> {
  if (p.visibility === "public") return p;
  const next: Project = { ...p, visibility: "public", releasedAt: now() };
  await store().set(keys.project(p.repo), next);
  await store().sadd(keys.public, p.repo);
  return next;
}

export async function projectsOf(orcid: string): Promise<Project[]> {
  const repos = await store().smembers(keys.userProjects(orcid));
  return (await Promise.all(repos.map(getProject))).filter((p): p is Project => p !== null);
}

export async function publicProjects(): Promise<Project[]> {
  const repos = await store().smembers(keys.public);
  return (await Promise.all(repos.map(getProject))).filter((p): p is Project => p !== null);
}

export async function allProjects(): Promise<Project[]> {
  const repos = await store().smembers(keys.all);
  return (await Promise.all(repos.map(getProject))).filter((p): p is Project => p !== null);
}
