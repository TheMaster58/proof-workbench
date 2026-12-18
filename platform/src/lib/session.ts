/** Signed session cookie: the ORCID iD and name, nothing else. No server-side session store. */
import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { onVercel } from "./store";

export const SESSION_COOKIE = "pwb_session";
const MAX_AGE = 60 * 60 * 24 * 30;

export interface Session {
  orcid: string;
  name: string;
}

function key(): Uint8Array {
  const secret = process.env.SESSION_SECRET;
  if (secret && secret.length >= 32) return new TextEncoder().encode(secret);
  if (onVercel()) throw new Error("SESSION_SECRET must be set (32+ characters)");
  return new TextEncoder().encode("local-development-only-session-secret-0000");
}

export async function sealSession(s: Session): Promise<string> {
  return new SignJWT({ name: s.name })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(s.orcid)
    .setIssuedAt()
    .setExpirationTime(`${MAX_AGE}s`)
    .sign(key());
}

export async function openSession(token: string | undefined): Promise<Session | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key(), { algorithms: ["HS256"] });
    if (!payload.sub) return null;
    return { orcid: payload.sub, name: String(payload.name ?? payload.sub) };
  } catch {
    return null;
  }
}

export async function currentUser(): Promise<Session | null> {
  return openSession((await cookies()).get(SESSION_COOKIE)?.value);
}

export const sessionCookie = (value: string) => ({
  name: SESSION_COOKIE,
  value,
  httpOnly: true,
  secure: onVercel(),
  sameSite: "lax" as const,
  path: "/",
  maxAge: MAX_AGE,
});

/** Site admins are listed by ORCID iD in SITE_ADMINS (comma-separated). */
export function isSiteAdmin(orcid: string | undefined): boolean {
  if (!orcid) return false;
  return (process.env.SITE_ADMINS ?? "")
    .split(",")
    .map((s) => s.trim().toUpperCase())
    .includes(orcid);
}

/** Development sign-in (type any iD) works only off Vercel and only when PWB_DEV_LOGIN=1. */
export const devLoginEnabled = () => !onVercel() && process.env.PWB_DEV_LOGIN === "1";
