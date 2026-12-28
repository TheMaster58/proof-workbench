import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";

test.describe("proof viewer", () => {
  test("opens the Beal pilot on the step that needs attention first", async ({ page }) => {
    await page.goto("./viewer.html");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Beal's conjecture and primes of order three");
    await expect(page.getByText("16 checked by Lean")).toBeVisible();
    const first = page.locator(".attention .nav-item").first();
    await expect(first).toHaveAttribute("aria-current", "true");
    await expect(page.locator("#step-title")).toContainText("Lemma");
    await expect(page.locator(".paper-text .katex").first()).toBeVisible();
  });

  test("arrow keys move through the attention order", async ({ page }) => {
    await page.goto("./viewer.html");
    const items = page.locator(".attention .nav-item");
    await items.first().focus();
    const before = await page.locator("#step-title").textContent();
    await page.keyboard.press("ArrowDown");
    await expect(items.nth(1)).toHaveAttribute("aria-current", "true");
    await expect(page.locator("#step-title")).not.toHaveText(before ?? "");
  });

  test("shows the paper/Lean divergence on Theorem 1.1 and follows step links", async ({ page }) => {
    await page.goto("./viewer.html#step=thm-beal");
    await expect(page.locator("#step-title")).toHaveText("Theorem 1.1 (Beal's conjecture)");
    await expect(page.getByText("The Lean proof uses 12 steps the paper does not cite here")).toBeVisible();
    await expect(page.locator(".lean-name").first()).toHaveText("OAI.NumberTheory.Beal.conjecture");
    await page.locator(".relations").first().getByRole("button", { name: /Theorem 1\.2/ }).click();
    await expect(page.locator("#step-title")).toHaveText("Theorem 1.2 (Primes of order three)");
    expect(page.url()).toContain("step=thm-orders");
  });

  test("the outline starts at the main result", async ({ page }) => {
    await page.goto("./viewer.html");
    await page.getByRole("tab", { name: "Outline" }).click();
    await expect(page.locator(".outline .nav-item").first()).toContainText("Beal's conjecture, gcd form");
    await expect(page.getByRole("heading", { name: "Not needed for the main result" })).toBeVisible();
  });

  test("findings list names steps, not ids", async ({ page }) => {
    await page.goto("./viewer.html");
    await page.getByRole("tab", { name: /Findings/ }).click();
    await expect(page.locator(".findings")).toContainText("The Lean proof uses 12 steps the paper does not cite here");
    await expect(page.locator(".findings")).not.toContainText("lean-33k");
  });

  test("search filters the steps", async ({ page }) => {
    await page.goto("./viewer.html");
    await page.getByLabel("Search steps").fill("exclude345");
    await expect(page.locator(".attention .nav-item")).toHaveCount(1);
  });

  test("the map draws and selects a step on load", async ({ page }) => {
    await page.goto("./viewer.html#step=thm-beal&view=map");
    await expect(page.locator(".map-canvas canvas").first()).toBeVisible();
    await expect(page.getByText("Used by Lean, not cited by the paper")).toBeVisible();
    await expect(page.locator("#step-title")).toHaveText("Theorem 1.1 (Beal's conjecture)");
  });

  test("switches to another example", async ({ page }) => {
    await page.goto("./viewer.html");
    await page.getByLabel("Example proof").selectOption("tiny-lean");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Tiny Lean example");
    await expect(page.getByText("1 error, 3 warnings across 5 steps")).toBeVisible();
  });

  test("opens a proof graph from a file, and explains a wrong file", async ({ page }) => {
    await page.goto("./viewer.html");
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

  test("map filters hide steps without redrawing", async ({ page }) => {
    await page.goto("./viewer.html#step=thm-beal&view=map");
    const canvas = page.locator(".map-canvas");
    await expect(canvas).toHaveAttribute("data-shown", /\d+/);
    const all = Number(await canvas.getAttribute("data-shown"));
    const shown = async () => Number(await canvas.getAttribute("data-shown"));
    await page.getByLabel("29 not formalized").uncheck();
    await expect.poll(shown).toBe(all - 29);
    await page.getByLabel("Hide steps that exist only in Lean").check();
    await expect.poll(shown).toBe(all - 29 - 12);
    await page.getByLabel("29 not formalized").check();
    await page.getByLabel("Hide steps that exist only in Lean").uncheck();
    await expect.poll(shown).toBe(all);
  });
});

test.describe("a large proof (5,708 steps)", () => {
  test.setTimeout(60_000);

  test("opens quickly, pages the lists and folds the outline", async ({ page }) => {
    await page.goto("./viewer.html");
    await page.getByLabel("Example proof").selectOption("beal-lean");
    await expect(page.getByText("5,708 checked by Lean").first()).toBeVisible({ timeout: 20_000 });
    await expect(page.locator(".attention .nav-item")).toHaveCount(200);
    await page.getByRole("button", { name: /^Show 200 more/ }).click();
    await expect(page.locator(".attention .nav-item")).toHaveCount(400);

    await page.getByRole("tab", { name: "Outline" }).click();
    const rows = page.locator(".outline .nav-item");
    const closed = await rows.count();
    expect(closed).toBeLessThan(20);
    await page.getByRole("button", { name: /^Show the \d+ steps conjecture uses/ }).click();
    await expect.poll(() => rows.count()).toBeGreaterThan(closed);
  });

  test("the map shows the neighbourhood of the chosen step", async ({ page }) => {
    await page.goto("./viewer.html?example=beal-lean#step=BealConjecture-beal_conjecture&view=map");
    await page.getByLabel("Example proof").selectOption("beal-lean");
    await page.getByRole("button", { name: "Map", exact: true }).click();
    await expect(page.getByText(/This proof has 5,708 steps, so the map shows the \d+ around/)).toBeVisible({ timeout: 20_000 });
    const shown = Number(await page.locator(".map-canvas").getAttribute("data-shown"));
    expect(shown).toBeGreaterThan(1);
    expect(shown).toBeLessThanOrEqual(60);
  });

  test("long relation lists are cut short until asked", async ({ page }) => {
    await page.goto("./viewer.html");
    await page.getByLabel("Example proof").selectOption("beal-lean");
    await expect(page.locator("#step-title")).toHaveText("Cone.Costs", { timeout: 20_000 });
    const usedBy = page.locator(".relations").nth(1);
    await expect(usedBy.locator(".chips li")).toHaveCount(30);
    await usedBy.getByRole("button", { name: /^Show all/ }).click();
    await expect.poll(() => usedBy.locator(".chips li").count()).toBeGreaterThan(30);
  });
});
