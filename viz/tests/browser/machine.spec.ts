import { expect, test, type Page } from "@playwright/test";

const DEMO = `local a = { x = 42 }
local b = a
b.x = 100
return a.x`;

const INDEPENDENT_TABLES = `local a = { x = 42 }
local b = { x = 42 }
b.x = 100
return a.x`;

const ARITHMETIC = `local a = 10
local b = 20
local c = a + b
return c`;

const METAMETHOD_ADD = `local mt = { __add = function(a, b) return 30 end }
local a = setmetatable({}, mt)
local b = setmetatable({}, mt)
local c = a + b
return c`;

const CLOSURES = `local function make()
  local x = 0
  return function() x = x + 1; return x end,
         function() return x end
end
local inc, get = make()
return inc(), get(), inc(), get()`;

const TABLE_KEYS = ["alpha", "beta", "gamma", "delta", "epsilon", "zeta", "eta", "theta"];
const TABLE_COLLISION = `local t = {}
${TABLE_KEYS.map((key, index) => `t["${key}"] = ${index + 1}`).join("\n")}
return t`;

const WATCH_BINDING = `local a = { x = 1 }
local b = a
b.x = 2
local c = { x = 3 }
b = c
return a.x`;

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
  { label: "medium 1280x800", width: 1280, height: 800 },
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
  const history = page.getByRole("button", { name: /Show history and inspectors/ });
  if (await history.isVisible()) await history.click();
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

async function stepBack(page: Page) {
  const before = await stepNumber(page);
  const button = page.getByRole("button", { name: "Step back" });
  await expect(button).toBeEnabled();
  await button.click();
  await expect.poll(() => stepNumber(page), { timeout: 10_000 }).toBeLessThan(before);
}

async function currentOpcode(page: Page) {
  const locator = page.locator(".machine-v2-opcode");
  if (await locator.count() === 0) return null;
  return (await locator.first().textContent())?.trim() ?? null;
}

async function stepUntil(page: Page, predicate: () => Promise<boolean>, maxSteps = 40) {
  const button = page.getByRole("button", { name: "Step forward" });
  for (let index = 0; index < maxSteps; index++) {
    if (await predicate()) return;
    const before = await stepNumber(page);
    await expect(button).toBeEnabled();
    await button.click();
    await expect.poll(() => stepNumber(page), { timeout: 10_000 }).toBeGreaterThan(before);
  }
  throw new Error(`Step predicate was not met within ${maxSteps} VM steps`);
}

async function finishProgram(page: Page) {
  for (let guard = 0; guard < 40; guard++) {
    const event = await page.locator(".timeline-event").innerText();
    if (/Chunk completed|Finished at PC/.test(event)) return;
    const button = page.getByRole("button", { name: "Step forward" });
    if (await button.isDisabled()) break;
    const before = await stepNumber(page);
    await button.click();
    await page.waitForTimeout(180);
    const after = await stepNumber(page);
    if (after > before) await expect.poll(() => stepNumber(page), { timeout: 10_000 }).toBeGreaterThan(before);
  }
  await expect(page.locator(".timeline-event")).toContainText(/Chunk completed|Finished at PC/, { timeout: 10_000 });
}

