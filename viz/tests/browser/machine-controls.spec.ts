import { expect, test, type Page } from "@playwright/test";

const DEMO = `local a = { x = 42 }
local b = a
b.x = 100
return a.x`;

const COROUTINE = `local co = coroutine.create(function()
  local marker = 41
  coroutine.yield(marker + 1)
  return marker
end)
local ok, value = coroutine.resume(co)
return value`;

const PANE_TABS = {
  editor: "Lua",
  instructions: "Instructions",
  calls: "Call stack / Registers",
  operation: "Current operation",
  objects: "Object memory",
} as const;

type PaneKey = keyof typeof PANE_TABS;

const VIEWPORTS = [
  { label: "desktop 1440x900", width: 1440, height: 900 },
  { label: "narrow 730x705", width: 730, height: 705 },
] as const;

async function showPane(page: Page, area: PaneKey) {
  const tab = page.locator(".machine-v2-narrow-tabs").getByRole("tab", { name: PANE_TABS[area], exact: true });
  if (await tab.isVisible()) await tab.click();
  await expect(page.locator(`[data-machine-area="${area}"]`)).toBeVisible();
}

async function waitForCompiledMachine(page: Page) {
  await expect(page.locator(".machine-v2-machine")).toBeVisible();
  await page.waitForFunction(() => document.querySelectorAll(".disassembly-row").length > 0, undefined, { timeout: 15_000 });
}

async function enterProgram(page: Page, code: string) {
  await waitForCompiledMachine(page);
  await showPane(page, "editor");
  const editor = page.getByLabel("Lua source editor");
  await editor.fill(code);
  await expect(page.locator(".editor-codemirror")).toHaveAttribute("data-code", code);
  await expect(page.locator(".timeline-current")).toHaveText("Step 00000");
  await expect(page.locator(".compile-diagnostic")).toHaveCount(0);
  await page.waitForTimeout(800);
  await expect(page.locator(".timeline-current")).toHaveText("Step 00000");
}

async function stepNumber(page: Page) {
  return Number((await page.locator(".timeline-current").innerText()).match(/(\d+)/)?.[1] ?? -1);
}

async function stepForward(page: Page, times = 1) {
  const button = page.getByRole("button", { name: "Step forward" });
  for (let index = 0; index < times; index++) {
    const before = await stepNumber(page);
    await expect(button).toBeEnabled();
    await button.click();
    await expect.poll(() => stepNumber(page), { timeout: 10_000 }).toBeGreaterThan(before);
  }
}

