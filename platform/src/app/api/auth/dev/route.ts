import { type NextRequest } from "next/server";
import { back, safePath, sameOrigin } from "@/lib/http";
import { normalizeOrcid } from "@/lib/orcid";
import { devLoginEnabled, sealSession, sessionCookie } from "@/lib/session";
import { rememberUser } from "@/lib/users";

/** Local development and tests only: sign in as any valid iD. Off on Vercel. */
export async function POST(req: NextRequest) {
  if (!devLoginEnabled()) return new Response("Not found", { status: 404 });
  if (!sameOrigin(req)) return new Response("Forbidden", { status: 403 });
  const form = await req.formData();
  const orcid = normalizeOrcid(String(form.get("orcid") ?? ""));
  if (!orcid) return back(req, "/signin", "That is not a valid ORCID iD.", "error");
  const name = String(form.get("name") ?? "").trim() || orcid;
  await rememberUser(orcid, name);
  const res = back(req, safePath(String(form.get("next") ?? "")));
  res.cookies.set(sessionCookie(await sealSession({ orcid, name })));
  return res;
}
