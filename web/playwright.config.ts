import { defineConfig } from "@playwright/test";

// End-to-end checks against the production build (vite preview).
// Locally, PW_CHANNEL=chrome uses an installed Chrome instead of Playwright's own Chromium.
export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  use: {
    baseURL: "http://localhost:4174/",
    channel: process.env.PW_CHANNEL || undefined,
  },
  webServer: {
    command: "npx vite preview --port 4174 --strictPort",
    url: "http://localhost:4174/",
    reuseExistingServer: false,
  },
});
