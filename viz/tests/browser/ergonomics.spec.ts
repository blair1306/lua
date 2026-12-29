import { chromium, expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { createEmptyWorkspace } from "../../src/workbench/workspaceData";

async function ready(page: Page) {
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Step forward", exact: true })).toBeEnabled();
}

test("layout qualification across viewport sizes, both themes and Chrome page zoom", async ({ baseURL }) => {
  const context = await chromium.launchPersistentContext("", { channel: "chrome", baseURL });
  try {
    const settings = context.pages()[0];
    await settings.goto("chrome://settings/appearance");
    const zoomControl = settings.locator("#zoomLevel");
    const page = await context.newPage();
    await ready(page);
    for (const theme of ["dark", "light"]) {
      if (theme === "light") {
        await zoomControl.selectOption("1");
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.getByRole("button", { name: "Light theme" }).click();
      }
      await expect(page.locator("main")).toHaveAttribute("data-machine-theme", theme);
      for (const zoom of [1, 1.25, 1.5]) {
        await zoomControl.selectOption(String(zoom));
        await expect.poll(() => page.evaluate(() => devicePixelRatio)).toBe(zoom);
        for (const [width, height] of [[360, 800], [390, 844], [430, 932], [730, 705], [820, 1180],
          [1024, 768], [1280, 720], [1366, 768], [1440, 900], [1920, 1080], [2560, 1440]]) {
          await page.setViewportSize({ width, height });
          const viewport = await page.evaluate(() => innerWidth);
          expect(Math.abs(viewport - width / zoom)).toBeLessThanOrEqual(1);
          const toolbar = page.locator(viewport <= 820 ? ".phone-transport-primary" : ".execution-controls");
          await expect(toolbar).toBeVisible();
          const bounds = await toolbar.evaluate((element) => ({
            overflow: document.documentElement.scrollWidth - innerWidth,
            controls: Array.from(element.querySelectorAll("button")).map((button) => {
              const { width, height, right } = button.getBoundingClientRect();
              return { width, height, right };
            }),
          }));
          expect.soft(bounds.overflow, `${theme} at ${width} × ${height}, ${zoom * 100}%`).toBeLessThanOrEqual(1);
          if (viewport <= 820) {
            expect(bounds.controls).toHaveLength(4);
            for (const control of bounds.controls) {
              expect.soft(Math.min(control.width, control.height)).toBeGreaterThanOrEqual(43.98);
              expect.soft(control.right).toBeLessThanOrEqual(viewport + 1);
            }
          }
        }
      }
    }
  } finally {
    await context.close();
  }
});

test("100 single steps keep focus, history and pane geometry stable with output", async ({ page }) => {
  await ready(page);
  await page.getByLabel("Lua source editor").fill("for i=1,100 do print(i) end");
  const step = page.getByRole("button", { name: "Step forward", exact: true });
  await expect(step).toBeEnabled();
  await page.locator(".console-head button").first().click();
  const bounds = () => page.locator("[data-machine-area]").evaluateAll((nodes) => nodes.map((node) => {
    const { x, y, width, height } = node.getBoundingClientRect();
    return [x, y, width, height];
  }));
  const initial = await bounds();
  await step.focus();
  for (let i = 1; i <= 100; i++) {
    await page.keyboard.press("F10");
    await expect(page.locator(".timeline-current")).toHaveText(`Step ${String(i).padStart(5,"0")}`);
    await expect(step).toBeFocused();
    expect(await bounds()).toEqual(initial);
  }
  await expect(page.locator(".console-body")).toHaveCount(0);
});

test("editor multiline indentation, undo, breakpoint, search and focus escape", async ({ page }) => {
  await ready(page);
  const editor = page.getByLabel("Lua source editor");
  const program = "local x = 1\nreturn x";
  await editor.fill(program);
  await editor.press("Control+a");
  await editor.press("Tab");
  await expect(page.locator(".editor-codemirror")).toHaveAttribute("data-code", "  local x = 1\n  return x");
  await editor.press("Shift+Tab");
  await expect(page.locator(".editor-codemirror")).toHaveAttribute("data-code", program);
  await editor.press("Control+z");
  await expect(page.locator(".editor-codemirror")).toHaveAttribute("data-code", "  local x = 1\n  return x");
  await editor.press("Control+Shift+z");
  await editor.press("F9");
  await expect(page.locator(".cm-breakpoint-marker")).toHaveCount(1);
  await editor.press("Control+f");
  await expect(page.locator(".cm-search")).toBeVisible();
  await page.keyboard.press("Escape");
  await editor.press("Escape");
  await page.keyboard.press("Tab");
  await expect(editor).not.toBeFocused();
});

test("keyboard edit, breakpoint, run, step, reverse and restart", async ({ page }) => {
  await ready(page);
  const editor = page.getByLabel("Lua source editor");
  await editor.fill("local value = 1\nvalue = value + 41\nreturn value");
  await editor.press("Control+Home");
  await editor.press("ArrowDown");
  await editor.press("F9");
  await expect(page.locator(".cm-breakpoint-marker")).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Run", exact: true })).toBeEnabled();
  await editor.press("Control+Enter");
  await expect(page.locator(".timeline-event")).toContainText("Breakpoint at PC");
  const step = page.locator(".timeline-current");
  const pausedAt = await step.innerText();
  await editor.press("Escape");
  await page.keyboard.press("Tab");
  await expect(editor).not.toBeFocused();
  await page.keyboard.press("F10");
  await expect(step).not.toHaveText(pausedAt);
  await page.keyboard.press("Shift+s");
  await expect(step).toHaveText(pausedAt);
  await page.keyboard.press("Control+k");
  const query = page.getByRole("searchbox", { name: "Find a command" });
  await query.fill("Restart chunk");
  await query.press("Enter");
  await expect(step).toHaveText("Step 00000");
  await expect(page.locator(".cm-breakpoint-marker")).toHaveCount(1);
});

test("column preferences and breakpoint enablement survive ordinary navigation", async ({ page }) => {
  await ready(page);
  const tools = page.getByRole("button", { name: "Tools", exact: true });
  await tools.click();
  const dialog = page.getByRole("dialog", { name: "Instruction tools" });
  await dialog.getByRole("button", { name: "Toggle instruction breakpoint" }).click();
  await dialog.getByRole("checkbox", { name: /Instruction/ }).uncheck();
  await dialog.getByRole("checkbox", { name: "Word" }).uncheck();
  await page.keyboard.press("Escape");
  await expect(page.locator(".breakpoint-on")).toHaveCount(0);
  await page.reload();
  await tools.click();
  await expect(dialog.getByRole("checkbox", { name: "Word" })).not.toBeChecked();
});

test("v1.0.0 workspace data restores compatibly and does not auto-replay", async ({ page }) => {
  const baseline = createEmptyWorkspace();
  baseline.view = "machine";
  baseline.machineCode = "local value = 42\nreturn value";
  baseline.machineBreakpoints = [2];
  baseline.machineWatches = [{ id: "watch-value", kind: "local", local: "value" }];
  baseline.replayTarget = { step: 2, view: "machine", chapterIndex: -1, lessonStop: 0 };
  baseline.completedStops = ["run-to-add"];
  baseline.notes = [{
    id: "upgrade-note", chapterIndex: 5, file: "lvm.c", line: 1512,
    text: "Verify the captured ADD operands", excerpt: "vmcase(OP_ADD)",
    createdAt: baseline.updatedAt, updatedAt: baseline.updatedAt,
  }];
  await page.addInitScript((data) => localStorage.setItem("lua-internals-lab.workspace.v2", JSON.stringify(data)), baseline);
  await ready(page);
  await expect(page.locator(".editor-codemirror")).toHaveAttribute("data-code", baseline.machineCode);
  await expect(page.locator(".cm-breakpoint-marker")).toHaveCount(1);
  await expect(page.locator(".timeline-current")).toHaveText("Step 00000");
  await expect(page.getByRole("button", { name: "Replay to step 2" })).toBeVisible();
  await page.keyboard.press("Control+k");
  const query = page.getByRole("searchbox", { name: "Find a command" });
  await query.fill("Export workspace");
  const download = page.waitForEvent("download");
  await query.press("Enter");
  const path = await (await download).path();
  const exported = JSON.parse(await readFile(path!, "utf8"));
  expect(exported).toMatchObject({
    machineCode: baseline.machineCode,
    machineBreakpoints: baseline.machineBreakpoints,
    machineWatches: baseline.machineWatches,
    replayTarget: baseline.replayTarget,
    completedStops: baseline.completedStops,
    notes: [{ text: baseline.notes[0].text }],
  });
});

test("Machine restores manual bytecode scroll after visiting Explore", async ({ page }) => {
  await ready(page);
  await page.getByLabel("Lua source editor").fill([
    "local total = 0",
    ...Array.from({ length: 160 }, (_, i) => `total = total + ${i + 1}`),
    "return total",
  ].join("\n"));
  await expect(page.locator(".machine-v2-bytecode-head")).toContainText(/\d{3} instructions/);
  const grid = page.getByLabel("Virtualized disassembly grid");
  await grid.evaluate((element) => { element.scrollTop = 640; });
  await expect.poll(() => grid.evaluate((element) => element.scrollTop)).toBe(640);
  await page.getByRole("button", { name: "Commands", exact: true }).click();
  const query = page.getByRole("searchbox", { name: "Find a command" });
  await query.fill("Explore");
  await query.press("Enter");
  await expect(grid).toHaveCount(0);
  await page.getByRole("navigation", { name: "Workspace view" }).getByRole("button", { name: "Machine", exact: true }).click();
  await expect.poll(() => grid.evaluate((element) => element.scrollTop)).toBe(640);
  await expect(page.locator(".timeline-current")).toHaveText("Step 00000");
});

test("long-range replay distinguishes VM steps, hooks and prototype-local PCs", async ({ page }) => {
  await ready(page);
  await page.getByLabel("Lua source editor").fill("local i=0 while true do i=i+1 end");
  const input = page.getByLabel("Go to VM step");
  await input.fill("10000");
  await page.getByRole("button", { name: "Go", exact: true }).click();
  await expect(page.locator(".timeline-current")).toHaveText("Step 10000", { timeout: 60_000 });
  await expect(page.getByLabel("Execution timeline")).toHaveAttribute("max", "10000");
  await page.getByRole("button", { name: "Tracks", exact: true }).click();
  await page.getByRole("group", { name: "Timeline tracks" }).getByRole("button", { name: "Events", exact: true }).click();
  const markers = page.getByRole("group", { name: "Events markers", exact: true });
  await expect(markers.getByRole("button").first()).toHaveAccessibleName(/steps 1 to/);
  await expect(markers.getByRole("button").last()).toHaveAccessibleName(/to 10000:/);
  await expect(markers.locator('button[tabindex="0"]')).toHaveCount(1);
  await page.getByRole("button", { name: "Hide tracks" }).click();
  await input.fill("-50");
  await input.press("Enter");
  await expect(page.locator(".timeline-current")).toHaveText("Step 09950", { timeout: 60_000 });
  await page.getByLabel("Go to coordinate").selectOption("PC");
  await page.getByLabel("Go to PC").fill("1");
  await page.getByLabel("Go to PC").press("Enter");
  await expect(page.locator(".active-instruction")).toHaveAttribute("data-pc", "1");
  await expect(page.locator(".timeline-current")).toHaveText("Step 09950");
  await page.getByLabel("Go to coordinate").selectOption("hook");
  await page.getByLabel("Go to hook").fill("1");
  await page.getByLabel("Go to hook").press("Enter");
  await expect(page.locator(".timeline-event")).toContainText("C micro-step 1 ");
});

test("raw selection copies byte ranges and preserves execution", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await ready(page);
  await page.getByRole("tab", { name: "Raw memory" }).click();
  const input = page.getByLabel("Go to memory address");
  await input.fill("0x100");
  await input.press("Enter");
  await page.keyboard.press("Shift+ArrowRight");
  await expect(page.locator(".hex-bytes .hex-selected-byte")).toHaveCount(2);
  await page.getByRole("button", { name: "Copy 2 bytes" }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toMatch(/^[a-f0-9]{2} [a-f0-9]{2}$/);
  await expect(page.locator(".timeline-current")).toHaveText("Step 00000");
});

test("caller selection survives stepping and reports when the activation exits", async ({ page }) => {
  await ready(page);
  await page.getByLabel("Lua source editor").fill([
    "local function inner(x)",
    "  x = x + 1",
    "  x = x + 1",
    "  return x",
    "end",
    "local answer = inner(40)",
    "return answer",
  ].join("\n"));
  const forward = page.getByRole("button", { name: "Step forward", exact: true });
  await expect(forward).toBeEnabled();
  const caller = page.locator(".machine-v2-frame:not(.machine-v2-frame-live)").filter({
    has: page.locator("small[title^='Activation']"),
  }).first();
  const step = page.locator(".timeline-current");
  for (let i = 0; i < 10 && !(await caller.isVisible()); i++) {
    await forward.click();
    await expect(step).toHaveText(`Step ${String(i + 1).padStart(5, "0")}`);
  }
  await expect(caller).toBeVisible();
  await caller.click();
  const activation = await caller.locator("small").innerText();
  const previous = await step.innerText();
  await forward.click();
  await expect(step).not.toHaveText(previous);
  await expect(caller).toHaveAttribute("aria-current", "true");
  await expect(caller.locator("small")).toHaveText(activation);
  await page.locator(".machine-v2-frame-live").click();
  const unavailable = page.getByText("The selected frame activation is no longer available.");
  for (let i = 0; i < 8 && !(await unavailable.isVisible()); i++) {
    const position = await step.innerText();
    await forward.click();
    await expect(step).not.toHaveText(position);
  }
  await expect(unavailable).toBeVisible();
});

test("inspection Back restores bytecode, registers, table storage, string and raw memory", async ({ page }) => {
  await ready(page);
  await page.getByLabel("Lua source editor").fill('local t = {payload = "hello from node"}\nreturn t.payload');
  const instruction = page.locator(".disassembly-select").filter({ hasText: "GETFIELD" }).first();
  await expect(instruction).toBeVisible();
  const seek = page.getByLabel("Go to VM step");
  await seek.fill("4");
  await seek.press("Enter");
  const liveStep = page.locator(".timeline-current");
  await expect(liveStep).toHaveText("Step 00004");
  await instruction.click();
  const selectedPc = await page.locator(".disassembly-row.active-instruction").getAttribute("data-pc");
  const inspector = page.getByRole("region", { name: "Context inspector" });
  await inspector.getByRole("button", { name: "Inspect R0", exact: true }).click();
  await inspector.getByRole("button", { name: "Inspect referenced object" }).click();
  await inspector.getByRole("button", { name: "Show raw bytes" }).waitFor();
  const physical = page.getByRole("button", { name: "Physical storage" });
  await physical.click();
  const node = page.locator(".machine-v2-physical-table tr").filter({ hasText: "hello from node" });
  await expect(node).toContainText(/node #\d+/);
  await node.getByRole("button", { name: /hello from node/ }).click();
  await expect(inspector.locator("strong")).toContainText(/string/i);
  await inspector.getByRole("button", { name: "Show raw bytes" }).click();
  await expect(page.getByLabel("Virtualized WASM memory hex viewer")).toBeFocused();
  await inspector.getByRole("button", { name: "Open object type in C" }).click();
  await expect(page.locator(".reference-pane")).toContainText("TString");

  const back = page.getByRole("button", { name: "Inspection back" });
  await back.click();
  await expect(page.getByLabel("Virtualized WASM memory hex viewer")).toBeVisible();
  await back.click();
  await expect(inspector.locator("strong")).toContainText(/string/i);
  await back.click();
  await expect(physical).toHaveAttribute("aria-pressed", "true");
  await expect(node).toBeVisible();
  await back.click();
  await back.click();
  await expect(inspector.getByRole("button", { name: "Inspect referenced object" })).toBeVisible();
  await back.click();
  await expect(page.locator(".disassembly-row.active-instruction")).toHaveAttribute("data-pc", selectedPc!);
  await expect(liveStep).toHaveText("Step 00004");
});

test.describe("touch investigation", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test("tabs, inspector and selected unit remain usable after forward and reverse execution", async ({ page }) => {
    await ready(page);
    await page.getByLabel("Lua source editor").fill("local t = {answer = 42}\nlocal value = t.answer\nreturn value");
    const deck = page.getByRole("navigation", { name: "Execution controls" });
    await deck.getByRole("button", { name: "Options" }).tap();
    await page.getByLabel("Step unit").selectOption("line");
    await deck.getByRole("button", { name: "Options" }).tap();
    const tabs = page.getByRole("tablist", { name: "Workspace panes" });
    const code = tabs.getByRole("tab", { name: "Instructions" });
    await code.tap();
    const step = page.locator(".timeline-current");
    await deck.getByRole("button", { name: "Step forward" }).tap();
    await expect(step).not.toHaveText("Step 00000");
    const stepNumber = async () => Number((await step.innerText()).match(/\d+/)?.[0]);
    const forwardPosition = await stepNumber();
    await expect(code).toHaveAttribute("aria-selected", "true");
    await tabs.getByRole("tab", { name: "Call stack / Registers" }).tap();
    await expect(page.locator(".machine-v2-register-table")).toBeVisible();
    await tabs.getByRole("tab", { name: "Object memory" }).tap();
    const history = page.getByRole("button", { name: "Show history and inspectors" });
    await history.tap();
    await page.getByRole("tab", { name: "Raw memory" }).tap();
    await expect(page.getByLabel("Virtualized WASM memory hex viewer")).toBeVisible();
    await deck.getByRole("button", { name: "Step back" }).tap();
    await expect.poll(stepNumber).toBeLessThan(forwardPosition);
    await expect(tabs.getByRole("tab", { name: "Object memory" })).toHaveAttribute("aria-selected", "true");
    await page.getByRole("button", { name: "Hide history and inspectors" }).tap();
    await code.tap();
    await expect(page.locator(".disassembly-row").first()).toBeVisible();
  });
});

test.describe("narrow tab indicators", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test("inactive tabs report changes and compile errors without shifting layout", async ({ page }) => {
    await ready(page);
    const tabs = page.getByRole("tablist", { name: "Workspace panes" });
    const source = tabs.getByRole("tab", { name: /^Lua/ });
    const state = tabs.getByRole("tab", { name: /^Call stack/ });
    const before = await state.boundingBox();
    await page.getByLabel("Lua source editor").fill("local x = 1\nlocal y = x + 1\nreturn y");
    await page.getByRole("navigation", { name: "Execution controls" }).getByRole("button", { name: "Step forward" }).tap();
    await state.tap();
    await source.tap();
    await expect(state).toHaveAccessibleName(/^Call stack \/ Registers$/);
    await expect(state).toHaveAccessibleDescription(/register or frame changed/);
    await expect(state.locator(".machine-v2-narrow-indicator")).toHaveCSS("position", "absolute");
    const after = await state.boundingBox();
    expect(after?.width).toBe(before?.width);
    expect(after?.height).toBe(before?.height);
    await state.tap();
    await expect(state).not.toHaveAccessibleDescription(/register or frame changed/);
    await source.tap();
    await page.getByLabel("Lua source editor").fill("local x = = 1");
    await state.tap();
    await expect(source).toHaveAccessibleDescription(/compile error/);
    await expect(source.locator(".machine-v2-narrow-indicator-error")).toHaveText("!");
  });
});

