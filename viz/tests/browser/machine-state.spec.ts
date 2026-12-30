import { expect, test, type Page } from "@playwright/test";

async function waitReady(page: Page) {
  await page.goto("/");
  await expect(page.locator(".timeline-event")).toHaveText("Lua 5.5.1 runtime ready", { timeout: 30_000 });
  await page.waitForFunction(() => document.querySelectorAll(".disassembly-row").length > 0, undefined, { timeout: 15_000 });
}

async function stepNumber(page: Page) {
  return Number((await page.locator(".timeline-current").innerText()).match(/(\d+)/)?.[1] ?? -1);
}

test("Machine theme and pane sizes persist, and narrow layouts hide desktop splitters", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await waitReady(page);
  const shell = page.locator(".machine-shell");
  await expect(shell).toHaveAttribute("data-machine-theme", "light");
  const theme = page.getByRole("button", { name: "Dark theme", exact: true });
  await theme.click();
  await expect(shell).toHaveAttribute("data-machine-theme", "dark");
  await page.getByRole("button", { name: "Light theme", exact: true }).click();
  const separator = page.getByRole("separator", { name: "Resize source and bytecode" });
  const source = page.locator('[data-machine-area="editor"]');
  const initialWidth = (await source.boundingBox())!.width;
  await separator.press("ArrowRight");
  expect((await source.boundingBox())!.width).toBeGreaterThan(initialWidth);
  const handle = (await separator.boundingBox())!;
  await page.mouse.move(handle.x + handle.width / 2, handle.y + 30);
  await page.mouse.down();
  await page.mouse.move(handle.x + 65, handle.y + 30, { steps: 3 });
  await page.mouse.up();
  const position = await separator.getAttribute("aria-valuenow");
  expect(Number(position)).toBeGreaterThan(36);
  const inspectorResize = page.getByRole("separator", { name: "Resize history and inspector area" });
  await inspectorResize.press("ArrowUp");
  const inspectorHeight = await inspectorResize.getAttribute("aria-valuenow");
  expect(Number(inspectorHeight)).toBeGreaterThan(178);
  await page.reload();
  await expect(shell).toHaveAttribute("data-machine-theme", "light");
  await expect(separator).toHaveAttribute("aria-valuenow", position!);
  await expect(inspectorResize).toHaveAttribute("aria-valuenow", inspectorHeight!);
  const explore = page.getByRole("navigation", { name: "Workspace view" });
  await explore.locator("summary").click();
  await explore.getByRole("button", { name: /^Reference/ }).click();
  await expect(page.locator(".app-shell")).toHaveAttribute("data-machine-theme", "light");
  await expect(page.locator(".app-shell")).toHaveCSS("color-scheme", "light");
  await page.getByRole("button", { name: "Machine", exact: true }).click();
  await expect(page.locator(".app-shell")).toHaveAttribute("data-machine-theme", "light");
  await page.setViewportSize({ width: 730, height: 705 });
  await expect(separator).toBeHidden();
  await expect(page.getByRole("tablist", { name: "Workspace panes" })).toBeVisible();
});

