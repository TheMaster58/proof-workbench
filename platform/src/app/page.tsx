import Link from "next/link";
import { Notice, type SearchParams } from "@/components/Notice";
import { bundleRecords } from "@/lib/bundles";
import { publicProjects } from "@/lib/projects";
import { currentUser } from "@/lib/session";
import { short, when } from "@/lib/site";

export default async function Home({ searchParams }: { searchParams: SearchParams }) {
  const [user, projects] = await Promise.all([currentUser(), publicProjects()]);
  const latest = await Promise.all(projects.map(async (p) => ({ p, b: (await bundleRecords(p.repo, 1))[0] })));
  return (
    <div className="page">
      <Notice params={await searchParams} />
      <section className="intro">
        <h1>Check AI-generated proofs, one step at a time</h1>
        <p>
          Each proof here is built by its own repository&apos;s CI: the Lean code, the paper it formalizes, and the links
          between them. Reviewers sign in with ORCID, read the paper next to the Lean source, and the steps that most need a
          person come first. Nothing on this site is judged by AI.
        </p>
        {!user && (
          <p>
            <Link className="button" href="/signin">
              Sign in with ORCID
            </Link>
          </p>
        )}
      </section>

      <section aria-labelledby="public-h">
        <h2 id="public-h">Public proofs</h2>
        {latest.length === 0 ? (
          <p className="muted">
            None yet. The <Link href="/viewer/index.html">viewer</Link> has the Beal pilot to try.
          </p>
        ) : (
          <ul className="rows">
            {latest.map(({ p, b }) => (
              <li key={p.repo}>
                <Link href={`/p/${p.repo}`} className="row-title">
                  {p.title}
                </Link>
                <span className="muted">
                  {p.repo}
                  {b && (
                    <>
                      {" "}
                      at {short(b.commit)}, {b.summary.steps.toLocaleString()} steps, uploaded {when(b.uploadedAt)}
                    </>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
