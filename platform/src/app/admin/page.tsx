import Link from "next/link";
import { notFound } from "next/navigation";
import { recentAudit } from "@/lib/audit";
import { allProjects } from "@/lib/projects";
import { currentUser, isSiteAdmin } from "@/lib/session";
import { when } from "@/lib/site";

export const metadata = { title: "Site admin" };

export default async function Admin() {
  const user = await currentUser();
  if (!isSiteAdmin(user?.orcid)) notFound();
  const [projects, log] = await Promise.all([allProjects(), recentAudit()]);
  return (
    <div className="page">
      <h1>Site admin</h1>
      <section aria-labelledby="all-h">
        <h2 id="all-h">All projects</h2>
        <ul className="rows">
          {projects.map((p) => (
            <li key={p.repo}>
              <Link href={`/p/${p.repo}`} className="row-title">
                {p.title}
              </Link>
              <span className="muted">
                {p.repo} · {p.visibility === "public" ? "Public" : "Private"} · owner {p.owner}
              </span>
            </li>
          ))}
        </ul>
      </section>
      <section aria-labelledby="audit-h">
        <h2 id="audit-h">Recent actions</h2>
        <table className="versions">
          <thead>
            <tr>
              <th scope="col">When</th>
              <th scope="col">Who</th>
              <th scope="col">What</th>
              <th scope="col">Project</th>
              <th scope="col">Detail</th>
            </tr>
          </thead>
          <tbody>
            {log.map((e, i) => (
              <tr key={i}>
                <td>{when(e.at)}</td>
                <td>{e.actor}</td>
                <td>{e.action}</td>
                <td>{e.repo ?? ""}</td>
                <td>{e.detail ?? ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
