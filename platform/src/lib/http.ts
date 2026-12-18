import { NextResponse, type NextRequest } from "next/server";

/** This site's address as the browser sees it (or APP_URL when set). */
export function appUrl(req: NextRequest): string {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, "");
  return req.nextUrl.origin;
}

/**
 * Form posts must come from this site. The session cookie is SameSite=Lax, so other sites cannot
 * post with it anyway; this also stops same-site pages on other subdomains.
 */
export function sameOrigin(req: NextRequest): boolean {
  const origin = req.headers.get("origin");
  return origin !== null && origin === req.nextUrl.origin;
}

/** Back to a page on this site with a message shown at the top. */
export function back(req: NextRequest, path: string, message?: string, kind: "ok" | "error" = "ok") {
  const u = new URL(path.startsWith("/") ? path : "/", req.nextUrl.origin);
  if (message) {
    u.searchParams.set(kind === "error" ? "error" : "notice", message);
  }
  return NextResponse.redirect(u, 303);
}

/** Only local paths, so a sign-in link cannot send people to another site. */
export function safePath(p: string | null | undefined): string {
  return p && p.startsWith("/") && !p.startsWith("//") && !p.startsWith("/\\") ? p : "/me";
}

export const clientKey = (req: NextRequest) =>
  (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || req.headers.get("x-real-ip") || "local";

export const projectPath = (repo: string) => `/p/${repo}`;
export const OAUTH_COOKIE = "pwb_oauth";
