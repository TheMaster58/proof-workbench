/**
 * Verifies GitHub Actions OIDC tokens. A workflow asks GitHub for a short-lived token whose audience
 * is this site; the token says which repository and commit the run belongs to. No stored secret.
 */
import { createRemoteJWKSet, createLocalJWKSet, jwtVerify, type JWK, type JWTVerifyGetKey } from "jose";
import { onVercel } from "./store";

export const GITHUB_ISSUER = "https://token.actions.githubusercontent.com";

export interface RunClaims {
  repository: string;
  repositoryId: string;
  sha: string;
  ref: string;
  runId: string;
  workflowRef: string;
  actor: string;
}

let remote: JWTVerifyGetKey | undefined;

function keys(): JWTVerifyGetKey {
  // Tests sign their own tokens; this key is never trusted on Vercel.
  const test = process.env.PWB_TEST_OIDC_JWKS;
  if (test && !onVercel()) return createLocalJWKSet(JSON.parse(test) as { keys: JWK[] });
  remote ??= createRemoteJWKSet(new URL(`${GITHUB_ISSUER}/.well-known/jwks`));
  return remote;
}

/** The audience a workflow must request: this site's own address. */
export function oidcAudience(): string {
  return process.env.PWB_OIDC_AUDIENCE ?? process.env.APP_URL ?? "proof-workbench";
}

export async function verifyRunToken(token: string, getKey: JWTVerifyGetKey = keys()): Promise<RunClaims> {
  const { payload } = await jwtVerify(token, getKey, {
    issuer: GITHUB_ISSUER,
    audience: oidcAudience(),
    algorithms: ["RS256"],
    clockTolerance: 30,
  });
  const str = (k: string) => {
    const v = payload[k];
    if (typeof v !== "string" || !v) throw new Error(`token has no ${k}`);
    return v;
  };
  return {
    repository: str("repository"),
    repositoryId: str("repository_id"),
    sha: str("sha"),
    ref: str("ref"),
    runId: str("run_id"),
    workflowRef: str("workflow_ref"),
    actor: str("actor"),
  };
}
