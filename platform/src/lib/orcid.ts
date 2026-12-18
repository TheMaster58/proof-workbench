/** ORCID iDs and sign-in through the ORCID public API (OAuth, scope /authenticate). */

const ID = /^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/;

/** ISO 7064 11,2 check digit, as ORCID uses. */
export function isOrcid(id: string): boolean {
  if (!ID.test(id)) return false;
  const digits = id.replaceAll("-", "");
  let total = 0;
  for (const c of digits.slice(0, 15)) total = (total + Number(c)) * 2;
  const r = (12 - (total % 11)) % 11;
  return digits[15] === (r === 10 ? "X" : String(r));
}

/** Accepts an iD with or without the https://orcid.org/ prefix. */
export function normalizeOrcid(input: string): string | null {
  const id = input.trim().replace(/^https?:\/\/(sandbox\.)?orcid\.org\//, "").toUpperCase();
  return isOrcid(id) ? id : null;
}

export interface OrcidConfig {
  base: string; // https://orcid.org or https://sandbox.orcid.org
  clientId: string;
  clientSecret: string;
}

export function orcidConfig(): OrcidConfig | null {
  const clientId = process.env.ORCID_CLIENT_ID;
  const clientSecret = process.env.ORCID_CLIENT_SECRET;
  if (!clientId || !clientSecret) return null;
  return { base: process.env.ORCID_BASE ?? "https://orcid.org", clientId, clientSecret };
}

export function authorizeUrl(cfg: OrcidConfig, redirectUri: string, state: string): string {
  const u = new URL("/oauth/authorize", cfg.base);
  u.searchParams.set("client_id", cfg.clientId);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("scope", "/authenticate");
  u.searchParams.set("redirect_uri", redirectUri);
  u.searchParams.set("state", state);
  return u.toString();
}

export interface OrcidIdentity {
  orcid: string;
  name: string;
}

/** Exchanges the code for the user's iD and name. The access token is not kept. */
export async function exchangeCode(cfg: OrcidConfig, code: string, redirectUri: string, fetchImpl = fetch): Promise<OrcidIdentity> {
  const res = await fetchImpl(new URL("/oauth/token", cfg.base), {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri,
    }),
  });
  if (!res.ok) throw new Error(`ORCID refused the sign-in (${res.status})`);
  const body = (await res.json()) as { orcid?: string; name?: string };
  const orcid = body.orcid && normalizeOrcid(body.orcid);
  if (!orcid) throw new Error("ORCID did not return a valid iD");
  return { orcid, name: (body.name ?? "").trim() || orcid };
}