for (const viewport of VIEWPORTS) {
  test.describe(`Machine controls · ${viewport.label}`, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } });

    test("execution speed select adjusts Run speed and remains accessible", async ({ page }) => {
      await page.goto("/");
      await waitForCompiledMachine(page);
      await openPhoneOptions(page);
      const speed = page.getByLabel("Execution speed");
      await expect(speed).toBeVisible();
      await expect(speed).toHaveAccessibleName("Execution speed");
      await expect(speed).toHaveValue("10");
      await expect(speed.locator("option")).toHaveText(["1 Hz", "5 Hz", "10 Hz", "25 Hz", "50 Hz"]);
      await expect(page.locator(".speed-label")).toBeVisible();
      await expect(page.locator(".speed-label")).toHaveText("Speed 10 Hz");
      await expect(speed).toHaveAttribute("title", /10 Hz/);

      await speed.selectOption("25");
      await expect(speed).toHaveValue("25");
      await expect(page.locator(".speed-label")).toHaveText("Speed 25 Hz");
      await expect(speed).toHaveAttribute("title", /25 Hz/);
      await speed.focus();
      await expect(speed).toBeFocused();

      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(1);
    });

    test("context menu opens by mouse and keyboard, opens Reference, and restores focus", async ({ page }) => {
      await page.goto("/");
      await waitForCompiledMachine(page);
      await enterProgram(page, DEMO);
      await stepForward(page, 3);
      await showPane(page, "operation");

      const menu = page.getByRole("menu");
      const viewItem = page.getByRole("menuitem", { name: "View implementation" });
      const returnItem = page.getByRole("menuitem", { name: "Return to execution" });
      const opArea = page.locator(".machine-v2-operation");
      await expect(opArea).toBeVisible();

      const moreButton = page.locator(".machine-v2-area-operation").getByRole("button", { name: "More implementation actions" });
      await expect(moreButton).toBeVisible();
      await moreButton.click();
      await expect(menu).toBeVisible();
      await expect(page.getByRole("menuitem")).toHaveText(["View implementation", "Return to execution"]);
      await expect(viewItem).toBeFocused();
      await page.keyboard.press("ArrowDown");
      await expect(returnItem).toBeFocused();
      await page.keyboard.press("ArrowUp");
      await expect(viewItem).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(menu).toHaveCount(0);
      await expect(moreButton).toBeFocused();

      await opArea.click({ button: "right", position: { x: 12, y: 12 } });
      await expect(menu).toBeVisible();
      await expect(viewItem).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(menu).toHaveCount(0);

      await opArea.focus();
      await expect(opArea).toBeFocused();
      await page.keyboard.press("ContextMenu");
      await expect(menu).toBeVisible();
      await expect(viewItem).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(menu).toHaveCount(0);
      await expect(opArea).toBeFocused();

      await page.keyboard.press("Shift+F10");
      await expect(menu).toBeVisible();
      await expect(viewItem).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(menu).toHaveCount(0);
      await expect(opArea).toBeFocused();

      await page.keyboard.press("ContextMenu");
      await expect(viewItem).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(page.locator(".reference-pane")).toBeVisible({ timeout: 20_000 });
      await expect(page.locator('.main-view-tabs [aria-current="page"]')).toHaveText("Explore · Reference");

      await page.locator(".main-view-tabs").getByRole("button", { name: "Machine", exact: true }).click();
      await expect(page.locator(".machine-v2-machine")).toBeVisible();
      await showPane(page, "operation");
      const opAreaAgain = page.locator(".machine-v2-operation");
      await opAreaAgain.focus();
      await page.keyboard.press("ContextMenu");
      await expect(menu).toBeVisible();
      await returnItem.click();
      await expect(menu).toHaveCount(0);
      await expect(opAreaAgain).toBeFocused();

      await showPane(page, "objects");
      const objectArea = page.locator(".machine-v2-object-pane");
      await objectArea.focus();
      await page.keyboard.press("ContextMenu");
      await expect(menu).toBeVisible();
      await expect(viewItem).toBeVisible();
      await expect(page.getByRole("menuitem", { name: "Inspect object" })).toBeVisible();
      await expect(page.getByRole("menuitem", { name: "Return to execution" })).toBeVisible();
      await page.locator(".brand").click();
      await expect(menu).toHaveCount(0);

      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(1);
    });

    test("suspended coroutine can be inspected without moving live execution", async ({ page }) => {
      await page.goto("/");
      await waitForCompiledMachine(page);
      await enterProgram(page, COROUTINE);
      await showPane(page, "calls");

      const threadSelect = page.getByLabel("Inspect thread", { exact: true });
      await expect(threadSelect).toBeVisible();
      const hasSuspended = async () => (await threadSelect.locator("option").allTextContents())
        .some((text) => text.includes("yield") && !text.includes("active"));
      const stepButton = page.getByRole("button", { name: "Step forward" });
      for (let index = 0; index < 80 && !(await hasSuspended()); index++) {
        const before = await stepNumber(page);
        await expect(stepButton).toBeEnabled();
        await stepButton.click();
        await expect.poll(() => stepNumber(page), { timeout: 10_000 }).toBeGreaterThan(before);
        await page.waitForTimeout(60);
      }
      await expect.poll(hasSuspended, { timeout: 5_000 }).toBe(true);

      const liveStep = await page.locator(".timeline-current").innerText();
      const liveStrip = await page.locator(".machine-v2-position-strip").innerText();
      const activeFrames = await page.locator(".machine-v2-frame-list").innerText();
      const activeRegisters = await page.locator(".machine-v2-register-table").innerText();

      const options = threadSelect.locator("option");
      let suspendedValue: string | null = null;
      for (let index = 0; index < await options.count(); index++) {
        const text = await options.nth(index).innerText();
        if (text.includes("yield") && !text.includes("active")) {
          suspendedValue = await options.nth(index).getAttribute("value");
          break;
        }
      }
      expect(suspendedValue).toBeTruthy();
      await threadSelect.selectOption(suspendedValue!);

      const threadBar = page.locator(".machine-v2-thread-bar");
      await expect(threadBar).toBeVisible();
      await expect(threadBar).toContainText("inspection only · live execution unchanged");
      await expect(page.locator(".machine-v2-position-strip")).toContainText(/PC \d+/);
      await expect(page.locator(".machine-v2-frame-list")).not.toHaveText(activeFrames);
      const suspendedFrames = await page.locator(".machine-v2-frame-list").innerText();
      expect(suspendedFrames).not.toBe(activeFrames);
      const suspendedRegisters = await page.locator(".machine-v2-register-table").innerText();
      expect(suspendedRegisters).not.toBe(activeRegisters);
      await expect(page.locator(".machine-v2-register-table")).toContainText("42");
      await expect(page.locator(".machine-v2-frame-list")).toContainText("PC");
      await expect(page.locator(".timeline-current")).toHaveText(liveStep);
      expect(await page.locator(".machine-v2-position-strip").innerText()).toBe(liveStrip);

      await threadBar.getByRole("button", { name: "Return to active thread" }).click();
      await expect(threadBar).toHaveCount(0);
      await expect(threadSelect).toHaveValue("");
      expect(await page.locator(".machine-v2-frame-list").innerText()).toBe(activeFrames);
      await expect(page.locator(".timeline-current")).toHaveText(liveStep);
      expect(await page.locator(".machine-v2-position-strip").innerText()).toBe(liveStrip);

      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(1);
    });
  });
}

async function openPhoneOptions(page: Page) {
  const toggle = page.getByRole("button", { name: "Options", exact: true });
  if (await toggle.count() && (await toggle.getAttribute("aria-expanded")) === "false") await toggle.click();
}
