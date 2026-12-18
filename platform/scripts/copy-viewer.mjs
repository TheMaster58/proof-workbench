// Builds the Phase 2 viewer (../web) and copies it to public/viewer, where bundle pages frame it.
import { execSync } from "node:child_process";
import { cpSync, existsSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const web = join(here, "..", "..", "web");
const out = join(here, "..", "public", "viewer");

if (process.env.PWB_SKIP_VIEWER_BUILD !== "1") {
  const run = (cmd) => execSync(cmd, { cwd: web, stdio: "inherit" });
  if (!existsSync(join(web, "node_modules"))) run("npm ci");
  run("npm run build");
}
rmSync(out, { recursive: true, force: true });
// The 10 MB stress-test example is not needed here.
cpSync(join(web, "dist"), out, { recursive: true, filter: (src) => !src.endsWith("beal-lean.json") });
console.log(`viewer copied to ${out}`);
