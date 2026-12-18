/** An ORCID iD, shown in full as a link to its public record (as ORCID asks). */
export function OrcidId({ id }: { id: string }) {
  const base = process.env.ORCID_BASE ?? "https://orcid.org";
  return (
    <a className="orcid" href={`${base}/${id}`} rel="noopener">
      {base.replace(/^https?:\/\//, "")}/{id}
    </a>
  );
}
