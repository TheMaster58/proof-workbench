import Link from "next/link";
import { notFound } from "next/navigation";
import { findBundle } from "@/lib/bundles";
import { access, getProject } from "@/lib/projects";
import { currentUser, isSiteAdmin } from "@/lib/session";
import { short, when } from "@/lib/site";

type Params = Promise<{ owner: string; repo: string; commit: string }>;

export async function generateMetadata({ params }: { params: Params }) {
  const { owner, repo, commit } = await params;
  return { title: `${owner}/${repo} at ${short(commit)}` };
}

export default async function BundlePage({ params }: { params: Params }) {
  const { owner, repo, commit } = await params;
  const project = await getProject(`${owner}/${repo}`);
  const user = await currentUser();
  if (!project || !(await access(project, user?.orcid, isSiteAdmin(user?.orcid))).view) notFound();
  const b = await findBundle(project.repo, commit);
  if (!b || !b.kept) notFound();
  const data = `/api/p/${project.repo}/bundles/${b.commit}`;
  return (
    <div className="bundle">
      <p className="bundle-bar">
        <Link href={`/p/${project.repo}`}>{project.title}</Link>
        <span className="muted">
          Commit <code>{short(b.commit)}</code>, uploaded {when(b.uploadedAt)} · SHA-256 <code title={b.sha256}>{b.sha256.slice(0, 12)}</code>
        </span>
      </p>
      <iframe className="viewer" title={`Viewer for ${project.title}`} src={`/viewer/index.html?embed=1&data=${encodeURIComponent(data)}`} />
    </div>
  );
}
