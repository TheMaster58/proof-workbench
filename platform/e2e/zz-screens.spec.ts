// Screenshots for a visual check: SCREENS=1 npx playwright test zz-screens (runs after app.spec.ts).
import { test } from "@playwright/test";

test.skip(!process.env.SCREENS, "screenshots only on request");

test("screens", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto("/signin");
  await page.getByLabel("ORCID iD").fill("0000-0002-1825-0097");
  await page.getByLabel("Name").fill("Josiah Carberry");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.screenshot({ path: "/tmp/shots/p-me.png", fullPage: true });
  await page.goto("/p/acme/primes");
  await page.screenshot({ path: "/tmp/shots/p-project.png", fullPage: true });
  await page.goto("/p/openai/math");
  await page.screenshot({ path: "/tmp/shots/p-builder.png", fullPage: true });
  await page.goto("/p/acme/primes");
  await page.getByRole("link", { name: "Review" }).click();
  await page.frameLocator("iframe.viewer").getByRole("heading", { level: 1 }).waitFor();
  await page.screenshot({ path: "/tmp/shots/p-bundle.png" });
  await page.goto("/");
  await page.screenshot({ path: "/tmp/shots/p-home.png", fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/p/acme/primes");
  await page.screenshot({ path: "/tmp/shots/p-mobile.png", fullPage: true });
});