async function returnedText(page: Page) {
  await showPane(page, "editor");
  const line = page.locator(".console-line.console-return");
  await expect(line).toBeVisible({ timeout: 10_000 });
  return line.innerText();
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

for (const viewport of VIEWPORTS) {
  test.describe(`Machine acceptance · ${viewport.label}`, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } });

    test("first visit opens Machine ready for the first step without auto execution", async ({ page }) => {
      await page.goto("/");
      await expect(page.locator(".machine-v2-machine")).toBeVisible();
      await expect(page.locator(".timeline-current")).toHaveText("Step 00000");
      await expect(page.locator(".main-view-tabs > button, .main-view-tabs summary")).toHaveText(["Machine", "Explore", "Learn"]);
      await expect(page.locator('.main-view-tabs [aria-current="page"]')).toHaveText("Machine");
      await expect(page.locator(".machine-status")).toHaveText("Ready");
      await expect(page.getByLabel("Choose an example")).toBeHidden();
      await expect(page.locator(".workspace-select")).toHaveCount(0);
      await expect(page.locator(".guide-pane, .guide-lesson, .study-grid, .lesson-actions")).toHaveCount(0);
      await expect(page.locator(".reference-pane, .source-pane, .compiler-tab")).toHaveCount(0);
      await openPhoneOptions(page);
      await expect(page.getByLabel("Step unit")).toHaveValue("instruction");
      await expect(page.getByLabel("Step unit").locator("option")).toHaveText([
        "Instruction", "Lua line", "Captured event", "GC step",
      ]);
      await expect(page.getByRole("button", { name: "Step back" })).toBeDisabled();
      await expect(page.getByRole("button", { name: "Step forward" })).toBeEnabled();
      const run = page.locator(".execution-controls button.primary-button, .phone-transport button.primary-button");
      await expect(run).toHaveText("Run");
      await expect(run).toHaveClass(/primary-button/);
      await expect(page.locator(".editor-codemirror")).toHaveAttribute("data-code", DEMO);
      if (viewport.width <= 820) {
        await expect(page.locator(".machine-v2-narrow-tabs [aria-selected=true]")).toHaveText("Source");
        await expect(page.locator(".machine-v2-area-editor")).toBeVisible();
      }

      await showPane(page, "instructions");
      await expect(page.locator(".machine-v2-bytecode-head")).toContainText(/\d+ instructions/, { timeout: 15_000 });
      await expect(page.locator(".disassembly-row")).toHaveCount(9);
      await expect(page.locator(".disassembly-row").first().locator(".disasm-opcode")).toHaveText("VARARGPREP");

      await page.waitForTimeout(600);
      await expect(page.locator(".timeline-current")).toHaveText("Step 00000");
      await expect(page.locator(".console-line.console-return")).toHaveCount(0);

      if (viewport.width <= 820) {
        await expect(page.locator(".machine-v2-narrow-tabs")).toBeVisible();
        await expect(page.locator(".machine-v2-narrow-tabs [role=tab]")).toHaveText([
          "Source", "Code", "State", "Effects", "Heap",
        ]);
      } else {
        await expect(page.locator(".machine-v2-narrow-tabs")).toBeHidden();
      }
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(1);
    });

    test("shared table aliases mutate, reverse, and independent tables keep separate values", async ({ page }) => {
      await page.goto("/");
      await waitForCompiledMachine(page);
      await enterProgram(page, DEMO);
      await stepForward(page, 4);

      await showPane(page, "objects");
      const automaticallyInspectedId = await selectedObjectId(page);
      await expect(page.locator(".machine-diagram")).toContainText(automaticallyInspectedId);
      const heapGraphToggle = page.getByText("Explore heap references", { exact: true });
      await expect(heapGraphToggle).toBeVisible();
      await heapGraphToggle.click();
      await expect(page.locator(".heap-graph")).toContainText("observed root");
      const movableNode = page.locator(".heap-graph-node").first();
      await movableNode.focus();
      const priorPosition = await movableNode.getAttribute("style");
      await page.keyboard.press("ArrowRight");
      await expect(movableNode).not.toHaveAttribute("style", priorPosition ?? "");
      await showPane(page, "calls");
      const row0 = registerRow(page, 0);
      const row1 = registerRow(page, 1);
      await expect(row0).toContainText("a");
      await expect(row1).toContainText("b");
      const address0 = await registerValue(page, 0);
      const address1 = await registerValue(page, 1);
      expect(address0).toMatch(/^@0x[0-9a-f]+$/);
      expect(address1).toBe(address0);
      await expect(row0).toContainText("table");
      await expect(row1).toContainText("table");

      await registerRow(page, 0).locator("button.machine-v2-register-value").click();
      const sharedId = await selectedObjectId(page);
      expect(sharedId).toBe(automaticallyInspectedId);
      await expect(page.locator(".machine-diagram")).toContainText("Stack / registers");
      await expect(page.locator(".machine-diagram")).toContainText(sharedId);
      await expect(page.locator(".machine-diagram")).toContainText("integer: 42");
      await expect(objectSection(page, "Frame references and aliases")).toContainText("R0 (a)");
      await expect(objectSection(page, "Frame references and aliases")).toContainText("R1 (b)");
      await expect(objectSection(page, "Typed contents")).toContainText("string \"x\"");
      await expect(objectSection(page, "Typed contents")).toContainText("integer 42");

      await selectRegister(page, 1);
      await expect(page.locator(".machine-v2-object-id")).toHaveText(sharedId);
      await expect(objectSection(page, "Frame references and aliases")).toContainText("R0 (a)");
      await expect(objectSection(page, "Frame references and aliases")).toContainText("R1 (b)");

      await stepForward(page, 1);
      await expect(page.locator(".timeline-current")).toHaveText("Step 00005");
      await showPane(page, "operation");
      await expect(page.locator(".machine-v2-opcode")).toHaveText("SETFIELD");
      const operation = page.locator(".machine-v2-operation");
      const effects = page.locator(".instruction-visual").getByRole("region", { name: "Recorded effects" });
      await expect(effects).toBeVisible();
      await expect(effects).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      await expect(effects).toContainText("integer 42 → integer 100");
      await effects.getByRole("button", { name: "table field x changed", exact: true }).click();
      await expect(page.locator(".timeline-current")).toHaveText("Step 00005");
      await expect(page.locator(".machine-v2-object-id")).toHaveText(sharedId);
      await expect(operation).toContainText("OP_SETFIELD");
      await expect(operation).toContainText("PC 5");
      await expect(operation).toContainText("line 3");
      await expect(operation).toContainText("table field x changed");
      await expect(operation).toContainText("integer 42 → integer 100");
      await expect(page.locator(".machine-v2-changes")).toContainText("table field x changed");
      await expect(page.locator(".machine-v2-changes")).toContainText("integer 42 → integer 100");
      await expect(page.locator(".machine-v2-latest-change")).toContainText("table field x changed");
      await expect(page.locator(".machine-v2-latest-change")).toContainText("integer 42 → integer 100");

      await showPane(page, "calls");
      expect(await registerValue(page, 0)).toBe(address0);
      expect(await registerValue(page, 1)).toBe(address0);
      await showPane(page, "objects");
      await expect(page.locator(".machine-v2-object-id")).toHaveText(sharedId);
      await expect(objectSection(page, "Typed contents")).toContainText("integer 100");
      await expect(objectSection(page, "Typed contents")).toContainText("changed on last step");
      await expect(objectSection(page, "Last-step changes")).toContainText("integer 42 → integer 100");

      await stepForward(page, 1);
      await showPane(page, "operation");
      await expect(page.locator(".machine-v2-opcode")).toHaveText("GETFIELD");
      await expect(page.locator(".machine-v2-operation")).not.toContainText('does not belong to activation "act1"');

      await stepBack(page);
      await expect(page.locator(".timeline-current")).toHaveText("Step 00005");
      await showPane(page, "operation");
      await expect(page.locator(".machine-v2-next-instruction")).toContainText("GETFIELD");
      await stepBack(page);
      await expect(page.locator(".timeline-current")).toHaveText("Step 00004");
      await showPane(page, "calls");
      expect(await registerValue(page, 0)).toBe(address0);
      expect(await registerValue(page, 1)).toBe(address0);
      await showPane(page, "objects");
      await expect(page.locator(".machine-v2-object-id")).toHaveText(sharedId);
      await expect(objectSection(page, "Typed contents")).toContainText("integer 42");
      await expect(objectSection(page, "Typed contents")).not.toContainText("integer 100");

      await stepForward(page, 1);
      await expect(page.locator(".timeline-current")).toHaveText("Step 00005");
      await finishProgram(page);
      expect(await returnedText(page)).toContain("1 returned: 100 [integer]");

      await enterProgram(page, INDEPENDENT_TABLES);
      await stepForward(page, 4);
      await showPane(page, "calls");
      const independent0 = await registerValue(page, 0);
      const independent1 = await registerValue(page, 1);
      expect(independent0).toMatch(/^@0x[0-9a-f]+$/);
      expect(independent1).toMatch(/^@0x[0-9a-f]+$/);
      expect(independent1).not.toBe(independent0);

      await selectRegister(page, 0);
      const independentAId = await selectedObjectId(page);
      expect(independentAId).not.toBe(sharedId);
      await expect(objectSection(page, "Frame references and aliases")).toContainText("R0 (a)");
      await expect(objectSection(page, "Frame references and aliases")).not.toContainText("R1 (b)");
      await expect(objectSection(page, "Typed contents")).toContainText("integer 42");

      await stepForward(page, 2);
      await expect(page.locator(".timeline-current")).toHaveText("Step 00006");
      await showPane(page, "operation");
      await expect(page.locator(".machine-v2-opcode")).toHaveText("SETFIELD");
      await expect(page.locator(".machine-v2-operation")).toContainText("table field x changed");
      await expect(page.locator(".machine-v2-operation")).toContainText("integer 42 → integer 100");
      await showPane(page, "objects");
      await expect(page.locator(".machine-v2-object-id")).toHaveText(independentAId);
      await expect(objectSection(page, "Typed contents")).toContainText("integer 42");
      await expect(objectSection(page, "Typed contents")).not.toContainText("integer 100");
      await expect(objectSection(page, "Last-step changes")).toContainText("No observed change to this object on the last step.");

      await finishProgram(page);
      expect(await returnedText(page)).toContain("1 returned: 42 [integer]");
    });

    test("latest-change following can be paused and resumed", async ({ page }) => {
      await page.goto("/");
      await waitForCompiledMachine(page);
      await enterProgram(page, DEMO);
      await stepForward(page, 5);

      await expect(page.getByText("Following latest", { exact: true })).toBeVisible();
      await page.locator(".machine-v2-change-row-button").first().click();
      await expect(page.getByRole("button", { name: "Follow latest" })).toBeVisible();
      await expect(page.locator(".machine-inspection-status")).toContainText("Inspecting source line");
      await expect(page.locator(".editor-codemirror .cm-inspection-line")).toBeVisible();
      await expect(page.locator(".timeline-current")).toHaveText("Step 00005");
      await page.getByRole("button", { name: "Follow latest" }).click();
      await expect(page.getByText("Following latest", { exact: true })).toBeVisible();
      await expect(page.locator(".machine-inspection-status")).toHaveCount(0);
      await expect(page.locator(".editor-codemirror .cm-inspection-line")).toHaveCount(0);
      await expect(page.locator(".timeline-current")).toHaveText("Step 00005");
    });

    test("a selected observed write connects its source, instruction, registers, and object", async ({ page }) => {
      await page.goto("/");
      await waitForCompiledMachine(page);
      await enterProgram(page, DEMO);
      await stepForward(page, 5);
      await showPane(page, "objects");
      const objectId = await selectedObjectId(page);

      const initialFieldWrite = page.locator(".machine-v2-change-row-button")
        .filter({ hasText: "table field x added" }).first();
      await expect(initialFieldWrite).toBeVisible();
      await initialFieldWrite.click();
      await expect(page.locator(".timeline-current")).toHaveText("Step 00005");
      await showPane(page, "operation");
      await expect(page.locator(".machine-v2-operation")).toContainText("selected · inspection");
      await expect(page.locator(".machine-v2-opcode")).toHaveText("SETFIELD");
      await expect(page.locator(".machine-v2-operation")).toContainText("nil → integer 42");
      await expect(page.locator(".machine-inspection-status")).toContainText("Inspecting source line 1");

      await showPane(page, "instructions");
      await expect(page.locator(".disassembly-row.active-instruction")).toHaveAttribute("data-pc", "3");
      await expect(page.locator(".disassembly-row[data-live=\"true\"]")).toHaveAttribute("data-pc", "6");

      await showPane(page, "calls");
      await expect(registerRow(page, 0)).toContainText("table");
      await expect(registerRow(page, 1)).toContainText("table");
      await expect(registerRow(page, 0)).toHaveClass(/machine-v2-register-object-highlighted/);
      await expect(registerRow(page, 1)).toHaveClass(/machine-v2-register-object-highlighted/);
      await showPane(page, "objects");
      await expect(page.locator(".machine-v2-object-id")).toHaveText(objectId);
      await expect(objectSection(page, "Typed contents")).toContainText("integer 100");
      await expect(objectSection(page, "Frame references and aliases")).toContainText("R0 (a)");
      await expect(objectSection(page, "Frame references and aliases")).toContainText("R1 (b)");
      await expect(objectSection(page, "Selected-transition changes")).toContainText("nil → integer 42");
    });

    test("integer ADD takes the fast path while __add enters the fallback frame", async ({ page }) => {
      await page.goto("/");
      await waitForCompiledMachine(page);
      await enterProgram(page, ARITHMETIC);
      await showPane(page, "operation");
      await stepUntil(page, async () => (await currentOpcode(page)) === "ADD");

      await expect(page.locator(".machine-v2-opcode")).toHaveText("ADD");
      await expect(page.locator(".machine-v2-outcome-badge")).toHaveText("Completed");
      const integerOp = page.locator(".machine-v2-operation");
      await expect(integerOp).toContainText("OP_ADD");
      await expect(integerOp).toContainText("successor PC 5");
      await expect(integerOp).toContainText(/Observed operands/i);
      await expect(integerOp).toContainText("R0 (a)");
      await expect(integerOp).toContainText("integer 10");
      await expect(integerOp).toContainText("R1 (b)");
      await expect(integerOp).toContainText("integer 20");
      await expect(integerOp).toContainText(/Observed successor/i);
      await expect(integerOp).toContainText("PC 5 · line 4");
      await expect(integerOp).toContainText("1 skipped");
      await expect(integerOp).toContainText("MMBIN · PC 4");
      await expect(integerOp).toContainText("integer fast path");
      await expect(integerOp).toContainText("destination holds an integer");
      await expect(integerOp).toContainText("next fallback instruction was skipped");
      await expect(integerOp).toContainText("register R2 changed");
      await expect(integerOp).toContainText("nil → integer 30");
      const evidence = page.locator(".instruction-visual");
      await expect(evidence.getByRole("region", { name: "Recorded effects" })).toContainText("nil → integer 30");
      await expect(evidence.getByRole("region", { name: "Recorded control flow" })).toContainText("→ PC 5");
      const input = evidence.getByRole("button", { name: "R0 (a)", exact: true });
      await input.click();
      await showPane(page, "calls");
      await expect(page.getByRole("row", { name: "Register R0, captured operand", exact: true }))
        .toHaveClass(/machine-v2-register-selected/);
      await expect(page.getByRole("row", { name: /Register R2,.*recorded write/ })).toContainText("30");
      await finishProgram(page);
      expect(await returnedText(page)).toContain("1 returned: 30 [integer]");

      await enterProgram(page, METAMETHOD_ADD);
      await showPane(page, "operation");
      await stepUntil(page, async () => (await currentOpcode(page)) === "ADD");
      await expect(page.locator(".machine-v2-outcome-badge")).toHaveText("Completed");
      const metaOp = page.locator(".machine-v2-operation");
      await expect(metaOp).toContainText("OP_ADD");
      await expect(metaOp).toContainText("successor PC 16");
      await expect(metaOp).toContainText("0 skipped");
      await expect(metaOp).toContainText("fallback path selected");
      await expect(metaOp).toContainText("taken");
      await expect(metaOp).toContainText("MMBIN fallback");
      await expect(metaOp).toContainText("next instruction is the fallback path");
      await expect(page.locator(".machine-v2-next-instruction")).toContainText("MMBIN · PC 16 · line 4");

      await stepForward(page, 1);
      await showPane(page, "operation");
      await expect(page.locator(".machine-v2-opcode")).toHaveText("MMBIN");
      await expect(page.locator(".machine-v2-outcome-badge")).toHaveText("Called");
      const mmbinOp = page.locator(".machine-v2-operation");
      await expect(mmbinOp).toContainText("OP_MMBIN");
      await expect(mmbinOp).toContainText("entered Proto");
      await expect(mmbinOp).toContainText("frame entered");
      await expect(mmbinOp).toContainText("metamethod binary-fallback");
      await expect(mmbinOp).toContainText(/Observed successor/i);
      await expect(mmbinOp).toContainText("PC 0 · line 1 · child 0");
      await expect(mmbinOp).toContainText("metamethod fallback");
      await showPane(page, "calls");
      const frames = page.locator(".machine-v2-frame-list");
      await expect(frames).toContainText("child 0");
      await expect(frames).toContainText("main");

      await showPane(page, "operation");
      await stepUntil(page, async () => (await currentOpcode(page)) === "RETURN1");
      await expect(page.locator(".machine-v2-outcome-badge")).toHaveText("Returned");
      const returnOp = page.locator(".machine-v2-operation");
      await expect(returnOp).toContainText("OP_RETURN1");
      await expect(returnOp).toContainText("R3");
      await expect(returnOp).toContainText("integer 30");
      await expect(returnOp).toContainText("return value 0");
      await expect(returnOp).toContainText("R2");
      await finishProgram(page);
      expect(await returnedText(page)).toContain("1 returned: 30 [integer]");
    });

    test("shared closures open one upvalue, close it, write twice, and reverse across closing", async ({ page }) => {
      await page.goto("/");
      await waitForCompiledMachine(page);
      await enterProgram(page, CLOSURES);
      await stepForward(page, 6);

      await showPane(page, "calls");
      const captures = page.locator(".machine-v2-captures button");
      await expect(captures).toHaveCount(1);
      const captureLabel = await captures.first().innerText();
      expect(captureLabel).toMatch(/^UpVal @0x[0-9a-f]+$/);
      const xRow = registerRow(page, 0);
      await expect(xRow).toContainText("x");
      await expect(xRow).toContainText("integer");
      await expect(xRow).toContainText("0");
      await captures.first().click();
      const upvalueId = await selectedObjectId(page);
      await expect(objectSection(page, "Typed contents")).toBeVisible();
      await expect(page.locator(".machine-v2-object-pane")).toContainText("upvalue");
      await expect(page.locator(".machine-v2-object-pane")).toContainText("integer 0");
      await expect(page.locator(".machine-v2-object-pane")).toContainText("upvalue opened");
      await showPane(page, "calls");
      await expect(page.locator(".machine-v2-upvalue-summary")).toContainText("shared by");
      await showPane(page, "operation");
      await expect(page.locator(".machine-v2-operation")).toContainText("upvalue opened");
      await expect(page.locator(".machine-v2-operation")).toContainText("local x");
      await expect(page.locator(".machine-v2-operation")).toContainText("field binding");
      await expect(page.locator(".machine-v2-operation")).toContainText("unavailable → integer 0");

      await stepForward(page, 2);
      await expect(page.locator(".timeline-current")).toHaveText("Step 00008");
      await showPane(page, "operation");
      await expect(page.locator(".machine-v2-opcode")).toHaveText("RETURN");
      await expect(page.locator(".machine-v2-operation")).toContainText("upvalue closed");
      await expect(page.locator(".machine-v2-operation")).toContainText("local x");
      await expect(page.locator(".machine-v2-operation")).toContainText("integer 0 → integer 0");
      await showPane(page, "calls");
      await expect(page.locator(".machine-v2-frame-list")).not.toContainText("child 0");
      await expect(page.locator(".machine-v2-captures button")).toHaveCount(0);
      await expect(page.locator(".machine-v2-object-id")).toHaveText(upvalueId);
      await expect(page.locator(".machine-v2-object-pane")).toContainText("integer 0");
      await expect(objectSection(page, "Last-step changes")).toContainText("upvalue closed");

      await stepBack(page);
      await expect(page.locator(".timeline-current")).toHaveText("Step 00007");
      await showPane(page, "calls");
      await expect(page.locator(".machine-v2-captures button")).toHaveText(captureLabel);
      await expect(page.locator(".machine-v2-frame-list")).toContainText("child 0");
      await expect(registerRow(page, 0)).toContainText("x");
      await expect(registerRow(page, 0)).toContainText("0");
      await showPane(page, "objects");
      await expect(page.locator(".machine-v2-object-id")).toHaveText(upvalueId);
      await expect(page.locator(".machine-v2-object-pane")).toContainText("openupval");
      await expect(page.locator(".machine-v2-object-pane")).toContainText("integer 0");

      await showPane(page, "operation");
      await stepUntil(page, async () => {
        const text = await page.locator(".machine-v2-operation").innerText();
        return text.includes("upvalue write") && text.includes("integer 0 → integer 1");
      });
      await expect(page.locator(".machine-v2-opcode")).toHaveText("SETUPVAL");
      await expect(page.locator(".machine-v2-operation")).toContainText("upvalue write");
      await expect(page.locator(".machine-v2-operation")).toContainText("local x");
      await showPane(page, "objects");
      await expect(page.locator(".machine-v2-object-id")).toHaveText(upvalueId);
      await expect(page.locator(".machine-v2-object-pane")).toContainText("integer 1");
      await expect(objectSection(page, "Last-step changes")).toContainText("integer 0 → integer 1");

      await showPane(page, "operation");
      await stepUntil(page, async () => {
        const text = await page.locator(".machine-v2-operation").innerText();
        return text.includes("upvalue write") && text.includes("integer 1 → integer 2");
      });
      await expect(page.locator(".machine-v2-opcode")).toHaveText("SETUPVAL");
      await showPane(page, "objects");
      await expect(page.locator(".machine-v2-object-id")).toHaveText(upvalueId);
      await expect(page.locator(".machine-v2-object-pane")).toContainText("integer 2");
      await expect(objectSection(page, "Last-step changes")).toContainText("integer 1 → integer 2");

      await finishProgram(page);
      const returned = await returnedText(page);
      expect(returned).toContain("4 returned: 1 [integer], 1 [integer], 2 [integer], 2 [integer]");
    });

    test("table insertion shows resize and Brent displacement evidence, and reverse restores the prior keys", async ({ page }) => {
      await page.goto("/");
      await waitForCompiledMachine(page);
      await enterProgram(page, TABLE_COLLISION);
      await stepForward(page, 2);
      await selectRegister(page, 0);
      const tableId = await selectedObjectId(page);
      await expect(objectSection(page, "Typed contents")).toContainText("No entries were recorded for this object.");

      await stepForward(page, 3);
      await expect(page.locator(".timeline-current")).toHaveText("Step 00005");
      await showPane(page, "objects");
      await expect(page.locator(".machine-v2-object-id")).toHaveText(tableId);
      const evidence = objectSection(page, "Storage evidence");
      await expect(evidence).toContainText("resize");
      await expect(evidence).toContainText("rehash array 0 → 0 · hash 2 → 3");
      await expect(evidence).toContainText("displacement");
      await expect(evidence).toContainText("Brent displacement");
      await expect(evidence).toContainText("collision");
      await expect(evidence).toContainText("stored at node #1; main position is #3");
      const typed = objectSection(page, "Typed contents");
      await expect(typed).toContainText("string \"alpha\"");
      await expect(typed).toContainText("integer 1");
      await expect(typed).toContainText("string \"beta\"");
      await expect(typed).toContainText("integer 2");
      await expect(typed).toContainText("string \"gamma\"");
      await expect(typed).toContainText("integer 3");

      await page.getByRole("button", { name: "Physical storage", exact: true }).click();
      await expect(typed).toContainText("Main position");
      await expect(typed).toContainText("node #1");
      await expect(typed).toContainText("node #3");
      await expect(typed).toContainText("collision: stored #1 ≠ main #3");
      await expect(typed).toContainText("string \"alpha\"");
      await expect(typed).toContainText("string \"gamma\"");
      await expect(typed).toContainText("string \"beta\"");
      await page.getByRole("button", { name: "Logical", exact: true }).click();

      await stepBack(page);
      await expect(page.locator(".timeline-current")).toHaveText("Step 00004");
      await showPane(page, "objects");
      await expect(page.locator(".machine-v2-object-id")).toHaveText(tableId);
      await expect(objectSection(page, "Storage evidence")).toContainText("resize");
      await expect(objectSection(page, "Storage evidence")).not.toContainText("Brent displacement");
      await expect(objectSection(page, "Storage evidence")).not.toContainText("hash 2 → 3");
      await expect(objectSection(page, "Typed contents")).toContainText("string \"alpha\"");
      await expect(objectSection(page, "Typed contents")).toContainText("string \"beta\"");
      await expect(objectSection(page, "Typed contents")).not.toContainText("string \"gamma\"");

      await stepForward(page, 1);
      await expect(page.locator(".timeline-current")).toHaveText("Step 00005");
      await expect(objectSection(page, "Storage evidence")).toContainText("Brent displacement");
      await expect(objectSection(page, "Typed contents")).toContainText("string \"gamma\"");
      await expect(objectSection(page, "Typed contents")).toContainText("integer 3");
    });

    test("instruction selection stays distinct from the live PC and explicit return clears inspection", async ({ page }) => {
      await page.goto("/");
      await waitForCompiledMachine(page);
      await enterProgram(page, DEMO);
      await stepForward(page, 4);
      await showPane(page, "instructions");
      await expect(page.locator(".disassembly-row.active-instruction")).toHaveAttribute("data-pc", "5");
      await expect(page.locator(".disassembly-row[data-live=\"true\"]")).toHaveAttribute("data-pc", "5");

      await page.locator(".disassembly-row[data-pc=\"1\"] .disassembly-select").click();
      const banner = page.locator(".machine-v2-banner");
      await expect(banner).toContainText("Inspecting PC 1 · live PC 5");
      await expect(banner).toContainText("Return to execution");
      const context = page.getByRole("region", { name: "Context inspector" });
      await expect(context).toContainText("PC 1 · NEWTABLE");
      await expect(context.getByRole("button", { name: "Open opcode in C" })).toBeVisible();
      await expect(page.locator(".timeline-current")).toHaveText("Step 00004");
      await expect(page.locator(".disassembly-row.active-instruction")).toHaveAttribute("data-pc", "1");
      await expect(page.locator(".disassembly-row[data-live=\"true\"]")).toHaveAttribute("data-pc", "5");
      await showPane(page, "editor");
      await expect(page.locator(".machine-inspection-status")).toContainText("Inspecting source line 1");
      await expect(page.locator(".editor-codemirror .cm-inspection-line")).toBeVisible();
      await showPane(page, "calls");
      await expect(page.locator(".machine-v2-frame-list")).toContainText("main");
      await expect(page.locator(".machine-v2-frame-list")).toContainText("PC 5");
      await showPane(page, "operation");
      await expect(page.locator(".machine-v2-next-instruction")).toContainText("SETFIELD · PC 5 · line 3");
      await expect(page.locator(".machine-v2-operation")).toContainText("MOVE");

      await banner.getByRole("button", { name: "Return to execution" }).click();
      await expect(banner).not.toContainText("Inspecting PC");
      await expect(page.locator(".machine-inspection-status")).toHaveCount(0);
      await showPane(page, "instructions");
      await expect(page.locator(".disassembly-row.active-instruction")).toHaveAttribute("data-pc", "5");
      await expect(page.locator(".disassembly-row[data-pc=\"1\"]")).not.toHaveClass(/active-instruction/);
      await expect(page.locator(".disassembly-row[data-live=\"true\"]")).toHaveAttribute("data-pc", "5");

      await page.getByRole("tab", { name: /^Changes/ }).click();
      const firstChange = page.locator(".machine-v2-change-row-button").first();
      await firstChange.click();
      await showPane(page, "operation");
      await expect(page.locator(".machine-v2-operation")).toContainText("selected · inspection");
      await expect(page.locator(".machine-v2-operation")).toContainText("Viewing a selected historical transition");
      await expect(page.locator(".machine-inspection-status")).toContainText("Inspecting source line");
      await expect(page.locator(".timeline-current")).toHaveText("Step 00004");
      await page.locator(".machine-v2-operation").getByRole("button", { name: "Return to execution" }).click();
      await expect(page.locator(".machine-v2-operation")).toContainText("live");
      await expect(page.locator(".machine-v2-operation")).not.toContainText("selected · inspection");
      await expect(page.locator(".machine-v2-operation")).not.toContainText("Viewing a selected historical transition");
      await expect(page.locator(".timeline-current")).toHaveText("Step 00004");

      await page.getByRole("tab", { name: /^Changes/ }).click();
      await firstChange.click();
      await showPane(page, "operation");
      await expect(page.locator(".machine-v2-operation")).toContainText("selected · inspection");
      await page.keyboard.press("Control+k");
      const palette = page.getByRole("dialog", { name: "Commands" });
      const search = palette.getByRole("searchbox", { name: "Find a command" });
      await search.fill("Return live");
      await search.press("Enter");
      await expect(palette).toBeHidden();
      await expect(page.locator(".machine-v2-operation")).not.toContainText("selected · inspection");
      await expect(page.locator(".machine-v2-operation")).toContainText("live");
      await expect(page.locator(".timeline-current")).toHaveText("Step 00004");
    });

    test("watches distinguish binding changes from object mutation and run until changed", async ({ page }) => {
      await page.goto("/");
      await waitForCompiledMachine(page);
      await enterProgram(page, WATCH_BINDING);
      await stepForward(page, 4);
      await selectRegister(page, 0);
      const objectId = await selectedObjectId(page);

      await page.getByRole("tab", { name: "Watches", exact: true }).click();
      const form = page.locator(".machine-v2-watch-form");
      await form.locator("select").first().selectOption("field");
      await form.getByLabel("Object id").fill(objectId);
      await form.getByLabel("Field key").fill("x");
      await form.getByRole("button", { name: "Add watch" }).click();
      await form.locator("select").first().selectOption("local");
      await form.getByLabel("Local name").fill("b");
      await form.getByRole("button", { name: "Add watch" }).click();

      const fieldRow = page.locator(".machine-v2-watch-row").filter({ hasText: `${objectId}.x` });
      const localRow = page.locator(".machine-v2-watch-row").filter({ hasText: "local b" });
      await expect(fieldRow).toContainText("object mutated");
      await expect(fieldRow).toContainText("table field x added");
      await expect(fieldRow).toContainText("nil → integer 1");
      await expect(localRow).toContainText("No recorded change matches this watch.");

      await fieldRow.getByRole("button", { name: "Run until changed" }).click();
      await expect(page.locator(".timeline-current")).toHaveText("Step 00005", { timeout: 15_000 });
      await expect(page.locator(".timeline-event")).toContainText("Watch changed at step 5");
      await expect(fieldRow).toContainText("object mutated");
      await expect(fieldRow).toContainText("table field x changed");
      await expect(fieldRow).toContainText("integer 1 → integer 2");
      await expect(localRow).toContainText("No recorded change matches this watch.");

      await localRow.getByRole("button", { name: "Run until changed" }).click();
      await expect(page.locator(".timeline-current")).toHaveText("Step 00008", { timeout: 15_000 });
      await expect(page.locator(".timeline-event")).toContainText("Watch changed at step 8");
      await expect(localRow).toContainText("binding changed");
      await expect(localRow).toContainText("register R1 (b) changed");
      await expect(fieldRow).toContainText("object mutated");
      await expect(fieldRow).toContainText("integer 1 → integer 2");
    });

    test("event browser filters and browsing leaves execution in place", async ({ page }) => {
      await page.goto("/");
      await waitForCompiledMachine(page);
      await enterProgram(page, DEMO);
      await stepForward(page, 4);
      const stepBefore = await page.locator(".timeline-current").innerText();
      const eventBefore = await page.locator(".timeline-event").innerText();
      await page.getByRole("tab", { name: /^Events/ }).click();
      const eventPanel = page.locator(".machine-v2-tabpanel:not([hidden])");
      const rows = eventPanel.locator(".machine-v2-event-row");
      await expect(rows.first()).toBeVisible({ timeout: 15_000 });
      const total = await rows.count();
      expect(total).toBeGreaterThan(10);
      const filters = page.getByLabel("Filter events by kind");
      await expect(filters.locator("option")).toContainText([
        "All kinds", "alloc.alloc", "call.push-frame", "compiler.token", "table.rehash", "vm.fetch",
      ]);
      await filters.selectOption("alloc.alloc");
      await expect(eventPanel.locator(".machine-v2-filter-count")).toContainText(`of ${total} events`);
      const filtered = eventPanel.locator(".machine-v2-event-row");
      const filteredCount = await filtered.count();
      expect(filteredCount).toBeGreaterThan(0);
      expect(filteredCount).toBeLessThan(total);
      await expect(filtered.first()).toContainText("alloc.alloc");

      await eventPanel.getByRole("button", { name: "Clear filters" }).click();
      await expect(eventPanel.locator(".machine-v2-filter-count")).toContainText(`${total} of ${total} events`);
      const browse = rows.first().locator(".machine-v2-event-browse");
      await browse.click();
      await expect(browse).toHaveAttribute("aria-pressed", "true");
      await expect(rows.first()).toHaveClass(/machine-v2-event-row-selected/);
      await expect(rows.first().locator(".machine-v2-go-event")).toBeEnabled();
      await expect(page.locator(".timeline-current")).toHaveText(stepBefore);
      await expect(page.locator(".timeline-event")).toContainText(eventBefore);
      await expect(page.locator(".machine-v2-machine")).toBeVisible();

      const runtimeRow = eventPanel.locator(".machine-v2-event-row").filter({ hasText: "vm.fetch" }).first();
      await runtimeRow.locator(".machine-v2-go-event").click();
      await expect(page.locator(".timeline-event")).toContainText("C micro-step", { timeout: 15_000 });
    });

    test("reference opens from the current operation, follows a definition, and returns with state intact", async ({ page }) => {
      await page.goto("/");
      await waitForCompiledMachine(page);
      await enterProgram(page, DEMO);
      await stepForward(page, 4);
      await showPane(page, "instructions");
      const breakpointCell = page.locator(".disassembly-row[data-pc=\"0\"] .breakpoint-cell");
      await breakpointCell.click();
      await expect(breakpointCell).toHaveClass(/breakpoint-on/);
      await selectRegister(page, 0);
      const objectId = await selectedObjectId(page);

      await showPane(page, "operation");
      await page.locator(".machine-v2-operation").getByText("C implementation", { exact: true }).click();
      await page.locator(".machine-v2-operation").getByRole("button", { name: /C implementation/ }).click();
      await expect(page.locator(".reference-pane")).toBeVisible({ timeout: 20_000 });
      await expect(page.locator('.main-view-tabs [aria-current="page"]')).toHaveText("Explore · Reference");
      await expect(page.locator(".reference-pane .source-pane")).toBeVisible();
      const sourceSelect = page.locator(".reference-pane select[aria-label=\"C source file\"]");
      await expect(sourceSelect).toBeVisible();
      await expect.poll(() => sourceSelect.inputValue()).not.toBe("");
      await expect(page.locator(".reference-pane .c-symbol-link").first()).toBeVisible({ timeout: 20_000 });
      await expect(page.locator(".reference-pane .source-jump-line, .reference-pane .source-active-line").first()).toBeVisible();
      const symbolJump = page.getByLabel("Jump to C symbol");
      await symbolJump.fill("setivalue");
      await expect(page.locator(".symbol-results button").first()).toBeVisible();
      await page.locator(".symbol-results button").first().click();
      await expect(sourceSelect).toHaveValue("lobject.h");
      await expect(page.locator(".reference-pane .source-jump-line .line-number")).toHaveText("358");

      await page.locator(".main-view-tabs").getByRole("button", { name: "Machine", exact: true }).click();
      await expect(page.locator(".machine-v2-machine")).toBeVisible();
      await expect(page.locator(".timeline-current")).toHaveText("Step 00004");
      await expect(page.locator(".editor-codemirror")).toHaveAttribute("data-code", DEMO);
      await expect(page.locator(".machine-v2-position-strip")).toContainText("PC 5");
      await showPane(page, "instructions");
      await expect(page.locator(".disassembly-row[data-pc=\"0\"] .breakpoint-cell")).toHaveClass(/breakpoint-on/);
      await showPane(page, "objects");
      await expect(page.locator(".machine-v2-object-id")).toHaveText(objectId);
      await showPane(page, "operation");
      await expect(page.locator(".machine-v2-opcode")).toHaveText("MOVE");
    });

    test("Guide opens Map of Lua and returning to Machine preserves text, PC, breakpoints, selection and history", async ({ page }) => {
      await page.goto("/");
      await waitForCompiledMachine(page);
      await enterProgram(page, DEMO);
      await stepForward(page, 4);
      await showPane(page, "instructions");
      const breakpointCell = page.locator(".disassembly-row[data-pc=\"0\"] .breakpoint-cell");
      await breakpointCell.click();
      await expect(breakpointCell).toHaveClass(/breakpoint-on/);
      await selectRegister(page, 0);
      const objectId = await selectedObjectId(page);
      const historyText = await page.locator(".machine-v2-changes").innerText();

      await page.locator(".main-view-tabs").getByRole("button", { name: "Learn", exact: true }).click();
      await expect(page.locator(".map-view")).toBeVisible();
      await expect(page.getByRole("heading", { name: "Map of Lua" })).toBeVisible();
      await expect(page.locator(".workspace-select select")).toHaveValue("-1");
      await expect(page.locator(".map-layer")).toHaveCount(5);
      await page.locator(".map-layer").filter({ hasText: "Values and objects" }).click();
      await expect(page.locator(".map-detail h2")).toHaveText("Values and objects");
      await expect(page.locator(".map-files")).toContainText("lobject");
      await page.locator(".map-connection-select").first().click();
      await expect(page.locator(".map-connection-detail")).toContainText("Caller");
      await expect(page.locator(".map-connection-detail")).toContainText("Callee");
      await expect(page.locator(".map-connection-detail")).toContainText("Data crossing");

      await page.locator(".main-view-tabs").getByRole("button", { name: "Machine", exact: true }).click();
      await expect(page.locator(".machine-v2-machine")).toBeVisible();
      await expect(page.locator(".timeline-current")).toHaveText("Step 00004");
      await expect(page.locator(".editor-codemirror")).toHaveAttribute("data-code", DEMO);
      await expect(page.locator(".machine-v2-position-strip")).toContainText("PC 5");
      await showPane(page, "instructions");
      await expect(page.locator(".disassembly-row[data-pc=\"0\"] .breakpoint-cell")).toHaveClass(/breakpoint-on/);
      await showPane(page, "objects");
      await expect(page.locator(".machine-v2-object-id")).toHaveText(objectId);
      await expect(page.locator(".machine-v2-changes")).toContainText(historyText.split("\n").find((line) => line.includes("Retained range")) ?? "Retained range");
      await showPane(page, "operation");
      await expect(page.locator(".machine-v2-opcode")).toHaveText("MOVE");
    });
  });
}

async function openPhoneOptions(page: Page) {
  const toggle = page.getByRole("button", { name: "Options", exact: true });
  if (await toggle.count() && (await toggle.getAttribute("aria-expanded")) === "false") await toggle.click();
}
