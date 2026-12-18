import Link from "next/link";
import { notFound } from "next/navigation";
import { Notice, type SearchParams } from "@/components/Notice";
import { OrcidId } from "@/components/Orcid";
import { bundleRecords, KEEP_CONTENT } from "@/lib/bundles";
import { access, getProject, members, ROLE_LABEL, ROLES } from "@/lib/projects";
import { currentUser, isSiteAdmin } from "@/lib/session";
import { short, siteUrl, when, workflowYaml } from "@/lib/site";

type Params = Promise<{ owner: string; repo: string }>;

export async function generateMetadata({ params }: { params: Params }) {
  const { owner, repo } = await params;
  return { title: `${owner}/${repo}` };
}

export default async function ProjectPage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const { owner, repo } = await params;
  const project = await getProject(`${owner}/${repo}`);
  const user = await currentUser();
  const admin = isSiteAdmin(user?.orcid);
  if (!project) notFound();
  const can = await access(project, user?.orcid, admin);
  if (!can.view) notFound();
  const [bundles, team, site] = await Promise.all([bundleRecords(project.repo), members(project.repo), siteUrl()]);
  const sp = await searchParams;

  return (
    <div className="page">
      <Notice params={sp} />
      <p className="crumbs">
        <a href={`https://github.com/${project.repo}`}>{project.repo}</a> ·{" "}
        {project.visibility === "public" ? "Public" : "Private"}
        {can.role && <> · You are {ROLE_LABEL[can.role].toLowerCase()}</>}
      </p>
      {project.builder && (
        <p className="notice built">
          Built by <a href={`https://github.com/${project.builder}`}>{project.builder}</a>, not by {project.repo}&apos;s own CI.
          The bundles are built from {project.repo}&apos;s code at the commits shown.
        </p>
      )}
      <h1>{project.title}</h1>

      <section aria-labelledby="bundles-h">
        <h2 id="bundles-h">Versions</h2>
        {bundles.length === 0 ? (
          <p className="muted">No bundle uploaded yet.</p>
        ) : (
          <table className="versions">
            <thead>
              <tr>
                <th scope="col">Commit</th>
                <th scope="col">Steps</th>
                <th scope="col">Findings</th>
                <th scope="col">Uploaded</th>
                <th scope="col">
                  <span className="visually-hidden">Open</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {bundles.map((b, i) => (
                <tr key={b.commit}>
                  <td>
                    <a href={`https://github.com/${project.repo}/commit/${b.commit}`}>
                      <code>{short(b.commit)}</code>
                    </a>
                    {i === 0 && <span className="tag">Latest</span>}
                  </td>
                  <td>{b.summary.steps.toLocaleString()}</td>
                  <td>
                    {b.summary.errors.toLocaleString()} {b.summary.errors === 1 ? "error" : "errors"},{" "}
                    {b.summary.warnings.toLocaleString()} {b.summary.warnings === 1 ? "warning" : "warnings"}
                  </td>
                  <td>{when(b.uploadedAt)}</td>
                  <td>
                    {b.kept ? (
                      <Link href={`/p/${project.repo}/b/${b.commit}`}>Review</Link>
                    ) : (
                      <span className="muted" title={`Only the newest ${KEEP_CONTENT} versions are kept in full`}>
                        Record only
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section aria-labelledby="members-h" id="members">
        <h2 id="members-h">People</h2>
        <ul className="rows">
          {Object.entries(team).map(([id, m]) => (
            <li key={id}>
              <span className="row-title">{m.name}</span>
              <span className="muted">
                {ROLE_LABEL[m.role]} · <OrcidId id={id} />
              </span>
              {can.manage && (
                <form action={`/api/p/${project.repo}/members`} method="post" className="inline">
                  <input type="hidden" name="orcid" value={id} />
                  <input type="hidden" name="action" value="remove" />
                  <button className="link">Remove {m.name}</button>
                </form>
              )}
            </li>
          ))}
        </ul>
        {can.manage && (
          <form className="panel" action={`/api/p/${project.repo}/members`} method="post">
            <h3>Add someone, or change a role</h3>
            <label>
              ORCID iD
              <input name="orcid" required autoComplete="off" placeholder="0000-0000-0000-0000" />
            </label>
            <label>
              Name
              <input name="name" autoComplete="off" maxLength={120} />
            </label>
            <label>
              Role
              <select name="role" defaultValue="reviewer">
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABEL[r]}
                  </option>
                ))}
              </select>
            </label>
            <p className="muted">Reviewers can sign off on steps. Observers can read a private project. Owners manage people.</p>
            <button>Save</button>
          </form>
        )}
      </section>

      {can.manage && project.visibility === "private" && (
        <section aria-labelledby="vis-h" id="visibility">
          <h2 id="vis-h">Make it public</h2>
          <form className="panel" action={`/api/p/${project.repo}/release`} method="post">
            <p>
              Anyone will be able to read this proof and its sign-offs. A public project cannot be made private again.
            </p>
            <label>
              Type <code>{project.repo}</code> to confirm
              <input name="confirm" required autoComplete="off" spellCheck={false} />
            </label>
            <button className="danger">Make public</button>
          </form>
        </section>
      )}

      {can.manage && (
        <section aria-labelledby="setup-h">
          <h2 id="setup-h">Upload from CI</h2>
          <p>
            Each push to main builds the proof and uploads a new version. The workflow
            {project.builder ? <>, in {project.builder}:</> : ":"}
          </p>
          <pre>
            <code>{workflowYaml(site, project.owner, project.builder ? project.repo : undefined)}</code>
          </pre>
        </section>
      )}
    </div>
  );
}
