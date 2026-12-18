import { type NextRequest } from "next/server";
import { back, sameOrigin } from "@/lib/http";
import { SESSION_COOKIE } from "@/lib/session";

export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return new Response("Forbidden", { status: 403 });
  const res = back(req, "/", "Signed out.");
  res.cookies.delete(SESSION_COOKIE);
  return res;
}
