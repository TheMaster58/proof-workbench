import { expect, test } from "@playwright/test";

test.describe("home page", () => {
  test("opens the viewer from both buttons", async ({ page }) => {
    for (const i of [0, 1]) {
      await page.goto("./");
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Check AI-generated proofs, one step at a time");
      await page.getByRole("link", { name: "Open the viewer" }).nth(i).click();
      await expect(page).toHaveURL(/\/viewer\.html/);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Beal's conjecture and primes of order three");
    }
    await page.getByRole("link", { name: "Proof workbench" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Check AI-generated proofs, one step at a time");
  });

  test("shows the Lean side of the chosen step", async ({ page }) => {
    await page.goto("./");
    const example = page.getByRole("region", { name: "Example proof" });
    await expect(example.getByRole("heading", { level: 3 })).toHaveText("Theorem 5");
    await expect(example.getByText("Tiny.exists_prime_gt")).toBeVisible();
    const lemma = example.getByRole("button", { name: /^Lemma 4/ });
    await lemma.click();
    await expect(lemma).toHaveAttribute("aria-pressed", "true");
    await expect(example.getByRole("heading", { level: 3 })).toHaveText("Lemma 4");
    await expect(example.getByText("The Lean proof is a placeholder: it relies on sorry.")).toBeVisible();
  });

  test("links to the viewer's old address still open the viewer", async ({ page }) => {
    await page.goto("./#step=thm-beal");
    await expect(page).toHaveURL(/\/viewer\.html#step=thm-beal/);
    await expect(page.locator("#step-title")).toHaveText("Theorem 1.1 (Beal's conjecture)");
    await page.goto("./?example=tiny-lean");
    await expect(page).toHaveURL(/\/viewer\.html\?example=tiny-lean/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Tiny Lean example");
  });

  for (const width of [360, 390, 768, 1280]) {
    test(`fits a ${width}px window without sideways scrolling`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await page.goto("./");
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await page.screenshot({ path: `test-results/home-${width}.png`, fullPage: true });
    });
  }
});
