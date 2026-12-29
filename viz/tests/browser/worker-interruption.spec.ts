import { expect, test } from "@playwright/test";

test("infinite-loop execution yields to Pause and accepts a recovery program", async ({ page }) => {
  test.setTimeout(30_000);
  await page.goto("/");
  await expect(page.locator(".timeline-event")).toContainText(/Lua 5\.5\.1 runtime ready/, { timeout: 30_000 });
  const editor = page.getByLabel("Lua source editor");
  await editor.fill("while true do end");
  await expect(page.locator(".disassembly-row").first()).toBeVisible();

  const run = page.locator(".primary-button");
  await run.click();
  const stepNumber = async () => Number((await page.locator(".timeline-current").innerText()).match(/(\d+)/)?.[1] ?? -1);
  await expect.poll(stepNumber, { timeout: 10_000 }).toBeGreaterThan(0);

  await expect(run).toHaveText("Pause");
  await run.click();
  await expect(run).toHaveText("Resume");
  await page.waitForTimeout(500);
  const pausedAt = await stepNumber();
  await page.waitForTimeout(250);
  expect(await stepNumber()).toBe(pausedAt);

  await editor.fill("return 42");
  await expect(page.locator(".timeline-current")).toContainText("Step 00000", { timeout: 10_000 });
  await expect(run).toBeEnabled();
});
