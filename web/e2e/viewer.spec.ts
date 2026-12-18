import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";

test.describe("proof viewer", () => {
  test("opens the Beal pilot on the step that needs attention first", async ({ page }) => {
    await page.goto("./");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Beal's conjecture and primes of order three");
    await expect(page.getByText("16 checked by Lean")).toBeVisible();
    const first = page.locator(".attention .nav-item").first();
    await expect(first).toHaveAttribute("aria-current", "true");
    await expect(page.locator("#step-title")).toContainText("Lemma");
    await expect(page.locator(".paper-text .katex").first()).toBeVisible();
  });

  test("arrow keys move through the attention order", async ({ page }) => {
    await page.goto("./");
    const items = page.locator(".attention .nav-item");
    await items.first().focus();
    const before = await page.locator("#step-title").textContent();
    await page.keyboard.press("ArrowDown");
    await expect(items.nth(1)).toHaveAttribute("aria-current", "true");
    await expect(page.locator("#step-title")).not.toHaveText(before ?? "");
  });

  test("shows the paper/Lean divergence on Theorem 1.1 and follows step links", async ({ page }) => {
    await page.goto("./#step=thm-beal");
    await expect(page.locator("#step-title")).toHaveText("Theorem 1.1 (Beal's conjecture)");
    await expect(page.getByText("The Lean proof uses 12 steps the paper does not cite here")).toBeVisible();
    await expect(page.locator(".lean-name").first()).toHaveText("OAI.NumberTheory.Beal.conjecture");
    await page.locator(".relations").first().getByRole("button", { name: /Theorem 1\.2/ }).click();
    await expect(page.locator("#step-title")).toHaveText("Theorem 1.2 (Primes of order three)");
    expect(page.url()).toContain("step=thm-orders");
  });

  test("the outline starts at the main result", async ({ page }) => {
    await page.goto("./");
    await page.getByRole("tab", { name: "Outline" }).click();
    await expect(page.locator(".outline .nav-item").first()).toContainText("Beal's conjecture, gcd form");
    await expect(page.getByRole("heading", { name: "Not needed for the main result" })).toBeVisible();
  });

  test("findings list names steps, not ids", async ({ page }) => {
    await page.goto("./");
    await page.getByRole("tab", { name: /Findings/ }).click();
    await expect(page.locator(".findings")).toContainText("The Lean proof uses 12 steps the paper does not cite here");
    await expect(page.locator(".findings")).not.toContainText("lean-33k");
  });

  test("search filters the steps", async ({ page }) => {
    await page.goto("./");
    await page.getByLabel("Search steps").fill("exclude345");
    await expect(page.locator(".attention .nav-item")).toHaveCount(1);
  });

  test("the map draws and selects a step on load", async ({ page }) => {
    await page.goto("./#step=thm-beal&view=map");
    await expect(page.locator(".map-canvas canvas").first()).toBeVisible();
    await expect(page.getByText("Lean uses it, the paper does not cite it")).toBeVisible();
    await expect(page.locator("#step-title")).toHaveText("Theorem 1.1 (Beal's conjecture)");
  });

  test("switches to another example", async ({ page }) => {
    await page.goto("./");
    await page.getByLabel("Example proof").selectOption("tiny-lean");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Tiny Lean example");
    await expect(page.getByText("1 error, 3 warnings across 5 steps")).toBeVisible();
  });

  test("opens a proof graph from a file, and explains a wrong file", async ({ page }) => {
    await page.goto("./");
    const input = page.locator(".file-button input");
    await input.setInputFiles({
      name: "proofgraph.json",
      mimeType: "application/json",
      buffer: readFileSync(new URL("../public/data/tiny.json", import.meta.url)),
    });
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("A toy example: a prime above every n");
    await input.setInputFiles({ name: "export.json", mimeType: "application/json", buffer: Buffer.from('{"format":"pwb-lean-export"}') });
    await expect(page.getByRole("alert")).toContainText("This is not a proof graph");
  });
});
