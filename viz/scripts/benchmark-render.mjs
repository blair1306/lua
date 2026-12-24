import { writeFile } from "node:fs/promises";
import { chromium } from "@playwright/test";
import { preview } from "vite";

const BUDGET_MS = 4;
const port = 5193;
const server = await preview({
  root: process.cwd(),
  preview: { host: "127.0.0.1", port, strictPort: true },
});
const browser = await chromium.launch({ channel: "chrome", headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const stepOf = async () => {
  const text = await page.locator(".timeline-current").innerText();
  return Number(text.match(/(\d+)/)?.[1] ?? -1);
};
const collect = async (action) => {
  await page.evaluate(() => { window.__luaRenderTimings = []; });
  const before = await stepOf();
  await action();
  await page.waitForFunction((previous) => {
    const text = document.querySelector(".timeline-current")?.textContent ?? "";
    const value = Number(text.match(/(\d+)/)?.[1] ?? -1);
    return value !== previous && value >= 0;
  }, before, { timeout: 10_000 });
  await page.waitForTimeout(30);
  return page.evaluate(() => window.__luaRenderTimings ?? []);
};
try {
  await page.goto(`http://127.0.0.1:${port}/`);
  await page.locator(".timeline-event").filter({ hasText: "Lua 5.5.1 runtime ready" }).waitFor({ timeout: 30_000 });
  await page.getByRole("tab", { name: "Full workbench" }).click();
  await page.locator(".disassembly-row").first().waitFor({ timeout: 15_000 });
  await page.getByLabel("Lua source editor").fill("local total = 0\nfor i = 1, 40 do\n  total = total + i\nend\nreturn total");
  await page.waitForTimeout(700);
  // Warm caches, layout and worker messages before recording samples.
  for (let index = 0; index < 5; index++) {
    const before = await stepOf();
    await page.getByRole("button", { name: "Opcode ▶", exact: true }).click();
    await page.waitForFunction((previous) => {
      const value = Number((document.querySelector(".timeline-current")?.textContent ?? "").match(/(\d+)/)?.[1] ?? -1);
      return value !== previous && value >= 0;
    }, before, { timeout: 10_000 });
  }
  const stepSamples = [];
  for (let index = 0; index < 20; index++) {
    const samples = await collect(async () => {
      await page.getByRole("button", { name: "Opcode ▶", exact: true }).click();
    });
    if (samples.length) stepSamples.push(Math.max(...samples));
  }
  const current = await stepOf();
  const scrubTargets = [];
  for (let index = 0; index < 20; index++) {
    const target = index % 2 === 0
      ? Math.max(0, current - 8 + (index % 5))
      : Math.max(0, current - 2 - (index % 7));
    if (target !== scrubTargets.at(-1)) scrubTargets.push(target);
  }
  const scrubSamples = [];
  for (const target of scrubTargets) {
    const samples = await collect(async () => {
      await page.locator('input[aria-label="Execution timeline"]').evaluate((element, value) => {
        const input = element;
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
        setter.call(input, String(value));
        input.dispatchEvent(new Event("input", { bubbles: true }));
        input.dispatchEvent(new Event("change", { bubbles: true }));
      }, target);
    });
    if (samples.length) scrubSamples.push(Math.max(...samples));
  }
  const median = (values) => {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)] ?? 0;
  };
  const result = {
    budgetMs: BUDGET_MS,
    measuredAt: new Date().toISOString(),
    browser: "Google Chrome via Playwright",
    viewport: "1440x900",
    workload: "Full workbench: single VM opcode steps and timeline SEEK scrubs after warm-up",
    metric: "Worker STATE arrival through React commit/layout effect (performance.now, ms)",
    singleStep: {
      samples: stepSamples.length,
      medianMs: Number(median(stepSamples).toFixed(3)),
      maxMs: Number(Math.max(0, ...stepSamples).toFixed(3)),
    },
    timelineScrub: {
      samples: scrubSamples.length,
      medianMs: Number(median(scrubSamples).toFixed(3)),
      maxMs: Number(Math.max(0, ...scrubSamples).toFixed(3)),
    },
    raw: { singleStep: stepSamples, timelineScrub: scrubSamples },
  };
  await writeFile("render-benchmarks.json", JSON.stringify(result, null, 2));
  console.log(JSON.stringify({ ...result, raw: undefined }, null, 2));
  if (stepSamples.length < 15 || scrubSamples.length < 10)
    throw new Error(`Insufficient render samples: step=${stepSamples.length}, scrub=${scrubSamples.length}`);
  if (result.singleStep.maxMs >= BUDGET_MS)
    throw new Error(`Single-step render exceeded ${BUDGET_MS} ms: ${result.singleStep.maxMs} ms`);
  if (result.timelineScrub.maxMs >= BUDGET_MS)
    throw new Error(`Timeline scrub render exceeded ${BUDGET_MS} ms: ${result.timelineScrub.maxMs} ms`);
} finally {
  await browser.close();
  await new Promise((resolve) => server.httpServer.close(resolve));
}
