import { expect, test, type Page } from "@playwright/test";

type Finding = { cls: string; text: string; ratio: number; required: number; ink: string; background: string; tab: string };

async function ready(page: Page) {
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Step forward", exact: true })).toBeEnabled();
}

async function auditText(page: Page, tab: string): Promise<Finding[]> {
  return page.evaluate((tabName) => {
    const parse = (value: string): [number, number, number, number] => {
      const numbers = value.match(/[\d.]+/g)?.map(Number) ?? [0, 0, 0, 1];
      return [numbers[0], numbers[1], numbers[2], numbers[3] ?? 1];
    };
    const luminance = ([r, g, b]: number[]) => {
      const [R, G, B] = [r, g, b].map((channel) => {
        const value = channel / 255;
        return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * R + 0.7152 * G + 0.0722 * B;
    };
    const backgroundOf = (element: Element): [number, number, number] => {
      const layers: Array<[number, number, number, number]> = [];
      for (let node: Element | null = element; node; node = node.parentElement) {
        const color = parse(getComputedStyle(node).backgroundColor);
        if (color[3] > 0) layers.push(color);
        if (color[3] >= 1) break;
      }
      let [r, g, b] = [255, 255, 255];
      for (const [lr, lg, lb, alpha] of layers.reverse()) {
        r = lr * alpha + r * (1 - alpha);
        g = lg * alpha + g * (1 - alpha);
        b = lb * alpha + b * (1 - alpha);
      }
      return [r, g, b];
    };
    const findings: Finding[] = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT);
    for (let node = walker.currentNode as Element | null; node; node = walker.nextNode() as Element | null) {
      const text = [...node.childNodes].filter((child) => child.nodeType === Node.TEXT_NODE)
        .map((child) => child.textContent ?? "").join(" ").replace(/\s+/g, " ").trim();
      if (!text || node.closest("[aria-hidden='true'],[hidden],:disabled,[disabled]")) continue;
      if (node.closest("button:disabled")) continue;
      const style = getComputedStyle(node);
      if (style.visibility === "hidden" || Number(style.opacity) === 0 || !node.getClientRects().length) continue;
      const ink = parse(style.color);
      if (ink[3] < 1) continue;
      const background = backgroundOf(node);
      const inkRgb = [ink[0], ink[1], ink[2]];
      const lighter = Math.max(luminance(inkRgb), luminance(background)) + 0.05;
      const darker = Math.min(luminance(inkRgb), luminance(background)) + 0.05;
      const ratio = lighter / darker;
      const size = Number.parseFloat(style.fontSize);
      const bold = Number(style.fontWeight) >= 700;
      const required = size >= 24 || (size >= 18.66 && bold) ? 3 : 4.5;
      if (ratio < required) {
        findings.push({ cls: String(node.className).slice(0, 80), text: text.slice(0, 60), ratio: Math.round(ratio * 100) / 100, required, ink: style.color,
          background: `rgb(${background.map(Math.round).join(", ")})`, tab: tabName });
      }
    }
    return findings;
  }, tab);
}

async function audit(page: Page, label: string, theme: "dark" | "light") {
  await expect(page.locator("main")).toHaveAttribute("data-machine-theme", theme);
  const findings = await auditText(page, `${label} · ${theme}`);
  if (findings.length) console.log("CONTRAST", JSON.stringify(findings));
  expect(findings, `${label} ${theme} contrast findings`).toEqual([]);
}

test("text contrast meets WCAG 2.2 AA across Machine panes at desktop size", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await ready(page);
  for (const theme of ["dark", "light"] as const) {
    const current = await page.locator("main").getAttribute("data-machine-theme");
    if (current !== theme) await page.getByRole("button", { name: theme === "dark" ? "Dark theme" : "Light theme", exact: true }).click();
    await audit(page, "Machine desktop", theme);
  }
});

test("animated execution flow meets WCAG 2.2 AA in both themes", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await ready(page);
  await page.getByRole("button", { name: "Step forward", exact: true }).click();
  await page.getByText("Explore captured execution and labs", { exact: true }).click();
  await page.getByText("Animate captured instruction", { exact: true }).click();
  for (const theme of ["dark", "light"] as const) {
    const current = await page.locator("main").getAttribute("data-machine-theme");
    if (current !== theme) await page.getByRole("button", { name: theme === "dark" ? "Dark theme" : "Light theme", exact: true }).click();
    await audit(page, "Animated flow", theme);
  }
});

test.describe("narrow Machine tabs", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test("text contrast meets WCAG 2.2 AA in every narrow Machine tab", async ({ page }) => {
    for (const theme of ["dark", "light"] as const) {
      await page.addInitScript((value) => window.localStorage.setItem("lua-lab-machine-theme", value), theme);
      await ready(page);
      const tabs = page.getByRole("tablist", { name: "Workspace panes" });
      for (const [index, name] of ["Source", "Code", "State", "Effects", "Heap"].entries()) {
        await tabs.getByRole("tab").nth(index).tap();
        await audit(page, `Narrow ${name}`, theme);
      }
    }
  });
});

