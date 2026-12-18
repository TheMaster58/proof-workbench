import Link from "next/link";
import { redirect } from "next/navigation";
import { Notice, type SearchParams } from "@/components/Notice";
import { OrcidId } from "@/components/Orcid";
import { CLAIM_DAYS, claimsFor, projectsOf, roleOf, ROLE_LABEL } from "@/lib/projects";
import { currentUser, isSiteAdmin } from "@/lib/session";
import { siteUrl, workflowYaml } from "@/lib/site";

export const metadata = { title: "Your profile" };

export default async function Me({ searchParams }: { searchParams: SearchParams }) {
  const user = await currentUser();
  if (!user) redirect("/signin?next=/me");
  const [projects, claims, site] = await Promise.all([projectsOf(user.orcid), claimsFor(user.orcid), siteUrl()]);
  const roles = await Promise.all(projects.map((p) => roleOf(p.repo, user.orcid)));
  return (
    <div className="page">
      <Notice params={await searchParams} />
      <h1>{user.name}</h1>
      <p>
        ORCID iD: <OrcidId id={user.orcid} />
        {isSiteAdmin(user.orcid) && (
          <>
            {" "}
            · <Link href="/admin">Site admin</Link>
          </>
        )}
      </p>

      <section aria-labelledby="projects-h">
        <h2 id="projects-h">Your projects</h2>
        {projects.length === 0 ? (
          <p className="muted">You are not a member of any project yet.</p>
        ) : (
          <ul className="rows">
            {projects.map((p, i) => (
              <li key={p.repo}>
                <Link href={`/p/${p.repo}`} className="row-title">
                  {p.title}
                </Link>
                <span className="muted">
                  {p.repo} · {roles[i] ? ROLE_LABEL[roles[i]!] : "Member"} · {p.visibility === "public" ? "Public" : "Private"}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {claims.length > 0 && (
        <section aria-labelledby="claims-h">
          <h2 id="claims-h">Waiting for the first upload</h2>
          {claims.map((c) => (
            <div className="panel" key={c.repo} id={`claim-${c.repo}`}>
              <h3>{c.repo}</h3>
              <p>
                Add this workflow to <code>.github/workflows/proof-workbench.yml</code> in {c.builder ?? c.repo}. Its first
                run uploads a bundle and creates the project with you as owner. Only someone who can change that
                repository&apos;s workflows can do this, which is how the site knows the request is genuine. The request
                lapses after {CLAIM_DAYS} days.
              </p>
              <pre>
                <code>{workflowYaml(site, user.orcid, c.builder ? c.repo : undefined)}</code>
              </pre>
            </div>
          ))}
        </section>
      )}

      <section aria-labelledby="new-h" id="new">
        <h2 id="new-h">Add a proof</h2>
        <form className="panel" action="/api/claims" method="post">
          <label>
            GitHub repository
            <input name="repo" placeholder="owner/name" required autoComplete="off" spellCheck={false} />
          </label>
          <label>
            Title
            <input name="title" placeholder="The paper's title" maxLength={200} />
          </label>
          <label>
            Built by (optional)
            <input name="builder" placeholder="owner/name" autoComplete="off" spellCheck={false} />
            <span className="hint">
              Leave empty when the proof&apos;s own repository runs the workflow. For someone else&apos;s proof, name your
              repository whose CI builds it; the project page will say so.
            </span>
          </label>
          <fieldset>
            <legend>Who can see it</legend>
            <label className="choice">
              <input type="radio" name="visibility" value="public" defaultChecked /> Public: anyone can read it and its sign-offs
            </label>
            <label className="choice">
              <input type="radio" name="visibility" value="private" /> Private: only people you add, until you make it public
            </label>
          </fieldset>
          <button>Continue</button>
        </form>
      </section>
    </div>
  );
}