test("event track keeps the full recorded range distributed across markers", async ({ page }) => {
  await ready(page);
  await page.getByLabel("Lua source editor").fill("local n = 0\nfor i = 1, 4000 do n = n + #tostring(i) end\nreturn n");
  const input = page.getByLabel("Go to VM step");
  await input.fill("10000");
  await page.getByRole("button", { name: "Go", exact: true }).click();
  await expect(page.locator(".timeline-current")).toHaveText("Step 10000", { timeout: 60_000 });
  await page.getByRole("button", { name: "Tracks", exact: true }).click();
  await page.getByRole("group", { name: "Timeline tracks" }).getByRole("button", { name: "Events", exact: true }).click();
  const markers = page.getByRole("group", { name: "Events markers", exact: true }).getByRole("button");
  const names = await markers.evaluateAll((elements) => elements.map((element) => element.getAttribute("aria-label") ?? ""));
  const positions = names.map((name) => Number(name.match(/steps (\d+)/)?.[1] ?? name.match(/at (\d+)/)?.[1]));
  console.log(names.length, names.slice(0, 2), names.slice(-2));
  expect(positions.every(Number.isFinite)).toBe(true);
  const deciles = new Set(positions.map((position) => Math.min(9, Math.floor(position / 1000))));
  expect(deciles.size).toBeGreaterThanOrEqual(9);
  expect(Math.min(...positions)).toBeLessThan(1000);
  expect(Math.max(...positions)).toBeGreaterThanOrEqual(9000);
});

