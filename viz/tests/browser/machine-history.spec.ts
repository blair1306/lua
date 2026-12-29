import { expect, test, type Page } from "@playwright/test";

const PROGRAM = `local t = { x = 0 }
for i = 1, 25 do
  t.x = i
  t[i] = i * 2
end
return t.x`;

const VIEWPORTS = [
  { label: "desktop 1440x900", width: 1440, height: 900 },
  { label: "narrow 730x705", width: 730, height: 705 },
] as const;

async function showEditor(page: Page) {
  const tab = page.locator(".machine-v2-narrow-tabs").getByRole("tab", { name: "Lua", exact: true });
  if (await tab.isVisible()) await tab.click();
  await expect(page.locator('[data-machine-area="editor"]')).toBeVisible();
}

async function waitForCompiledMachine(page: Page) {
  await expect(page.locator(".machine-v2-machine")).toBeVisible();
  await page.waitForFunction(() => document.querySelectorAll(".disassembly-row").length > 0, undefined, { timeout: 15_000 });
}

async function enterProgram(page: Page, code: string) {
  await waitForCompiledMachine(page);
  await showEditor(page);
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

async function stepForward(page: Page, times: number) {
  const button = page.getByRole("button", { name: "Step forward" });
  for (let index = 0; index < times; index++) {
    const before = await stepNumber(page);
    await expect(button).toBeEnabled();
    await button.click();
    await expect.poll(() => stepNumber(page), { timeout: 10_000, intervals: [10, 25, 50, 100] }).toBeGreaterThan(before);
  }
}

for (const viewport of VIEWPORTS) {
  test.describe(`Machine history · ${viewport.label}`, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } });

    test("retained changes and events page, filter, browse and explicitly seek to a change", async ({ page }) => {
      test.setTimeout(90_000);
      await page.goto("/");
      await enterProgram(page, PROGRAM);
      await stepForward(page, 80);
      const liveStep = await stepNumber(page);
      expect(liveStep).toBe(80);

      const changesPanel = page.locator(".machine-v2-changes");
      if (await changesPanel.isHidden()) await page.getByRole("button", { name: /Show history and inspectors/ }).click();
      await changesPanel.locator(".machine-v2-changes-tabs").getByRole("tab", { name: /^Changes/ }).click();
      const changePanel = page.locator(".machine-v2-tabpanel:not([hidden])");
      const changeRows = changePanel.locator(".machine-v2-change-row");
      await expect(changeRows.first()).toBeVisible({ timeout: 15_000 });
      const loadOlderChanges = changePanel.getByRole("button", { name: "Load older" });
      await expect(loadOlderChanges).toBeEnabled({ timeout: 15_000 });
      await expect(changePanel.locator(".machine-v2-availability-notices")).toContainText("Retained range: steps");
      await expect(changePanel.locator(".machine-v2-availability-notices")).toContainText("recorded");
      const initialChangeCount = await changeRows.count();
      expect(initialChangeCount).toBeGreaterThan(0);
      await loadOlderChanges.click();
      await expect.poll(() => changeRows.count(), { timeout: 15_000 }).toBeGreaterThan(initialChangeCount);

      await changesPanel.locator(".machine-v2-changes-tabs").getByRole("tab", { name: /^Events/ }).click();
      const eventPanel = page.locator(".machine-v2-tabpanel:not([hidden])");
      const eventRows = eventPanel.locator(".machine-v2-event-row");
      await expect(eventRows.first()).toBeVisible({ timeout: 15_000 });
      const loadOlderEvents = eventPanel.getByRole("button", { name: "Load older" });
      await expect(loadOlderEvents).toBeEnabled({ timeout: 15_000 });
      await expect(eventPanel.locator(".machine-v2-availability-notices")).toContainText("Retained range: steps 0–80");
      const initialEventCount = await eventRows.count();
      expect(initialEventCount).toBeGreaterThan(0);
      await loadOlderEvents.click();
      await expect.poll(() => eventRows.count(), { timeout: 15_000 }).toBeGreaterThan(initialEventCount);

      const stepBeforeBrowse = await page.locator(".timeline-current").innerText();
      const messageBeforeBrowse = await page.locator(".timeline-event").innerText();
      const browse = eventRows.first().locator(".machine-v2-event-browse");
      await browse.click();
      await expect(browse).toHaveAttribute("aria-pressed", "true");
      await expect(eventRows.first()).toHaveClass(/machine-v2-event-row-selected/);
      await expect(page.locator(".timeline-current")).toHaveText(stepBeforeBrowse);
      await expect(page.locator(".timeline-event")).toHaveText(messageBeforeBrowse);

      const kindFilter = page.getByLabel("Filter events by kind");
      await kindFilter.selectOption("vm.fetch");
      await expect.poll(async () => {
        const count = await eventRows.count();
        if (count === 0) return false;
        const texts = await eventRows.allInnerTexts();
        return texts.every((text) => text.includes("vm.fetch"));
      }, { timeout: 15_000 }).toBe(true);
      await expect(eventPanel.locator(".machine-v2-availability-notices")).toContainText(/Filtered events: \d+/);
      const filteredText = await eventPanel.locator(".machine-v2-availability-notices").innerText();
      const filteredTotal = Number(filteredText.match(/Filtered events: (\d+)/)?.[1] ?? 0);
      expect(filteredTotal).toBeGreaterThan(40);
      const filteredRows = eventRows;
      const filteredInitialCount = await filteredRows.count();
      expect(filteredInitialCount).toBeGreaterThan(0);
      const loadOlderFiltered = eventPanel.getByRole("button", { name: "Load older" });
      await expect(loadOlderFiltered).toBeEnabled({ timeout: 15_000 });
      await loadOlderFiltered.click();
      await expect.poll(() => filteredRows.count(), { timeout: 15_000 }).toBeGreaterThan(filteredInitialCount);
      const filteredAfterOlder = await filteredRows.allInnerTexts();
      expect(filteredAfterOlder.length).toBeGreaterThan(filteredInitialCount);
      expect(filteredAfterOlder.every((text) => text.includes("vm.fetch"))).toBe(true);

      // The hidden event list is unmounted. Its filter and paged history
      // must survive switching inspectors without moving the VM.
      await changesPanel.getByRole("tab", { name: /^Changes/ }).click();
      await expect(changesPanel.locator(".machine-v2-event-row")).toHaveCount(0);
      await changesPanel.getByRole("tab", { name: /^Events/ }).click();
      await expect(kindFilter).toHaveValue("vm.fetch");
      await expect(eventRows).toHaveCount(filteredAfterOlder.length);
      await expect(page.locator(".timeline-current")).toHaveText(stepBeforeBrowse);

      await eventPanel.getByRole("button", { name: "Clear filters" }).click();
      await expect(kindFilter).toHaveValue("");
      await expect.poll(() => eventRows.count(), { timeout: 15_000 }).toBeGreaterThan(0);
      const subjectRowText = (await eventRows.allInnerTexts()).find((text) => {
        const subject = Number(text.match(/subject (\d+)/)?.[1] ?? 0);
        return subject > 0;
      });
      expect(subjectRowText).toBeTruthy();
      const subject = subjectRowText!.match(/subject (\d+)/)![1];
      const subjectFilter = page.getByLabel("Filter events by subject");
      await subjectFilter.fill(subject);
      await expect.poll(async () => {
        const count = await eventRows.count();
        if (count === 0) return false;
        const texts = await eventRows.allInnerTexts();
        return texts.every((text) => text.includes(subject));
      }, { timeout: 15_000 }).toBe(true);
      await eventPanel.getByRole("button", { name: "Clear filters" }).click();
      await expect(subjectFilter).toHaveValue("");

      await changesPanel.locator(".machine-v2-changes-tabs").getByRole("tab", { name: /^Changes/ }).click();
      const firstGroup = changePanel.locator(".machine-v2-change-group").first();
      await expect(firstGroup).toBeVisible({ timeout: 15_000 });
      const heading = await firstGroup.locator(".machine-v2-change-group-head h3").innerText();
      const stepMatches = [...heading.matchAll(/step\s+(\d+)/gi)];
      const targetStep = Number(stepMatches.at(-1)?.[1] ?? NaN);
      expect(Number.isFinite(targetStep)).toBe(true);
      expect(targetStep).toBeLessThan(liveStep);
      await firstGroup.locator(".machine-v2-go-change").first().click();
      await expect(page.locator(".timeline-current")).toHaveText(`Step ${String(targetStep).padStart(5, "0")}`, { timeout: 15_000 });
      const status = page.locator(".machine-v2-history-status");
      await expect(status).toContainText(`Go to change arrived at step ${targetStep}`, { timeout: 15_000 });
      await expect(status).toContainText("change resolved");
      await expect(changePanel.locator(".machine-v2-change-row-selected")).toBeVisible({ timeout: 15_000 });

      const forwardStep = Math.min(80, targetStep + 10);
      expect(forwardStep).toBeGreaterThan(targetStep);
      await page.getByLabel("Execution timeline").evaluate((element, value) => {
        const input = element as HTMLInputElement;
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
        setter?.call(input, String(value));
        input.dispatchEvent(new Event("input", { bubbles: true }));
        input.dispatchEvent(new Event("change", { bubbles: true }));
      }, forwardStep);
      await expect(page.locator(".timeline-current")).toHaveText(`Step ${String(forwardStep).padStart(5, "0")}`, { timeout: 15_000 });
      await expect(changePanel.locator(".machine-v2-notice-gap")).toContainText("History gap", { timeout: 15_000 });
      await expect(changePanel.locator(".machine-v2-notice-gap")).toContainText("steps");
      await expect(changePanel.locator(".machine-v2-notice-unavailable")).toHaveCount(0);
      await expect(changePanel.locator(".machine-v2-change-row").first()).toBeVisible({ timeout: 15_000 });

      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(1);
    });
  });
}
