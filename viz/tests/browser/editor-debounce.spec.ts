import { expect, test } from "@playwright/test";

test("editor compile debounce resets across a burst and loads only the final source", async ({ page }) => {
  await page.clock.install();
  await page.addInitScript(() => {
    const loads: string[] = [];
    Object.defineProperty(window, "__editorLoads", { value: loads });
    const original = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (message: unknown, options?: StructuredSerializeOptions | Transferable[]) {
      if (typeof message === "object" && message !== null && "type" in message && message.type === "LOAD") {
        loads.push(String((message as { code?: unknown }).code ?? ""));
      }
      Reflect.apply(original, this, [message, options]);
    };
  });
  await page.goto("/");
  await expect(page.locator(".timeline-event")).toContainText(/Lua 5\.5\.1 runtime ready/, { timeout: 30_000 });
  await page.clock.pauseAt(await page.evaluate(() => new Date(Date.now() + 60_000)));
  await page.evaluate(() =>
    (window as unknown as Window & { __editorLoads: string[] }).__editorLoads.splice(0));

  const editor = page.getByLabel("Lua source editor");
  await editor.fill("return 101");
  await page.clock.runFor(100);
  await editor.fill("return 202");
  await page.clock.runFor(149);
  expect(await page.evaluate(() =>
    (window as unknown as Window & { __editorLoads: string[] }).__editorLoads)).toEqual([]);

  await page.clock.runFor(1);
  await expect.poll(() => page.evaluate(() =>
    (window as unknown as Window & { __editorLoads: string[] }).__editorLoads))
    .toEqual(["return 202"]);
});