test("status announcements cover completion, runtime errors and explicit replay without per-step chatter", async ({ page }) => {
  await ready(page);
  const announcer = page.locator('span[aria-live]').filter({ hasText: /./ }).first();
  await expect(announcer).toHaveAttribute("aria-live", "polite");
  await page.getByLabel("Lua source editor").fill("local t = nil\nreturn t.field");
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await expect(page.locator(".machine-status")).toHaveAttribute("data-status", "Runtime error");
  await expect(page.locator('span[aria-live="polite"]').filter({ hasText: /Lua runtime error/ })).toHaveCount(1);
  await page.getByLabel("Lua source editor").fill("local x = 1\nreturn x");
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await expect(page.locator(".machine-status")).toHaveAttribute("data-status", "Finished");
  await expect(page.locator('span[aria-live="polite"]').filter({ hasText: /Chunk completed/ })).toHaveCount(1);
  await page.getByLabel("Go to VM step").fill("1");
  await page.getByLabel("Go to VM step").press("Enter");
  await expect(page.locator(".timeline-current")).toHaveText("Step 00001");
});

test.describe("touch target sizes", () => {
  for (const viewport of [{ width: 360, height: 800 }, { width: 390, height: 844 }]) {
    test.describe(`${viewport.width}×${viewport.height}`, () => {
      test.use({ viewport, hasTouch: true, isMobile: true });
      test("primary execution controls are at least 44 CSS px and do not scroll horizontally", async ({ page }) => {
        await ready(page);
        const deck = page.getByRole("navigation", { name: "Execution controls" });
        for (const name of ["Step back", "Step forward", "Options"]) {
          const box = await deck.getByRole("button", { name, exact: true }).boundingBox();
          expect(box?.width, name).toBeGreaterThanOrEqual(44);
          expect(box?.height, name).toBeGreaterThanOrEqual(44);
        }
        const overflow = await deck.evaluate((element) => element.scrollWidth - element.clientWidth);
        expect(overflow).toBeLessThanOrEqual(0);
        const tabs = page.getByRole("tablist", { name: "Workspace panes" }).getByRole("tab");
        for (let index = 0; index < 5; index += 1) {
          const box = await tabs.nth(index).boundingBox();
          expect(box?.height ?? 0).toBeGreaterThanOrEqual(24);
        }
      });
    });
  }
});
