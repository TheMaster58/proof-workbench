import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { expect, test, type Page } from "@playwright/test";
import { importPKCS8, SignJWT } from "jose";

const OWNER = { orcid: "0000-0002-1825-0097", name: "Josiah Carberry" };
const REVIEWER = { orcid: "0000-0001-5109-3700", name: "Ada Reviewer" };
const ADMIN = { orcid: "0000-0003-1415-9269", name: "Site Admin" };
const AUD = "http://localhost:4180";

async function signIn(page: Page, who: { orcid: string; name: string }) {
  await page.goto("/signin");
  await page.getByLabel("ORCID iD").fill(who.orcid);
  await page.getByLabel("Name").fill(who.name);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("navigation", { name: "Site" }).getByRole("link", { name: who.name, exact: true })).toBeVisible();
}

async function runToken(repository: string, sha: string) {
  const key = await importPKCS8(process.env.PWB_TEST_OIDC_PRIVATE!, "RS256");
  return new SignJWT({ repository, repository_id: "1", sha, ref: "refs/heads/main", run_id: "9", workflow_ref: `${repository}/.github/workflows/pwb.yml@refs/heads/main`, actor: "ci" })
    .setProtectedHeader({ alg: "RS256", kid: "test" })
    .setIssuer("https://token.actions.githubusercontent.com")
    .setAudience(AUD)
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(key);
}

/** The tiny example, as if built from this repository at this commit. */
function bundle(repo: string, commit: string, edit: (g: Record<string, unknown>) => void = () => {}) {
  const g = JSON.parse(readFileSync(new URL("../../examples/tiny/proofgraph.json", import.meta.url), "utf8"));
  g.source = { ...g.source, repo, commit };
  edit(g);
  return gzipSync(JSON.stringify(g));
}

async function upload(page: Page, project: string, from: string, sha: string, body: Buffer, orcid = "") {
  return page.request.post(`/api/p/${project}/bundles`, {
    headers: { Authorization: `Bearer ${await runToken(from, sha)}`, "Content-Type": "application/gzip", "X-PWB-Orcid": orcid },
    data: body,
  });
}

const C1 = "1111111111111111111111111111111111111111";
const C2 = "2222222222222222222222222222222222222222";

