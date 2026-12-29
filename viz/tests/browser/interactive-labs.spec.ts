import { expect, test, type Page } from "@playwright/test";

async function waitReady(page: Page) {
  await page.goto("/");
  await expect(page.locator(".timeline-event")).toHaveText("Lua 5.5.1 runtime ready", { timeout: 30_000 });
  await page.waitForFunction(() => document.querySelectorAll(".disassembly-row").length > 0, undefined, { timeout: 15_000 });
}

async function openLabs(page: Page) {
  await page.getByText("Explore captured execution and labs", { exact: true }).click();
  await page.getByText("Explore Lua internals laboratories", { exact: true }).click();
}

test("interactive GC flow renders captured evidence", async ({ page }) => {
  await waitReady(page);
  await page.getByRole("button", { name: "Step forward", exact: true }).click();
  await expect.poll(async () => Number((await page.locator(".timeline-current").innerText()).match(/(\d+)/)?.[1] ?? -1)).toBe(1);
  await openLabs(page);
  await page.getByLabel("Laboratory module").selectOption("gc");
  const gc = page.locator(".gc-flow");
  await expect(gc.getByRole("heading", { name: "GC interactive flow" })).toBeVisible();
  await expect(gc.getByRole("heading", { name: "Collector state machine" })).toBeVisible();
  await expect(gc.getByRole("list", { name: "Garbage collector states" })).toBeVisible();
  await expect(gc.getByRole("heading", { name: "Tri-color object summary" })).toBeVisible();
  await expect(gc.getByRole("heading", { name: "Captured collector events" })).toBeVisible();
});

test("interactive compiler flow renders captured evidence", async ({ page }) => {
  await waitReady(page);
  await page.getByRole("button", { name: "Step forward", exact: true }).click();
  await expect.poll(async () => Number((await page.locator(".timeline-current").innerText()).match(/(\d+)/)?.[1] ?? -1)).toBe(1);
  await openLabs(page);
  await page.getByLabel("Laboratory module").selectOption("compiler");
  const compiler = page.locator(".compiler-flow");
  await expect(compiler.getByRole("heading", { name: "Compiler flow" })).toBeVisible();
  await expect(compiler.getByRole("list", { name: "Compiler pipeline stages" })).toBeVisible();
  await expect(compiler.getByRole("heading", { name: /Tokens/ })).toBeVisible();
  await expect(compiler.getByRole("heading", { name: /Expression states/ })).toBeVisible();
});

test("interactive coroutine flow renders captured evidence", async ({ page }) => {
  await waitReady(page);
  await page.getByRole("button", { name: "Step forward", exact: true }).click();
  await expect.poll(async () => Number((await page.locator(".timeline-current").innerText()).match(/(\d+)/)?.[1] ?? -1)).toBe(1);
  await openLabs(page);
  await page.getByLabel("Laboratory module").selectOption("coroutines");
  const coroutines = page.locator(".coroutine-flow");
  await expect(coroutines.getByRole("heading", { name: "Call stack & coroutine flow" })).toBeVisible();
  await expect(coroutines.getByRole("heading", { name: /Thread lanes/ })).toBeVisible();
  await expect(coroutines.getByRole("heading", { name: "Selected thread evidence" })).toBeVisible();
});
