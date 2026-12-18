import { redirect } from "next/navigation";
import { Notice, type SearchParams } from "@/components/Notice";
import { safePath } from "@/lib/http";
import { orcidConfig } from "@/lib/orcid";
import { currentUser, devLoginEnabled } from "@/lib/session";

export const metadata = { title: "Sign in" };

export default async function SignIn({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const next = safePath(typeof params.next === "string" ? params.next : undefined);
  if ((await currentUser()) && !params.error) redirect(next);
  const orcid = orcidConfig() !== null;
  return (
    <div className="page narrow">
      <Notice params={params} />
      <h1>Sign in</h1>
      <p>
        Reviewers sign in with their ORCID iD, so every sign-off on the public record names a real researcher. This site
        only reads your iD and name.
      </p>
      {orcid ? (
        <p>
          <a className="button" href={`/api/auth/orcid?next=${encodeURIComponent(next)}`}>
            Sign in with ORCID
          </a>
        </p>
      ) : (
        <p className="notice error">ORCID sign-in is not set up on this site yet.</p>
      )}
      {devLoginEnabled() && (
        <form className="panel" action="/api/auth/dev" method="post">
          <h2>Development sign-in</h2>
          <p className="muted">Only on a local copy. Use an ORCID sandbox iD, for example 0000-0002-1825-0097.</p>
          <input type="hidden" name="next" value={next} />
          <label>
            ORCID iD
            <input name="orcid" required inputMode="numeric" autoComplete="off" />
          </label>
          <label>
            Name
            <input name="name" autoComplete="off" />
          </label>
          <button>Sign in</button>
        </form>
      )}
    </div>
  );
}