test("an owner asks for a project, CI confirms it, and the bundle opens in the viewer", async ({ page }) => {
  await signIn(page, OWNER);
  await expect(page.getByText(`orcid.org/${OWNER.orcid}`)).toBeVisible();
  await page.getByLabel("GitHub repository").fill("https://github.com/acme/primes");
  await page.getByLabel("Title").fill("A prime above every n");
  await page.getByLabel(/Private/).check();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("status")).toContainText("Asked for acme/primes");
  await expect(page.locator("pre code").first()).toContainText(`orcid: ${OWNER.orcid}`);
  await expect(page.locator("pre code").first()).toContainText("id-token: write");

  // Without the iD, or from another repository, nothing is created.
  expect((await upload(page, "acme/primes", "acme/primes", C1, bundle("acme/primes", C1))).status()).toBe(404);
  expect((await upload(page, "acme/primes", "evil/fork", C1, bundle("acme/primes", C1), OWNER.orcid)).status()).toBe(404);
  // A bundle for another commit than the run's is refused.
  expect((await upload(page, "acme/primes", "acme/primes", C1, bundle("acme/primes", C2), OWNER.orcid)).status()).toBe(400);

  const ok = await upload(page, "acme/primes", "acme/primes", C1, bundle("acme/primes", C1), OWNER.orcid);
  expect(ok.status()).toBe(201);
  expect(await ok.json()).toMatchObject({ project: "acme/primes", confirmed: true, created: true, commit: C1 });
  // Same commit, same bytes: fine. Same commit, different bytes: refused.
  expect((await upload(page, "acme/primes", "acme/primes", C1, bundle("acme/primes", C1))).status()).toBe(200);
  expect((await upload(page, "acme/primes", "acme/primes", C1, bundle("acme/primes", C1, (g) => (g.main = "x")))).status()).toBe(409);

  await page.goto("/me");
  await page.getByRole("link", { name: "A prime above every n" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("A prime above every n");
  await expect(page.getByText("Private · You are owner")).toBeVisible();
  await page.getByRole("link", { name: "Review" }).click();
  const viewer = page.frameLocator("iframe.viewer");
  await expect(viewer.getByRole("heading", { level: 1 })).toHaveText("A toy example: a prime above every n");
  await expect(viewer.getByLabel("Example proof")).toHaveCount(0);
});

test("private projects are hidden until shared, and making one public is final", async ({ page, browser }) => {
  // Someone else cannot see it, or its bundle.
  const other = await browser.newPage();
  await signIn(other, REVIEWER);
  expect((await other.goto("/p/acme/primes"))!.status()).toBe(404);
  expect((await other.request.get(`/api/p/acme/primes/bundles/${C1}`)).status()).toBe(404);
  expect((await other.request.get("/")).ok()).toBe(true);
  await expect(other.locator("body")).not.toContainText("A prime above every n");

  // The owner adds them as a reviewer.
  await signIn(page, OWNER);
  await page.goto("/p/acme/primes");
  const add = page.locator("form", { has: page.getByRole("heading", { name: "Add someone, or change a role" }) });
  await add.getByLabel("ORCID iD").fill(REVIEWER.orcid);
  await add.getByLabel("Role").selectOption("reviewer");
  await add.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("status")).toContainText("Added Ada Reviewer as reviewer");

  await other.goto("/p/acme/primes");
  await expect(other.getByText("Private · You are reviewer")).toBeVisible();
  await expect(other.getByRole("heading", { name: "Add someone, or change a role" })).toHaveCount(0);
  // A reviewer cannot change members.
  const res = await other.request.post("/api/p/acme/primes/members", {
    form: { orcid: REVIEWER.orcid, role: "owner" },
    headers: { Origin: "http://localhost:4180" },
    maxRedirects: 0,
  });
  expect(res.status()).toBe(303);
  expect(res.headers().location).toContain("Only+the+project");

  // The last owner cannot be removed.
  await page.getByRole("button", { name: `Remove ${OWNER.name}` }).click();
  await expect(page.locator("p.notice.error")).toContainText("Add another owner");

  // Release needs the repository typed out.
  await page.getByLabel(/to confirm/).fill("acme/wrong");
  await page.getByRole("button", { name: "Make public" }).click();
  await expect(page.locator("p.notice.error")).toContainText("to confirm");
  await page.getByLabel(/to confirm/).fill("acme/primes");
  await page.getByRole("button", { name: "Make public" }).click();
  await expect(page.getByRole("status")).toContainText("now public");
  await expect(page.getByRole("heading", { name: "Make it public" })).toHaveCount(0);

  const anon = await browser.newPage();
  await anon.goto("/");
  await anon.getByRole("link", { name: "A prime above every n" }).click();
  await expect(anon.getByText(/acme\/primes · Public/)).toBeVisible();
});

test("a builder repository can upload someone else's proof, and the page says so", async ({ page }) => {
  await signIn(page, OWNER);
  await page.goto("/me");
  await page.getByLabel("GitHub repository").fill("openai/math");
  await page.getByLabel("Title").fill("Beal's conjecture");
  await page.getByLabel("Built by (optional)").fill("TheMaster58/proof-workbench");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.locator("pre code").first()).toContainText("project: openai/math");

  expect((await upload(page, "openai/math", "TheMaster58/proof-workbench", C2, bundle("openai/math", C1), OWNER.orcid)).status()).toBe(201);
  await page.goto("/p/openai/math");
  await expect(page.getByText("Built by TheMaster58/proof-workbench, not by openai/math's own CI")).toBeVisible();
  await expect(page.locator("table.versions")).toContainText(C1.slice(0, 7));
  // Other repositories still cannot upload.
  expect((await upload(page, "openai/math", "someone/else", C2, bundle("openai/math", C2))).status()).toBe(403);
});

test("bad tokens and forged form posts are refused", async ({ page }) => {
  const noToken = await page.request.post("/api/p/acme/primes/bundles", { data: bundle("acme/primes", C2) });
  expect(noToken.status()).toBe(401);
  const forged = await page.request.post("/api/p/acme/primes/bundles", {
    headers: { Authorization: "Bearer not.a.token", "Content-Type": "application/gzip" },
    data: bundle("acme/primes", C2),
  });
  expect(forged.status()).toBe(401);
  await signIn(page, OWNER);
  const crossSite = await page.request.post("/api/claims", { form: { repo: "a/b" }, headers: { Origin: "https://evil.test" }, maxRedirects: 0 });
  expect(crossSite.status()).toBe(403);
});

test("site admins see every project and the audit log", async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "All projects" })).toBeVisible();
  await expect(page.locator("table.versions")).toContainText("release");
  await expect(page.locator("table.versions")).toContainText("member.add");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("status")).toContainText("Signed out");
  await signIn(page, REVIEWER);
  expect((await page.goto("/admin"))!.status()).toBe(404);
});
