import { expect, test, type Page } from "@playwright/test";

test("light theme is the default and quick tools open directly without running code", async ({ page }) => {
  await page.addInitScript(() => localStorage.removeItem("lua-lab-machine-theme"));
  await page.goto("/");
  await expect(page.locator("main")).toHaveAttribute("data-machine-theme", "light");
  await expect(page.getByRole("button", { name: "Step forward", exact: true })).toBeEnabled();
  const before = await page.locator(".timeline-current").innerText();
  const tools = page.getByRole("navigation", { name: "Learning tools" });
  await tools.getByRole("button", { name: "GC", exact: true }).click();
  await expect(page.locator(".gc-flow")).toBeVisible();
  await tools.getByRole("button", { name: "Compiler", exact: true }).click();
  await expect(page.locator(".compiler-flow")).toBeVisible();
  await tools.getByRole("button", { name: "Coroutines", exact: true }).click();
  await expect(page.locator(".coroutine-flow")).toBeVisible();
  await tools.getByRole("button", { name: "Challenges", exact: true }).click();
  await expect(page.locator(".learning-challenges")).toBeVisible();
  await expect(page.locator(".timeline-current")).toHaveText(before);
});

test("Memory explorer selects captured allocations and the library catalog opens real source", async ({ page }) => {
  await waitReady(page);
  const tools = page.getByRole("navigation", { name: "Learning tools" });
  await tools.getByRole("button", { name: "Memory", exact: true }).click();
  const explorer = page.getByRole("region", { name: "Memory and object explorer" });
  await expect(explorer.getByRole("heading", { name: "Memory and object explorer" })).toBeVisible();
  const allocations = explorer.getByRole("list", { name: "Captured allocations" });
  await expect(allocations.getByRole("button").first()).toBeVisible();
  await allocations.getByRole("button").first().click();
  await expect(allocations.getByRole("button").first()).toHaveAttribute("aria-pressed", "true");
  await tools.getByRole("button", { name: "Libraries", exact: true }).click();
  const catalog = page.getByRole("region", { name: "Standard library internals" });
  await expect(catalog.getByRole("heading", { name: "Standard library internals" })).toBeVisible();
  const math = catalog.getByRole("listitem").filter({ hasText: "math.sin" });
  await expect(math).toContainText("lmathlib.c");
  await expect(math.getByRole("button", { name: "Open C implementation" })).toBeEnabled({ timeout: 15_000 });
  await math.getByRole("button", { name: "Open C implementation" }).click();
  await expect(page.getByRole("navigation", { name: "Workspace view" })).toContainText("Reference");
});

test("the nested laboratory selector loads the library source index too", async ({ page }) => {
  await waitReady(page);
  await openLabs(page);
  await page.getByLabel("Laboratory module").selectOption("stdlib");
  const catalog = page.getByRole("region", { name: "Standard library internals" });
  const math = catalog.getByRole("listitem").filter({ hasText: "math.sin" });
  await expect(math.getByRole("button", { name: "Open C implementation" })).toBeEnabled({ timeout: 15_000 });
});

test("the guided journey never marks an unobserved execution complete", async ({ page }) => {
  await waitReady(page);
  await page.getByRole("navigation", { name: "Learning tools" }).getByRole("button", { name: "Start here" }).click();
  const journey = page.getByRole("region", { name: "Lua internals journey" });
  await expect(journey.getByRole("heading", { name: "From Lua source to garbage collection" })).toBeVisible();
  const execution = journey.getByRole("listitem").filter({ hasText: "3. Step through the VM" });
  await expect(execution.getByRole("button", { name: "Mark complete" })).toBeDisabled();
  await journey.getByRole("button", { name: "Load journey example" }).click();
  await expect(journey).toContainText("Captured evidence available");
  await page.getByRole("button", { name: "Step forward", exact: true }).click();
  await expect(execution.getByRole("button", { name: "Mark complete" })).toBeEnabled();
  await execution.getByRole("button", { name: "Mark complete" }).click();
  await expect(journey.getByRole("status")).toContainText("1 of 6");
});

test("the MOVE prediction receives a verdict only after its captured instruction", async ({ page }) => {
  await waitReady(page);
  await page.getByRole("navigation", { name: "Learning tools" }).getByRole("button", { name: "Challenges" }).click();
  const challenges = page.locator(".learning-challenges");
  await challenges.getByRole("button", { name: "Load example" }).click();
  await expect(page.getByRole("button", { name: "Step forward", exact: true })).toBeEnabled();
  await challenges.getByRole("radio").first().check();
  await challenges.getByRole("button", { name: "Step to compare" }).click();
  await expect(challenges).not.toContainText("prediction agrees with captured evidence");
  for (let i = 0; i < 10 && !await challenges.locator(".learning-challenges__verdict").count(); i++) {
    const forward = page.getByRole("button", { name: "Step forward", exact: true });
    if (await forward.isDisabled()) break;
    await forward.click();
    await page.waitForTimeout(100);
  }
  await expect(challenges.locator(".learning-challenges__verdict")).toContainText(/captured evidence/);
  await expect(challenges.getByRole("status").first()).toContainText("1");
});

test.describe("phone learning tools", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  test("quick tools remain touchable and readable", async ({ page }) => {
    await waitReady(page);
    await page.getByRole("tablist", { name: "Workspace panes" }).getByRole("tab").nth(3).tap();
    const tools = page.getByRole("navigation", { name: "Learning tools" });
    const start = tools.getByRole("button", { name: "Start here" });
    await expect(start).toBeVisible();
    expect((await start.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await start.tap();
    await expect(page.getByRole("region", { name: "Lua internals journey" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
});

async function waitReady(page: Page) {
  await page.goto("/");
  await expect(page.locator(".timeline-event")).toHaveText("Lua 5.5.1 runtime ready", { timeout: 30_000 });
  await page.waitForFunction(() => document.querySelectorAll(".disassembly-row").length > 0, undefined, { timeout: 15_000 });
}

async function openLabs(page: Page) {
  const tools = page.locator("details.machine-v2-investigation-tools");
  if ((await tools.getAttribute("open")) === null) await page.getByText("Explore captured execution and labs", { exact: true }).click();
  const labs = page.getByText("Explore Lua internals laboratories", { exact: true });
  const labsDetails = page.locator("details.machine-v2-labs");
  if ((await labsDetails.getAttribute("open")) === null) await labs.click();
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

test("prediction challenges load an example and compare against captured evidence", async ({ page }) => {
  test.setTimeout(60_000);
  await waitReady(page);
  const tools = page.locator("details.machine-v2-investigation-tools");
  if ((await tools.getAttribute("open")) === null) await page.getByText("Explore captured execution and labs", { exact: true }).click();
  const challengesDetails = page.locator("details.machine-v2-learning-challenges");
  if ((await challengesDetails.getAttribute("open")) === null) await page.getByText("Practice with prediction challenges", { exact: true }).click();
  const challenges = page.locator(".learning-challenges");
  await expect(challenges.getByRole("heading", { name: "Predict, then check captured evidence" })).toBeVisible();
  await expect(challenges.getByRole("group", { name: "Learning challenges" }).getByRole("button").first()).toBeVisible();

  await challenges.getByRole("button", { name: "Load example" }).click();
  await expect(page.locator(".timeline-event")).toContainText(/Loaded|ready/, { timeout: 15_000 });
  const choice = challenges.getByRole("radio").first();
  await choice.check();
  await challenges.getByRole("button", { name: "Step to compare" }).click();
  await expect(challenges.getByRole("status").first()).toBeVisible();
});
