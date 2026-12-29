import { expect, test, type Page } from "@playwright/test";

const GC_COLLECTION = `local weak = setmetatable({}, { __mode = "v" })
local item = { tag = 7351 }
local hold = item
weak.slot = item
item = nil
hold = 0
local after = 1
return weak`;

const GC_COLLECTGARBAGE_VARIANT = `local bank = setmetatable({}, { __mode = "v" })
local payload = { amount = 9127 }
local anchor = payload
bank.entry = payload
payload = nil
anchor = 0
local marker = 1
collectgarbage("collect")
local check = bank.entry
return check`;

const PROTOTYPE_BROWSE = `local function add(a, b)
  return a + b
end
local function scale(x)
  return x * 2
end
local result = add(3, 4)
return scale(result)`;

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
  const tab = page.locator(".machine-v2-narrow-tabs").getByRole("tab", {
    name: PANE_TABS[area],
    exact: true,
  });
  if (await tab.isVisible()) await tab.click();
  await expect(page.locator(`[data-machine-area="${area}"]`)).toBeVisible();
}

async function waitForCompiledMachine(page: Page) {
  await expect(page.locator(".machine-v2-machine")).toBeVisible();
  await page.waitForFunction(
    () => document.querySelectorAll(".disassembly-row").length > 0,
    undefined,
    { timeout: 15_000 },
  );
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

async function stepUntilLine(page: Page, line: number, maxSteps = 80) {
  for (let index = 0; index < maxSteps; index++) {
    if (await page.locator(`.machine-v2-position-strip [data-live-line="${line}"]`).count()) return;
    await stepForward(page);
  }
  throw new Error(`Position did not reach line ${line} within ${maxSteps} VM steps`);
}

function registerRow(page: Page, register: number) {
  return page.locator(".machine-v2-register-row").filter({
    has: page.locator("code[role=\"cell\"]", { hasText: new RegExp(`^R${register}$`) }),
  }).first();
}

async function registerValue(page: Page, register: number) {
  return registerRow(page, register).locator("button.machine-v2-register-value").innerText();
}

async function selectRegister(page: Page, register: number) {
  await showPane(page, "calls");
  await registerRow(page, register).locator("button.machine-v2-register-value").click();
}

function objectSection(page: Page, title: string) {
  return page.locator(`.machine-v2-object-pane .machine-v2-section:has(h3:text-is("${title}"))`);
}

async function selectedObjectId(page: Page) {
  await showPane(page, "objects");
  const id = page.locator(".machine-v2-object-pane .machine-v2-object-id");
  await expect(id).toBeVisible({ timeout: 10_000 });
  return id.innerText();
}

async function openMainView(page: Page, name: "Machine" | "GC") {
  const nav = page.getByRole("navigation", { name: "Workspace view" });
  if (name === "GC") await nav.locator("summary").click();
  await nav.getByRole("button", { name: name === "GC" ? /^GC\b/ : /^Machine$/ }).click();
}

function parsePointer(text: string) {
  const match = text.match(/@0x([0-9a-f]+)/i);
  if (!match) throw new Error(`Expected a pointer, received: ${text}`);
  return Number.parseInt(match[1], 16);
}

function paddedAddress(address: number) {
  return `@0x${address.toString(16).padStart(8, "0")}`;
}

for (const viewport of VIEWPORTS) {
  test.describe(`Machine GC and inspection acceptance · ${viewport.label}`, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } });

    test("Collection distinguishes weak clearing and reclamation while a pinned inspector is open", async ({ page }) => {
      test.setTimeout(90_000);
      await page.goto("/");
      await waitForCompiledMachine(page);
      await enterProgram(page, GC_COLLECTION);

      // Pause before `item = nil`: both strong references and the weak entry exist.
      await stepUntilLine(page, 5);
      await showPane(page, "calls");
      await expect(registerRow(page, 0)).toContainText("weak");
      await expect(registerRow(page, 1)).toContainText("item");
      await expect(registerRow(page, 2)).toContainText("hold");
      const weakPointerText = await registerValue(page, 0);
      const targetPointerText = await registerValue(page, 1);
      const holdPointerText = await registerValue(page, 2);
      expect(targetPointerText).toMatch(/^@0x[0-9a-f]+$/);
      expect(targetPointerText).toBe(holdPointerText);
      expect(weakPointerText).not.toBe(targetPointerText);
      const weakAddress = parsePointer(weakPointerText);
      const targetAddress = parsePointer(targetPointerText);
      const targetDisplay = paddedAddress(targetAddress);

      // Inspect the weak-value table first: its slot points at the same object through a weak edge.
      await selectRegister(page, 0);
      const weakId = await selectedObjectId(page);
      await expect(page.locator(".machine-v2-object-meta")).toContainText("weak values");
      await expect(objectSection(page, "Typed contents")).toContainText("string \"slot\"");
      await expect(objectSection(page, "Typed contents")).toContainText(targetDisplay);
      await expect(objectSection(page, "References")).toContainText("weak edge");
      await expect(objectSection(page, "References")).toContainText(targetDisplay);

      // Pin the target object in ObjectPane while it is strongly held.
      await selectRegister(page, 1);
      const targetId = await selectedObjectId(page);
      expect(targetId).not.toBe(weakId);
      await expect(page.locator(".machine-v2-object-pane")).toContainText(targetDisplay);
      await expect(objectSection(page, "Retaining path")).toContainText("verified");
      await expect(objectSection(page, "Retaining path").locator(".machine-v2-root-path")).toBeVisible();
      await expect(objectSection(page, "Frame references and aliases")).toContainText("R1 (item)");
      await expect(objectSection(page, "Frame references and aliases")).toContainText("R2 (hold)");
      await expect(objectSection(page, "Typed contents")).toContainText("string \"tag\"");
      await expect(objectSection(page, "Typed contents")).toContainText("integer 7351");

      // Removing one strong alias leaves the other; the pinned inspection keeps following the object.
      await stepForward(page);
      await expect(page.locator(".machine-v2-position-strip")).toContainText("line 6");
      await expect(page.locator(".machine-v2-object-id")).toHaveText(targetId);
      await expect(objectSection(page, "Frame references and aliases")).toContainText("R2 (hold)");
      await expect(objectSection(page, "Frame references and aliases")).not.toContainText("R1 (item)");
      await expect(objectSection(page, "Retaining path")).toContainText("verified");

      // Remove the last strong path. The pinned inspector still shows the live table, but no verified strong path remains.
      await stepForward(page);
      await expect(page.locator(".machine-v2-position-strip")).toContainText("line 7");
      await expect(page.locator(".machine-v2-object-id")).toHaveText(targetId);
      await expect(objectSection(page, "Typed contents")).toContainText("integer 7351");
      await expect(objectSection(page, "Retaining path")).toContainText("no verified path");
      await expect(objectSection(page, "Retaining path")).toContainText("No verified retaining path supplied");
      const stepBeforeGc = await stepNumber(page);

      // GC view lists the object as live before collection.
      await openMainView(page, "GC");
      await expect(page.locator(".gc-inspector")).toBeVisible({ timeout: 15_000 });
      await expect(page.locator(".gc-state-strip span")).toHaveCount(9);
      await expect(page.locator(".gc-state-strip .gc-state-active")).toHaveCount(1);
      const gcObject = page.locator(`.gc-lists .gc-object[title^="@0x${targetAddress.toString(16)} "]`);
      await expect(gcObject).toHaveCount(1);

      // Drive real incremental collection with the explicit GC-step control and watch the live list drop the object.
      await openPhoneOptions(page);
      const unit = page.getByLabel("Step unit");
      await unit.selectOption("gc");
      await expect(page.locator(".step-unit-warning")).toHaveText("explicit GC action");
      const stepButton = page.getByRole("button", { name: "Step forward" });
      const gcInspectorText = () => page.locator(".gc-inspector").innerText();
      let stepsUsed = 0;
      for (; stepsUsed < 24; stepsUsed++) {
        const before = await gcInspectorText();
        await expect(stepButton).toBeEnabled();
        await stepButton.click();
        await expect.poll(gcInspectorText, { timeout: 10_000 }).not.toBe(before);
        if (await gcObject.count() === 0) break;
      }
      expect(await gcObject.count(), `object remained in GC lists after ${stepsUsed} explicit GC steps`).toBe(0);
      await expect(page.locator(".gc-inspector summary")).toContainText(/GC ·/);

      // Return to the Machine. Advancing one VM instruction refreshes the still-pinned inspector:
      // the worker reports the same object identity as freed, proving the inspector did not retain it.
      await openMainView(page, "Machine");
      await expect(page.locator(".machine-v2-machine")).toBeVisible();
      await unit.selectOption("instruction");
      await stepForward(page);
      await expect(page.locator(".timeline-current")).not.toHaveText(`Step ${String(stepBeforeGc).padStart(5, "0")}`);
      await expect(page.locator(".machine-v2-object-pane")).toContainText("Object inspection unavailable", { timeout: 15_000 });
      await expect(page.locator(".machine-v2-object-pane")).toContainText(targetId);
      await expect(page.locator(".machine-v2-object-pane")).toContainText("was freed at step");
      await expect(page.locator(".machine-v2-object-pane")).toContainText("no longer inspectable");

      // Changes must report weak-entry clearing and object reclamation as separate typed records, in GC order.
      const changesPanel = page.locator(".machine-v2-changes");
      if (await changesPanel.isHidden()) await page.getByRole("button", { name: /Show history and inspectors/ }).click();
      await changesPanel.locator(".machine-v2-changes-tabs").getByRole("tab", { name: /^Changes/ }).click();
      const weakChange = changesPanel.locator(".machine-v2-change-object").filter({ hasText: "weak value cleared" }).first();
      await expect(weakChange).toBeVisible({ timeout: 15_000 });
      await expect(weakChange).toContainText("weak-clear");
      await expect(weakChange).toContainText(targetDisplay);
      await expect(weakChange).toContainText("nil");
      const freeChange = changesPanel.locator(".machine-v2-change-free").filter({ hasText: targetId }).first();
      await expect(freeChange).toBeVisible();
      await expect(freeChange).toContainText(targetId);
      const changeRows = await changesPanel.locator(".machine-v2-change-row").allInnerTexts();
      const weakIndex = changeRows.findIndex((text) => text.includes("weak value cleared"));
      const freeIndex = changeRows.findIndex((text) => /\bfree\b/i.test(text) && text.includes(targetId));
      expect(weakIndex).toBeGreaterThanOrEqual(0);
      expect(freeIndex).toBeGreaterThan(weakIndex);

      // Selecting the weak-clear change focuses the weak table; the cleared entry is now absent.
      await weakChange.click();
      await expect.poll(() => selectedObjectId(page)).toBe(weakId);
      await expect(page.locator(".machine-v2-object-meta")).toContainText("weak values");
      await expect(objectSection(page, "Typed contents")).not.toContainText("string \"slot\"");
      await expect(objectSection(page, "Typed contents")).not.toContainText(targetDisplay);

      // Events expose weak clearing and reclamation as distinct filterable kinds on the same subject/aux addresses.
      await changesPanel.locator(".machine-v2-changes-tabs").getByRole("tab", { name: /^Events/ }).click();
      const eventPanel = page.locator(".machine-v2-tabpanel:not([hidden])");
      await expect(eventPanel.locator(".machine-v2-event-row").first()).toBeVisible({ timeout: 15_000 });
      const kindFilter = page.getByLabel("Filter events by kind");
      const kindOptions = await kindFilter.locator("option").allTextContents();
      expect(kindOptions).toContain("gc.weak-clear-value");
      expect(kindOptions).toContain("gc.sweep-free");
      expect(kindOptions).toContain("alloc.free");

      await kindFilter.selectOption("gc.weak-clear-value");
      const weakRows = eventPanel.locator(".machine-v2-event-row");
      await expect(weakRows.first()).toBeVisible();
      await expect(weakRows.first()).toContainText("gc.weak-clear-value");
      await expect(weakRows.first()).toContainText(`subject ${weakAddress}`);
      await expect(weakRows.first()).toContainText(`aux ${targetAddress}`);

      await kindFilter.selectOption("gc.sweep-free");
      await page.getByLabel("Filter events by subject").fill(String(targetAddress));
      await expect(eventPanel.locator(".machine-v2-event-row").first()).toBeVisible();
      await expect(eventPanel.locator(".machine-v2-event-row").first()).toContainText("gc.sweep-free");
      await expect(eventPanel.locator(".machine-v2-event-row").first()).toContainText(`subject ${targetAddress}`);

      await eventPanel.getByRole("button", { name: "Clear filters" }).click();
      await kindFilter.selectOption("alloc.free");
      await expect(eventPanel.locator(".machine-v2-event-row").first()).toBeVisible();
      await expect(eventPanel.locator(".machine-v2-event-row").first()).toContainText("alloc.free");
    });

    test("collectgarbage with changed names and values still clears the weak entry and reclaims the object", async ({ page }) => {
      test.setTimeout(90_000);
      await page.goto("/");
      await waitForCompiledMachine(page);
      await enterProgram(page, GC_COLLECTGARBAGE_VARIANT);

      await stepUntilLine(page, 5);
      await showPane(page, "calls");
      await expect(registerRow(page, 0)).toContainText("bank");
      await expect(registerRow(page, 1)).toContainText("payload");
      await expect(registerRow(page, 2)).toContainText("anchor");
      const bankAddress = parsePointer(await registerValue(page, 0));
      const targetAddress = parsePointer(await registerValue(page, 1));
      expect(parsePointer(await registerValue(page, 2))).toBe(targetAddress);
      const targetDisplay = paddedAddress(targetAddress);

      await selectRegister(page, 1);
      const targetId = await selectedObjectId(page);
      await expect(objectSection(page, "Typed contents")).toContainText("string \"amount\"");
      await expect(objectSection(page, "Typed contents")).toContainText("integer 9127");
      await expect(objectSection(page, "Retaining path")).toContainText("verified");

      await stepForward(page, 2);
      await expect(page.locator(".machine-v2-position-strip")).toContainText("line 7");
      await expect(page.locator(".machine-v2-object-id")).toHaveText(targetId);
      await expect(objectSection(page, "Retaining path")).toContainText("no verified path");

      // Running collectgarbage("collect") from the program drives a full collection deterministically.
      await stepUntilLine(page, 9);
      await expect(page.locator(".machine-v2-object-pane")).toContainText("Object inspection unavailable", { timeout: 15_000 });
      await expect(page.locator(".machine-v2-object-pane")).toContainText(targetId);
      await expect(page.locator(".machine-v2-object-pane")).toContainText("was freed at step");
      await expect(page.locator(".machine-v2-object-pane")).toContainText("no longer inspectable");

      await openMainView(page, "GC");
      await expect(page.locator(".gc-inspector")).toBeVisible({ timeout: 15_000 });
      const gcObject = page.locator(`.gc-lists .gc-object[title^="@0x${targetAddress.toString(16)} "]`);
      await expect(gcObject).toHaveCount(0);
      await openMainView(page, "Machine");
      await expect(page.locator(".machine-v2-machine")).toBeVisible();

      const changesPanel = page.locator(".machine-v2-changes");
      if (await changesPanel.isHidden()) await page.getByRole("button", { name: /Show history and inspectors/ }).click();
      await changesPanel.locator(".machine-v2-changes-tabs").getByRole("tab", { name: /^Changes/ }).click();
      const weakChange = changesPanel.locator(".machine-v2-change-object").filter({ hasText: "weak-clear-value" }).first();
      await expect(weakChange).toBeVisible({ timeout: 15_000 });
      await expect(weakChange).toContainText(targetDisplay);

      await changesPanel.locator(".machine-v2-changes-tabs").getByRole("tab", { name: /^Events/ }).click();
      const eventPanel = page.locator(".machine-v2-tabpanel:not([hidden])");
      await expect(eventPanel.locator(".machine-v2-event-row").first()).toBeVisible({ timeout: 15_000 });
      const kindFilter = page.getByLabel("Filter events by kind");
      await kindFilter.selectOption("gc.weak-clear-value");
      await expect(eventPanel.locator(".machine-v2-event-row").first()).toContainText("gc.weak-clear-value");
      await expect(eventPanel.locator(".machine-v2-event-row").first()).toContainText(`subject ${bankAddress}`);
      await expect(eventPanel.locator(".machine-v2-event-row").first()).toContainText(`aux ${targetAddress}`);
      await kindFilter.selectOption("gc.sweep-free");
      await page.getByLabel("Filter events by subject").fill(String(targetAddress));
      await expect(eventPanel.locator(".machine-v2-event-row").first()).toBeVisible();
      await expect(eventPanel.locator(".machine-v2-event-row").first()).toContainText("gc.sweep-free");
      await expect(eventPanel.locator(".machine-v2-event-row").first()).toContainText(`subject ${targetAddress}`);
    });

    test("browsing another prototype while paused keeps the live PC and frame fixed", async ({ page }) => {
      test.setTimeout(90_000);
      await page.goto("/");
      await waitForCompiledMachine(page);
      await enterProgram(page, PROTOTYPE_BROWSE);

      // Pause inside the first nested function so the live frame belongs to a child prototype.
      await showPane(page, "calls");
      const frames = page.locator(".machine-v2-frame-list .machine-v2-frame");
      const liveFrame = page.locator(".machine-v2-frame-list .machine-v2-frame-live");
      for (let index = 0; index < 80; index++) {
        if (await frames.count() >= 2 && await liveFrame.count() === 1
            && (await liveFrame.innerText()).includes("child 0")) break;
        await stepForward(page);
      }
      await expect(liveFrame).toHaveCount(1);
      await expect(liveFrame).toContainText("child 0");
      const frameCountBefore = await frames.count();
      expect(frameCountBefore).toBeGreaterThanOrEqual(2);

      const stepBefore = await stepNumber(page);
      const positionBefore = (await page.locator(".machine-v2-position-strip").innerText()).replace(/\s+/g, " ");
      const livePc = Number(positionBefore.match(/\bPC (\d+)/)?.[1] ?? -1);
      const liveLine = Number(positionBefore.match(/\bline (\d+)/)?.[1] ?? -1);
      expect(livePc).toBeGreaterThanOrEqual(0);
      expect(liveLine).toBeGreaterThan(0);
      const liveFrameText = (await liveFrame.innerText()).replace(/\s+/g, " ");
      const liveFramePc = liveFrameText.match(/\bPC (\d+)/)?.[0] ?? "";
      expect(liveFramePc).not.toBe("");
      const register0Before = await registerValue(page, 0);
      const register1Before = await registerValue(page, 1);
      const liveThread = page.locator(".machine-live-thread");
      const threadBefore = await liveThread.innerText();

      await showPane(page, "instructions");
      const protoSelect = page.getByLabel("Viewed prototype");
      await expect(protoSelect).toBeVisible();
      const options = await protoSelect.locator("option").evaluateAll((nodes) =>
        nodes.map((node) => ({ value: (node as HTMLOptionElement).value, text: (node.textContent ?? "").trim() })));
      const currentValue = await protoSelect.inputValue();
      const other = options.find((option) => option.value !== currentValue && /child 1/i.test(option.text))
        ?? options.find((option) => option.value !== currentValue);
      expect(other, "another compiled prototype is available to inspect").toBeTruthy();
      const headerBefore = await page.locator(".machine-v2-bytecode-head").innerText();

      await protoSelect.selectOption(other!.value);
      await expect(protoSelect).toHaveValue(other!.value);
      const otherName = other!.text.replace(/^[·\s]+/, "");
      await expect(page.locator(".machine-v2-bytecode-head")).toContainText(otherName);
      expect(await page.locator(".machine-v2-bytecode-head").innerText()).not.toBe(headerBefore);
      await expect(page.locator(".disassembly-row").first()).toBeVisible();
      // The live PC belongs to the active prototype, not the inspected one.
      await expect(page.locator(".disassembly-row[data-live=\"true\"]")).toHaveCount(0);

      // Live execution position and frame remain fixed while the other prototype is browsed.
      expect(await stepNumber(page)).toBe(stepBefore);
      const positionAfter = (await page.locator(".machine-v2-position-strip").innerText()).replace(/\s+/g, " ");
      expect(positionAfter).toContain(`line ${liveLine}`);
      expect(positionAfter).toContain(`PC ${livePc}`);
      expect(threadBefore).toMatch(/^thread (main|@0x[0-9a-f]+)$/);
      await expect(liveThread).toHaveText(threadBefore);
      await showPane(page, "calls");
      await expect(frames).toHaveCount(frameCountBefore);
      await expect(liveFrame).toHaveCount(1);
      await expect(liveFrame).toContainText("child 0");
      await expect(liveFrame).toContainText(liveFramePc);
      expect(await registerValue(page, 0)).toBe(register0Before);
      expect(await registerValue(page, 1)).toBe(register1Before);

      // Returning to the live prototype restores the live marker at the same PC.
      await showPane(page, "instructions");
      await protoSelect.selectOption(currentValue);
      await expect(page.locator(".disassembly-row[data-live=\"true\"]")).toHaveAttribute("data-pc", String(livePc));
      expect(await stepNumber(page)).toBe(stepBefore);
    });
  });
}

async function openPhoneOptions(page: Page) {
  const toggle = page.getByRole("button", { name: "Options", exact: true });
  if (await toggle.count() && (await toggle.getAttribute("aria-expanded")) === "false") await toggle.click();
}
