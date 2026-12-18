import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { authorizeUrl, orcidConfig } from "@/lib/orcid";
import { appUrl, back, clientKey, OAUTH_COOKIE, safePath } from "@/lib/http";
import { allow, LIMITS } from "@/lib/ratelimit";
import { onVercel } from "@/lib/store";



/** Starts sign-in: remembers a random state and where to return, then goes to ORCID. */
export async function GET(req: NextRequest) {
  const cfg = orcidConfig();
  if (!cfg) return back(req, "/signin", "ORCID sign-in is not set up on this site yet.", "error");
  if (!(await allow(`signin:${clientKey(req)}`, LIMITS.signin.limit, LIMITS.signin.window)))
    return back(req, "/signin", "Too many sign-in attempts. Try again in a few minutes.", "error");
  const state = randomBytes(24).toString("base64url");
  const next = safePath(req.nextUrl.searchParams.get("next"));
  const res = NextResponse.redirect(authorizeUrl(cfg, `${appUrl(req)}/api/auth/orcid/callback`, state));
  res.cookies.set(OAUTH_COOKIE, JSON.stringify({ state, next }), {
    httpOnly: true,
    secure: onVercel(),
    sameSite: "lax",
    path: "/api/auth/orcid",
    maxAge: 600,
  });
  return res;
}