test("text contrast meets WCAG 2.2 AA in Machine and Learn views in both themes", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await ready(page);
  for (const theme of ["dark", "light"] as const) {
    const current = await page.locator("main").getAttribute("data-machine-theme");
    if (current !== theme) await page.getByRole("button", { name: theme === "dark" ? "Dark theme" : "Light theme", exact: true }).click();
    for (const view of ["Machine", "Learn"]) {
      await page.locator(".main-view-tabs").getByRole("button", { name: view, exact: true }).click();
      await audit(page, `View ${view}`, theme);
    }
  }
});

test("text contrast meets WCAG 2.2 AA in Explore views in both themes", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await ready(page);
  const nav = page.getByRole("navigation", { name: "Workspace view" });
  for (const theme of ["dark", "light"] as const) {
    const current = await page.locator("main").getAttribute("data-machine-theme");
    if (current !== theme) await page.getByRole("button", { name: theme === "dark" ? "Dark theme" : "Light theme", exact: true }).click();
    for (const view of ["Compiler", "Memory", "GC", "Reference"]) {
      await page.locator(".main-view-tabs").getByRole("button", { name: "Machine", exact: true }).click();
      await nav.locator("summary").click();
      await nav.getByRole("button", { name: new RegExp(`^${view}\\b`) }).click();
      await audit(page, `View ${view}`, theme);
    }
  }
});

test("text contrast meets WCAG 2.2 AA in the interactive GC flow in both themes", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await ready(page);
  await page.getByRole("button", { name: "Step forward", exact: true }).click();
  await page.getByText("Explore captured execution and labs", { exact: true }).click();
  await page.getByText("Explore Lua internals laboratories", { exact: true }).click();
  await page.getByLabel("Laboratory module").selectOption("gc");
  for (const theme of ["dark", "light"] as const) {
    const current = await page.locator("main").getAttribute("data-machine-theme");
    if (current !== theme) await page.getByRole("button", { name: theme === "dark" ? "Dark theme" : "Light theme", exact: true }).click();
    await audit(page, "GC interactive flow", theme);
  }
});

test("text contrast meets WCAG 2.2 AA in the interactive compiler flow in both themes", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await ready(page);
  await page.getByRole("button", { name: "Step forward", exact: true }).click();
  await page.getByText("Explore captured execution and labs", { exact: true }).click();
  await page.getByText("Explore Lua internals laboratories", { exact: true }).click();
  await page.getByLabel("Laboratory module").selectOption("compiler");
  for (const theme of ["dark", "light"] as const) {
    const current = await page.locator("main").getAttribute("data-machine-theme");
    if (current !== theme) await page.getByRole("button", { name: theme === "dark" ? "Dark theme" : "Light theme", exact: true }).click();
    await audit(page, "Compiler flow", theme);
  }
});

test("text contrast meets WCAG 2.2 AA in the interactive coroutine flow in both themes", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await ready(page);
  await page.getByRole("button", { name: "Step forward", exact: true }).click();
  await page.getByText("Explore captured execution and labs", { exact: true }).click();
  await page.getByText("Explore Lua internals laboratories", { exact: true }).click();
  await page.getByLabel("Laboratory module").selectOption("coroutines");
  for (const theme of ["dark", "light"] as const) {
    const current = await page.locator("main").getAttribute("data-machine-theme");
    if (current !== theme) await page.getByRole("button", { name: theme === "dark" ? "Dark theme" : "Light theme", exact: true }).click();
    await audit(page, "Coroutine flow", theme);
  }
});

test("text contrast meets WCAG 2.2 AA in prediction challenges in both themes", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await ready(page);
  await page.getByText("Explore captured execution and labs", { exact: true }).click();
  await page.getByText("Practice with prediction challenges", { exact: true }).click();
  for (const theme of ["dark", "light"] as const) {
    const current = await page.locator("main").getAttribute("data-machine-theme");
    if (current !== theme) await page.getByRole("button", { name: theme === "dark" ? "Dark theme" : "Light theme", exact: true }).click();
    await audit(page, "Learning challenges", theme);
  }
});

test("text contrast meets WCAG 2.2 AA in the journey, memory and library tools in both themes", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await ready(page);
  const tools = page.getByRole("navigation", { name: "Learning tools" });
  for (const theme of ["light", "dark"] as const) {
    const current = await page.locator("main").getAttribute("data-machine-theme");
    if (current !== theme) await page.getByRole("button", { name: theme === "light" ? "Light theme" : "Dark theme", exact: true }).click();
    for (const [label, name] of [["Start here", "Journey"], ["Memory", "Memory explorer"], ["Libraries", "Standard library"]] as const) {
      await tools.getByRole("button", { name: label, exact: true }).click();
      await audit(page, name, theme);
    }
  }
});
