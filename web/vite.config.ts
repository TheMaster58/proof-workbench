import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Relative base so the same build works on GitHub Pages (a sub-path) and from any folder.
export default defineConfig({
  base: "./",
  plugins: [react()],
  // Two pages: the home page and the viewer.
  build: {
    rolldownOptions: {
      input: {
        home: fileURLToPath(new URL("./index.html", import.meta.url)),
        viewer: fileURLToPath(new URL("./viewer.html", import.meta.url)),
      },
    },
  },
  // The home page's example is read from ../examples.
  server: { fs: { allow: [".."] } },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"], // e2e/ is run by Playwright
  },
});
