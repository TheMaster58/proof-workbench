/** The message a form post sent back (?notice= or ?error=). */
export function Notice({ params }: { params: { notice?: string | string[]; error?: string | string[] } }) {
  const one = (v?: string | string[]) => (Array.isArray(v) ? v[0] : v);
  const error = one(params.error);
  const notice = one(params.notice);
  if (error)
    return (
      <p className="notice error" role="alert">
        {error}
      </p>
    );
  if (notice)
    return (
      <p className="notice" role="status">
        {notice}
      </p>
    );
  return null;
}

export type SearchParams = Promise<{ [key: string]: string | string[] | undefined }>;
