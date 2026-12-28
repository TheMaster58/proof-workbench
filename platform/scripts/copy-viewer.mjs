// Builds the Phase 2 viewer (../web) and copies it to public/viewer, where bundle pages frame it.
import { execSync } from "node:child_process";
import { cpSync, existsSync, renameSync, rmSync } from "node:fs";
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
// The 10 MB stress-test example and the public site's home page are not needed here.
const dist = join(web, "dist");
const skip = [join(dist, "index.html"), join(dist, "data", "beal-lean.json")];
cpSync(dist, out, { recursive: true, filter: (src) => !skip.includes(src) });
// The app opens the viewer at /viewer/index.html.
renameSync(join(out, "viewer.html"), join(out, "index.html"));
console.log(`viewer copied to ${out}`);
