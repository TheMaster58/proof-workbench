import { type NextRequest } from "next/server";
import { exchangeCode, orcidConfig } from "@/lib/orcid";
import { appUrl, back, OAUTH_COOKIE, safePath } from "@/lib/http";
import { sealSession, sessionCookie } from "@/lib/session";
import { rememberUser } from "@/lib/users";

export async function GET(req: NextRequest) {
  const cfg = orcidConfig();
  if (!cfg) return back(req, "/signin", "ORCID sign-in is not set up on this site yet.", "error");
  let saved: { state?: string; next?: string } = {};
  try {
    saved = JSON.parse(req.cookies.get(OAUTH_COOKIE)?.value ?? "{}");
  } catch {}
  const params = req.nextUrl.searchParams;
  if (params.get("error")) return back(req, "/signin", "Sign-in was cancelled at ORCID.", "error");
  const code = params.get("code");
  if (!code || !saved.state || params.get("state") !== saved.state)
    return back(req, "/signin", "That sign-in link expired. Start again.", "error");
  try {
    const who = await exchangeCode(cfg, code, `${appUrl(req)}/api/auth/orcid/callback`);
    await rememberUser(who.orcid, who.name);
    const res = back(req, safePath(saved.next));
    res.cookies.set(sessionCookie(await sealSession(who)));
    res.cookies.delete({ name: OAUTH_COOKIE, path: "/api/auth/orcid" });
    return res;
  } catch {
    return back(req, "/signin", "ORCID could not confirm the sign-in. Try again.", "error");
  }
}
