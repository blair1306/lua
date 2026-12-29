import { expect, test } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";

test("worker compile-to-disassembly stays below 15 ms after the editor debounce", async ({ page }) => {
  await page.addInitScript(() => {
    type Load = { code: string };
    const tracker = {
      pending: [] as Load[],
      measurements: [] as Array<{ code: string; workerMs: number }>,
    };
    Object.defineProperty(window, "__workerCompileTracker", { value: tracker });

    const postMessage = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (message: unknown, options?: StructuredSerializeOptions | Transferable[]) {
      if (typeof message === "object" && message !== null && "type" in message &&
        message.type === "LOAD") {
        tracker.pending.push({
          code: "code" in message ? String(message.code) : "",
        });
      }
      Reflect.apply(postMessage, this, [message, options]);
    };

    const descriptor = Object.getOwnPropertyDescriptor(Worker.prototype, "onmessage");
    if (!descriptor?.set || !descriptor.get) throw new Error("Worker onmessage accessor is unavailable");
    Object.defineProperty(Worker.prototype, "onmessage", {
      configurable: descriptor.configurable,
      enumerable: descriptor.enumerable,
      get: descriptor.get,
      set(handler: ((this: Worker, event: MessageEvent) => void) | null) {
        descriptor.set!.call(this, handler && function (this: Worker, event: MessageEvent) {
          const response = event.data;
          if (response?.type === "STATE" && typeof response.compileMs === "number") {
            const load = tracker.pending.shift();
            if (load) tracker.measurements.push({
              code: load.code,
              workerMs: response.compileMs,
            });
          }
          handler.call(this, event);
        });
      },
    });
  });

  await page.goto("/");
  await expect(page.locator(".timeline-event")).toContainText(/Lua 5\.5\.1 runtime ready/, { timeout: 30_000 });
  await page.evaluate(() => {
    const tracker = (window as unknown as Window & {
      __workerCompileTracker: { pending: unknown[]; measurements: unknown[] };
    }).__workerCompileTracker;
    tracker.pending.splice(0);
    tracker.measurements.splice(0);
  });

  const editor = page.getByLabel("Lua source editor");
  for (let index = 0; index < 10; index++) {
    const code = `local value = ${1000 + index}\nreturn value`;
    await editor.fill(code);
    await page.waitForFunction((count) =>
      (window as unknown as Window & {
        __workerCompileTracker: { measurements: unknown[] };
      }).__workerCompileTracker.measurements.length >= count,
    index + 1);
  }

  const measurements = await page.evaluate(() =>
    (window as unknown as Window & {
      __workerCompileTracker: { measurements: Array<{ code: string; workerMs: number }> };
    }).__workerCompileTracker.measurements,
  );
  expect(measurements.map((item) => item.code)).toEqual(
    Array.from({ length: 10 }, (_, index) => `local value = ${1000 + index}\nreturn value`),
  );
  const maxMs = Math.max(...measurements.map((item) => item.workerMs));
  const meanMs = measurements.reduce((sum, item) => sum + item.workerMs, 0) / measurements.length;
  console.log(`Worker compile-to-Proto: 10 samples; mean ${meanMs.toFixed(3)} ms; max ${maxMs.toFixed(3)} ms`);
  const environment = await page.evaluate(() => ({
    userAgent: navigator.userAgent,
    viewport: `${innerWidth}x${innerHeight}`,
  }));
  await mkdir("test-results", { recursive: true });
  await writeFile("test-results/worker-compile-benchmarks.json", JSON.stringify({
    measuredAt: new Date().toISOString(),
    method: "Worker LOAD acceptance through complete Proto decode, before STATE postMessage",
    fixture: "local scalar declaration and return",
    environment,
    thresholdMs: 15,
    meanMs: Number(meanMs.toFixed(3)),
    maxMs: Number(maxMs.toFixed(3)),
    passed: maxMs < 15,
    samples: measurements,
  }, null, 2));
  expect(maxMs).toBeLessThan(15);
});