test("execution unit, speed and active inspector persist across reload", async ({ page }) => {
  await waitReady(page);
  await page.getByLabel("Step unit").selectOption("line");
  await page.getByLabel("Execution speed").selectOption("25");
  await page.getByRole("button", { name: "Physical details" }).click();
  await page.getByRole("tab", { name: "Watches", exact: true }).click();
  await page.reload();
  await expect(page.locator(".timeline-event")).toHaveText("Lua 5.5.1 runtime ready", { timeout: 30_000 });
  await page.waitForFunction(() => document.querySelectorAll(".disassembly-row").length > 0, undefined, { timeout: 15_000 });
  await expect(page.getByLabel("Step unit")).toHaveValue("line");
  await expect(page.getByLabel("Execution speed")).toHaveValue("25");
  await expect(page.getByRole("button", { name: "Hide physical details" })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Watches", exact: true })).toHaveAttribute("aria-selected", "true");
});

test("captured event stepping stays relative and invalid programs ignore run shortcuts", async ({ page }) => {
  test.setTimeout(90_000);
  await waitReady(page);
  const forward = page.getByRole("button", { name: "Step forward", exact: true });
  await forward.click();
  await expect.poll(() => stepNumber(page)).toBe(1);

  await page.keyboard.press("m");
  await expect(page.locator(".timeline-event")).toContainText(/C micro-step (\d+)/, { timeout: 15_000 });
  const forwardMessage = await page.locator(".timeline-event").innerText();
  const forwardHook = Number(forwardMessage.match(/C micro-step (\d+)/)?.[1] ?? 0);
  expect(forwardHook).toBeGreaterThan(0);
  expect(await stepNumber(page)).toBeGreaterThan(0);

  await page.keyboard.press("b");
  await expect.poll(async () => {
    const message = await page.locator(".timeline-event").innerText();
    return Number(message.match(/C micro-step (\d+)/)?.[1] ?? 0);
  }, { timeout: 15_000 }).toBe(forwardHook - 1);
  expect(await stepNumber(page)).toBeGreaterThan(0);

  const editor = page.getByLabel("Lua source editor");
  await editor.fill("local =");
  await expect(page.locator(".compile-diagnostic")).toContainText("Compile error", { timeout: 10_000 });
  const stalled = await stepNumber(page);
  await page.locator(".timeline-current").click();
  await page.keyboard.press("Space");
  await page.waitForTimeout(400);
  expect(await stepNumber(page)).toBe(stalled);
  await page.keyboard.press("F10");
  await page.waitForTimeout(300);
  expect(await stepNumber(page)).toBe(stalled);
  await expect(page.getByRole("button", { name: "Run", exact: true })).toBeDisabled();

  await editor.fill("return 42");
  await expect(page.locator(".compile-diagnostic")).toHaveCount(0, { timeout: 10_000 });
  await page.waitForTimeout(700);
  await page.locator(".timeline-current").click();
  const before = await stepNumber(page);
  await page.keyboard.press("F10");
  await expect.poll(() => stepNumber(page)).toBe(before + 1);
});

test("saved local watch intent restores after explicit replay", async ({ page }) => {
  test.setTimeout(90_000);
  await waitReady(page);
  const editor = page.getByLabel("Lua source editor");
  await editor.fill("local a = { x = 1 }\nlocal b = a\nb.x = 2\nlocal c = { x = 3 }\nb = c\nreturn a.x");
  await expect(page.locator(".compile-diagnostic")).toHaveCount(0, { timeout: 10_000 });
  await page.waitForTimeout(700);
  for (let index = 0; index < 4; index++) {
    const before = await stepNumber(page);
    await page.getByRole("button", { name: "Step forward", exact: true }).click();
    await expect.poll(() => stepNumber(page)).toBe(before + 1);
  }
  await page.getByRole("tab", { name: "Watches", exact: true }).click();
  const form = page.locator(".machine-v2-watch-form");
  await form.locator("select").first().selectOption("local");
  await form.getByLabel("Local name").fill("b");
  await form.getByRole("button", { name: "Add watch" }).click();
  await expect(page.locator(".machine-v2-watch-row").filter({ hasText: "local b" })).toBeVisible();
  await page.waitForTimeout(700);
  await page.reload();
  await expect(page.locator(".machine-v2-machine")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(".replay-banner")).toContainText("step 4");
  await page.locator(".replay-banner").getByRole("button", { name: "Replay to step 4" }).click();
  await expect.poll(() => stepNumber(page), { timeout: 15_000 }).toBe(4);
  await page.getByRole("tab", { name: /^Watches/ }).click();
  await expect(page.locator(".machine-v2-watch-row").filter({ hasText: "local b" })).toBeVisible({ timeout: 15_000 });
});

test("directly pins an observed frame local into Watches", async ({ page }) => {
  test.setTimeout(60_000);
  await waitReady(page);
  const editor = page.getByLabel("Lua source editor");
  await editor.fill("local x = 7\nlocal y = x\nreturn y");
  await expect(page.locator(".compile-diagnostic")).toHaveCount(0, { timeout: 10_000 });
  await page.waitForTimeout(700);
  await page.getByRole("button", { name: "Step forward", exact: true }).click();
  await expect.poll(() => stepNumber(page)).toBe(1);
  await page.getByRole("button", { name: "Step forward", exact: true }).click();
  await expect.poll(() => stepNumber(page)).toBe(2);
  const pin = page.getByRole("button", { name: /Pin local x from frame/ }).first();
  await expect(pin).toBeVisible();
  await pin.click();
  await page.getByRole("tab", { name: /^Watches/ }).click();
  await expect(page.locator(".machine-v2-watch-row").filter({ hasText: "local x" })).toBeVisible();
});

test("visual timeline exposes recorded execution ticks and seeks only on activation", async ({ page }) => {
  test.setTimeout(60_000);
  await waitReady(page);
  for (let index = 0; index < 4; index++) {
    const before = await stepNumber(page);
    await page.getByRole("button", { name: "Step forward", exact: true }).click();
    await expect.poll(() => stepNumber(page)).toBe(before + 1);
  }
  await page.getByRole("button", { name: "Tracks", exact: true }).click();
  await expect(page.getByRole("group", { name: "Timeline tracks" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Events", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Execution", exact: true }).click();
  const tick = page.getByRole("button", { name: /^transition at 1:/ }).first();
  await expect(tick).toBeVisible();
  expect(await stepNumber(page)).toBe(4);
  await tick.click({ timeout: 5_000 });
  await expect.poll(() => stepNumber(page), { timeout: 15_000 }).toBe(1);
});

test("saved replay target restores text at step zero and seeks only on explicit replay", async ({ page }) => {
  test.setTimeout(90_000);
  await waitReady(page);
  await page.getByRole("button", { name: "Step forward", exact: true }).click();
  await page.getByRole("button", { name: "Step forward", exact: true }).click();
  await expect.poll(() => stepNumber(page)).toBe(2);
  await page.waitForTimeout(700);
  await page.reload();
  await expect(page.locator(".machine-v2-machine")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(".replay-banner")).toContainText("Saved replay target");
  await expect(page.locator(".replay-banner")).toContainText("step 2");
  await expect(page.locator(".timeline-current")).toHaveText("Step 00000");
  await expect(page.locator(".editor-codemirror")).toHaveAttribute("data-code", /local a = \{ x = 42 \}/);
  await page.locator(".replay-banner").getByRole("button", { name: "Replay to step 2" }).click();
  await expect.poll(() => stepNumber(page), { timeout: 15_000 }).toBe(2);
  await expect(page.locator(".replay-banner")).toHaveCount(0);
});

test("visual experiment requires an explicit prediction and reports only captured runtime changes", async ({ page }) => {
  test.setTimeout(60_000);
  await waitReady(page);
  await page.getByText("Explore captured execution and labs", { exact: true }).click();
  const example = page.getByLabel("Choose an example");
  await example.selectOption("locals");
  await expect(page.locator(".editor-codemirror")).toHaveAttribute("data-code", /local count = 2/);
  await expect(page.getByRole("button", { name: "Step once", exact: true })).toBeDisabled();
  await page.getByRole("radio", { name: "At least one state change will be recorded" }).check();
  const step = page.getByRole("button", { name: "Step once", exact: true });
  await expect(step).toBeEnabled();
  await step.click();
  await expect.poll(() => stepNumber(page), { timeout: 15_000 }).toBeGreaterThan(0);
  await expect(page.locator(".ve-comparison")).toContainText("Observed:");
  await expect(page.locator(".ve-comparison")).toContainText(/recorded state change/);
  const firstOutcome = await page.locator(".ve-comparison p").nth(1).innerText();
  const stepForward = page.getByRole("button", { name: "Step forward" });
  if (await stepForward.isEnabled()) {
    const before = await stepNumber(page);
    await stepForward.click();
    await expect.poll(() => stepNumber(page), { timeout: 15_000 }).toBeGreaterThan(before);
    await expect(page.locator(".ve-comparison p").nth(1)).toHaveText(firstOutcome);
  }
});

test("captured instruction playback advances through recorded phases and reverses by runtime step", async ({ page }) => {
  await waitReady(page);
  const forward = page.getByRole("button", { name: "Step forward" });
  const start = await stepNumber(page);
  await forward.click();
  await expect.poll(() => stepNumber(page), { timeout: 15_000 }).toBeGreaterThan(start);

  await page.getByText("Explore captured execution and labs", { exact: true }).click();
  const playback = page.getByText("Animate captured instruction", { exact: true });
  await expect(playback).toBeVisible();
  await playback.click();
  const panel = page.locator(".instruction-playback");
  await expect(panel).toContainText("Read · captured operands");
  await panel.getByRole("button", { name: "Play", exact: true }).click();
  await expect(panel).toContainText("Execute · captured outcome");
  const beforeReverse = await stepNumber(page);
  await panel.getByRole("button", { name: "Reverse navigation" }).click();
  await expect.poll(() => stepNumber(page), { timeout: 15_000 }).toBeLessThan(beforeReverse);
});

test("reduced-motion preference disables automatic playback but keeps manual phase navigation", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await waitReady(page);
  await page.getByRole("button", { name: "Step forward", exact: true }).click();
  await expect.poll(() => stepNumber(page), { timeout: 15_000 }).toBe(1);
  await page.getByText("Explore captured execution and labs", { exact: true }).click();
  await page.getByText("Animate captured instruction", { exact: true }).click();

  const playback = page.locator(".instruction-playback");
  await expect(playback.getByRole("button", { name: "Playback disabled by reduced-motion preference" })).toBeDisabled();
  await expect(playback).toContainText("automatic playback is disabled");
  await playback.getByRole("button", { name: "Next phase" }).click();
  await expect(playback).toContainText("Execute · captured outcome");
});

test("animated execution flow highlights captured read, execute and write stages", async ({ page }) => {
  await waitReady(page);
  await page.getByRole("button", { name: "Step forward", exact: true }).click();
  await expect.poll(() => stepNumber(page), { timeout: 15_000 }).toBe(1);

  await page.getByText("Explore captured execution and labs", { exact: true }).click();
  await page.getByText("Animate captured instruction", { exact: true }).click();
  const flow = page.locator(".instruction-playback__flow");
  await expect(flow).toHaveAttribute("data-phase", "read");
  await expect(flow.locator('[data-stage="read"]')).toHaveAttribute("aria-current", "step");
  await expect(flow.locator('[data-stage="read"]')).toContainText(/operand/);
  await expect(flow.locator('[data-stage="execute"]')).toContainText(/completed|called|returned|yielded|errored/);
  await expect(flow.locator('[data-stage="write"]')).toContainText(/change/);

  await flow.locator('[data-stage="write"]').click();
  await expect(flow).toHaveAttribute("data-phase", "write");
  await expect(flow.locator('[data-stage="write"]')).toHaveAttribute("aria-current", "step");
  await expect(page.locator(".instruction-playback__panel")).toContainText("Write · captured changes");

  await flow.locator('[data-stage="read"]').click();
  await page.locator(".instruction-playback").getByRole("button", { name: "Play", exact: true }).click();
  await expect(flow).toHaveClass(/is-animating/);
  await flow.locator('[data-stage="write"]').click();
  await expect(flow).not.toHaveClass(/is-animating/);
});

test("state comparison pins two explicit runtime snapshots", async ({ page }) => {
  await waitReady(page);
  const forward = page.getByRole("button", { name: "Step forward" });
  await forward.click();
  await expect.poll(() => stepNumber(page), { timeout: 15_000 }).toBe(1);
  await page.getByText("Explore captured execution and labs", { exact: true }).click();
  await page.getByText("Compare two captured states", { exact: true }).click();
  await page.getByRole("button", { name: "Pin current snapshot as A" }).click();
  await forward.click();
  await expect.poll(() => stepNumber(page), { timeout: 15_000 }).toBe(2);
  await page.getByRole("button", { name: "Pin current snapshot as B" }).click();
  await expect(page.getByRole("list", { name: "Register comparison results" })).toBeVisible();
  await expect(page.locator(".state-comparison-entry").first()).toBeVisible();
});

test("laboratory selector opens evidence-backed modules only after explicit selection", async ({ page }) => {
  await waitReady(page);
  await page.getByText("Explore captured execution and labs", { exact: true }).click();
  await page.getByText("Explore Lua internals laboratories", { exact: true }).click();
  const selector = page.getByLabel("Laboratory module");
  await expect(selector).toHaveValue("");
  await expect(page.getByText("Select a module to open its workspace.")).toBeVisible();
  await selector.selectOption("closures");
  await expect(page.getByRole("heading", { name: "Closures lab" })).toBeVisible();
  await expect(page.getByText("Pointer strings are not used to infer closure ownership or lifetime.")).toBeVisible();
  await selector.selectOption("compiler");
  await expect(page.getByRole("heading", { name: "Compiler lab" })).toBeVisible();
  await expect(page.getByText(/Lexer tokens, token boundaries, parser decisions/)).toBeVisible();
});

test("comparative experiment correlates completed runtime outcomes for two explicit variant runs", async ({ page }) => {
  test.setTimeout(60_000);
  await waitReady(page);
  await page.getByText("Explore captured execution and labs", { exact: true }).click();
  await page.getByText("Compare two explicit program runs", { exact: true }).click();
  const first = page.locator(".comparative-card").nth(0);
  const second = page.locator(".comparative-card").nth(1);

  await first.getByLabel("Choose variant 1").selectOption("one-table");
  await first.getByLabel("Edit variant 1 program").fill("local renamed = { x = 1 }\nlocal alias = renamed\nreturn alias");
  await first.locator('input[type="radio"]').nth(3).check();
  await first.getByRole("button", { name: "Run", exact: true }).click();
  await expect(first.locator(".comparative-result")).toContainText("Captured outcome:", { timeout: 20_000 });
  await expect(first.locator(".comparative-result")).toContainText("Prediction matches captured outcome.");

  await second.getByLabel("Choose variant 2").selectOption("two-tables");
  await second.locator('input[type="radio"]').nth(5).check();
  await second.getByRole("button", { name: "Run", exact: true }).click();
  await expect(second.locator(".comparative-result")).toContainText("Captured outcome:", { timeout: 20_000 });
  await expect(second.locator(".comparative-result")).toContainText("allocation record");
  await expect(second.locator(".comparative-result")).toContainText("Prediction matches captured outcome.");
  await expect(page.locator(".comparative-cross-run")).toContainText("First observed allocation divergence");
});

test.describe("phone touch layout", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("phone history starts closed and the More menu can switch themes", async ({ page }) => {
    await waitReady(page);
    const history = page.getByRole("button", { name: "Show history and inspectors" });
    await expect(history).toHaveAttribute("aria-expanded", "false");
    await expect(page.getByRole("tab", { name: "Changes" })).toBeHidden();
    await history.tap();
    await expect(page.getByRole("tab", { name: "Changes" })).toBeVisible();
    await page.getByRole("button", { name: "Hide history and inspectors" }).tap();
    await expect(page.getByRole("tab", { name: "Changes" })).toBeHidden();

    await page.getByRole("button", { name: "More", exact: true }).tap();
    await page.getByRole("button", { name: /^Switch to light theme/ }).tap();
    await expect(page.locator(".machine-shell")).toHaveAttribute("data-machine-theme", "light");
    await expect(page.getByRole("button", { name: "More", exact: true })).toBeFocused();
  });

  test("phone tabs keep full labels, scroll horizontally and meet touch target size", async ({ page }) => {
    await waitReady(page);
    const tabs = page.getByRole("tablist", { name: "Workspace panes" });
    await expect(tabs).toBeVisible();
    const labels = await tabs.getByRole("tab").allInnerTexts();
    expect(labels).toEqual(["Source", "Code", "State", "Effects", "Heap"]);
    await expect(tabs.getByRole("tab", { name: "Call stack / Registers" })).toBeVisible();
    for (const tab of await tabs.getByRole("tab").all()) {
      expect((await tab.boundingBox())!.height).toBeGreaterThanOrEqual(40);
    }
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    await tabs.getByRole("tab", { name: "Object memory" }).tap();
    await expect(page.locator('[data-machine-area="objects"]')).toBeVisible();
  });

  test("phone execution controls sit in a bottom bar with large primary targets", async ({ page }) => {
    await waitReady(page);
    const bar = page.getByRole("navigation", { name: "Execution controls" });
    await expect(bar).toBeVisible();
    const step = bar.getByRole("button", { name: "Step forward" });
    expect((await step.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    const barBox = (await bar.boundingBox())!;
    expect(barBox.y + barBox.height).toBeGreaterThan(830);
    expect(barBox.height).toBeLessThanOrEqual(70);
    await expect(page.locator(".toolbar .execution-controls")).toHaveCount(0);
    await step.tap();
    await expect(page.locator(".timeline-current")).toContainText("Step 00001");
    const views = page.getByRole("navigation", { name: "Workspace view" });
    await views.locator("summary").tap();
    await views.getByRole("button", { name: /^All tools/ }).tap();
    await expect(page.getByRole("navigation", { name: "Execution controls" })).toHaveCount(0);
  });
});
