import { writeFile } from "node:fs/promises";
import { chromium } from "@playwright/test";
import { preview } from "vite";

const TARGET_MS = 16.67;
const MAX_MS = 33.33;
const port = 5193;
const server = await preview({
  root: process.cwd(),
  preview: { host: "127.0.0.1", port, strictPort: true },
});
const browser = await chromium.launch({ channel: "chrome", headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
const cdp = await context.newCDPSession(page);
let traceEvents = [];
cdp.on("Tracing.dataCollected", ({ value }) => { traceEvents.push(...value); });
const stepOf = async () => {
  const text = await page.locator(".timeline-current").innerText();
  return Number(text.match(/(\d+)/)?.[1] ?? -1);
};
const collect = async (action) => {
  traceEvents = [];
  await cdp.send("Tracing.start", {
    categories: "devtools.timeline,disabled-by-default-devtools.timeline,blink,cc",
    transferMode: "ReportEvents",
  });
  await page.evaluate(() => { window.__luaRenderTimings = []; });
  const before = await stepOf();
  await action();
  await page.waitForFunction((previous) => {
    const text = document.querySelector(".timeline-current")?.textContent ?? "";
    const value = Number(text.match(/(\d+)/)?.[1] ?? -1);
    return value !== previous && value >= 0;
  }, before, { timeout: 10_000 });
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await page.waitForTimeout(20);
  const complete = new Promise((resolve) => cdp.once("Tracing.tracingComplete", resolve));
  await cdp.send("Tracing.end");
  await complete;
  const commits = await page.evaluate(() => window.__luaRenderTimings ?? []);
  const durations = (name) => traceEvents
    .filter((event) => event.name === name && typeof event.dur === "number")
    .map((event) => event.dur / 1000);
  const frames = durations("ProxyMain::BeginMainFrame");
  const paints = durations("Paint");
  const rasters = durations("RasterTask");
  return {
    commitMs: commits.length ? Math.max(...commits) : 0,
    frameMs: frames.length ? Math.max(...frames) : 0,
    frameDurationsMs: frames,
    paintMs: paints.reduce((sum, value) => sum + value, 0),
    rasterMs: rasters.reduce((sum, value) => sum + value, 0),
  };
};
const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
};
const summarize = (samples) => ({
  samples: samples.length,
  frameCount: samples.reduce((sum, sample) => sum + sample.frameDurationsMs.length, 0),
  overTargetFrameCount: samples.reduce((sum, sample) =>
    sum + sample.frameDurationsMs.filter((duration) => duration >= TARGET_MS).length, 0),
  overMaxFrameCount: samples.reduce((sum, sample) =>
    sum + sample.frameDurationsMs.filter((duration) => duration >= MAX_MS).length, 0),
  frameCountsByAction: samples.map((sample) => sample.frameDurationsMs.length),
  frameDurationsMs: samples.flatMap((sample) => sample.frameDurationsMs.map((duration) => Number(duration.toFixed(3)))),
  commitMedianMs: Number(median(samples.map((sample) => sample.commitMs)).toFixed(3)),
  commitMaxMs: Number(Math.max(0, ...samples.map((sample) => sample.commitMs)).toFixed(3)),
  browserFrameMedianMs: Number(median(samples.map((sample) => sample.frameMs)).toFixed(3)),
  browserFrameMaxMs: Number(Math.max(0, ...samples.map((sample) => sample.frameMs)).toFixed(3)),
  paintMedianMs: Number(median(samples.map((sample) => sample.paintMs)).toFixed(3)),
  paintMaxMs: Number(Math.max(0, ...samples.map((sample) => sample.paintMs)).toFixed(3)),
  rasterMedianMs: Number(median(samples.map((sample) => sample.rasterMs)).toFixed(3)),
  rasterMaxMs: Number(Math.max(0, ...samples.map((sample) => sample.rasterMs)).toFixed(3)),
});
try {
  await page.goto(`http://127.0.0.1:${port}/`);
  await page.locator(".timeline-event").filter({ hasText: "Lua 5.5.1 runtime ready" }).waitFor({ timeout: 30_000 });
  await page.locator(".disassembly-row").first().waitFor({ timeout: 15_000 });
  await page.getByLabel("Lua source editor").fill("local total = 0\nfor i = 1, 200 do\n  total = total + i\nend\nreturn total");
  await page.waitForTimeout(700);

  // Warm caches, layout, fonts and worker messages before recording samples.
  for (let index = 0; index < 5; index++) {
    const before = await stepOf();
    await page.getByRole("button", { name: "Step forward", exact: true }).click();
    await page.waitForFunction((previous) => {
      const value = Number((document.querySelector(".timeline-current")?.textContent ?? "").match(/(\d+)/)?.[1] ?? -1);
      return value !== previous && value >= 0;
    }, before, { timeout: 10_000 });
  }
  const visiblePanes = await page.locator("[data-machine-area], .execution-timeline, .machine-v2-changes").evaluateAll((elements) => elements.flatMap((element) => {
    const bounds = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    if (style.display === "none" || style.visibility === "hidden" || bounds.width === 0 || bounds.height === 0)
      return [];
    return [{
      label: element.getAttribute("aria-label") ?? element.className,
      width: Math.round(bounds.width),
      height: Math.round(bounds.height),
    }];
  }));
  const stepSamples = [];
  for (let index = 0; index < 20; index++) {
    const sample = await collect(async () => {
      await page.getByRole("button", { name: "Step forward", exact: true }).click();
    });
    stepSamples.push(sample);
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
    const sample = await collect(async () => {
      await page.locator('input[aria-label="Execution timeline"]').evaluate((element, value) => {
        const input = element;
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
        setter.call(input, String(value));
        input.dispatchEvent(new Event("input", { bubbles: true }));
        input.dispatchEvent(new Event("change", { bubbles: true }));
      }, target);
    });
    scrubSamples.push(sample);
  }
  const result = {
    targetMs: TARGET_MS,
    maxMs: MAX_MS,
    measuredAt: new Date().toISOString(),
    browser: "Google Chrome via Playwright with CDP Tracing",
    viewport: "1440x900",
    workload: "Machine workspace: single VM instruction steps and timeline SEEK scrubs after warm-up",
    metric: {
      commitMs: "Worker STATE arrival through React commit/layout effect (performance.now)",
      browserFrameMs: "ProxyMain::BeginMainFrame trace duration, full renderer frame lifecycle including style/layout/paint/commit",
      paintMs: "Sum of Paint trace event durations for the action",
      rasterMs: "Sum of RasterTask trace event durations for the action",
    },
    visiblePanes,
    singleStep: summarize(stepSamples.filter((sample) => sample.commitMs > 0)),
    timelineScrub: summarize(scrubSamples.filter((sample) => sample.commitMs > 0)),
  };
  await writeFile("render-benchmarks.json", JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));
  if (result.singleStep.samples < 15 || result.timelineScrub.samples < 10)
    throw new Error(`Insufficient render samples: step=${result.singleStep.samples}, scrub=${result.timelineScrub.samples}`);
  for (const [name, stats] of Object.entries({ singleStep: result.singleStep, timelineScrub: result.timelineScrub })) {
    if (stats.commitMaxMs >= MAX_MS)
      throw new Error(`${name} commit exceeded ${MAX_MS} ms maximum: ${stats.commitMaxMs} ms`);
    if (stats.commitMedianMs > TARGET_MS)
      throw new Error(`${name} median commit exceeded ${TARGET_MS} ms target: ${stats.commitMedianMs} ms`);
    if (stats.browserFrameMaxMs >= MAX_MS)
      throw new Error(`${name} browser frame exceeded ${MAX_MS} ms maximum: ${stats.browserFrameMaxMs} ms`);
    if (stats.browserFrameMedianMs > TARGET_MS)
      throw new Error(`${name} median browser frame exceeded ${TARGET_MS} ms target: ${stats.browserFrameMedianMs} ms`);
    if (stats.browserFrameMaxMs <= 0 || stats.paintMedianMs <= 0)
      throw new Error(`${name} is missing browser paint/frame trace samples`);
    if (stats.paintMedianMs > TARGET_MS)
      throw new Error(`${name} median paint exceeded ${TARGET_MS} ms target: ${stats.paintMedianMs} ms`);
  }
} finally {
  await browser.close();
  await new Promise((resolve) => server.httpServer.close(resolve));
}
