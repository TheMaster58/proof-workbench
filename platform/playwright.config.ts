import { generateKeyPairSync } from "node:crypto";
import { defineConfig } from "@playwright/test";

// A test-only signing key stands in for GitHub's OIDC keys (accepted only off Vercel).
const PORT = 4180;
if (!process.env.PWB_TEST_OIDC_PRIVATE) {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  process.env.PWB_TEST_OIDC_JWKS = JSON.stringify({ keys: [{ ...publicKey.export({ format: "jwk" }), kid: "test", alg: "RS256", use: "sig" }] });
  process.env.PWB_TEST_OIDC_PRIVATE = privateKey.export({ format: "pem", type: "pkcs8" }).toString();
}

export default defineConfig({
  testDir: "e2e",
  timeout: 30_000,
  workers: 1,
  use: { baseURL: `http://localhost:${PORT}`, channel: process.env.PW_CHANNEL },
  webServer: {
    command: `npx next start -p ${PORT}`,
    port: PORT,
    reuseExistingServer: false,
    env: {
      PWB_DEV_LOGIN: "1",
      PWB_TEST_OIDC_JWKS: process.env.PWB_TEST_OIDC_JWKS!,
      PWB_OIDC_AUDIENCE: `http://localhost:${PORT}`,
      SITE_ADMINS: "0000-0003-1415-9269",
    },
  },
});
