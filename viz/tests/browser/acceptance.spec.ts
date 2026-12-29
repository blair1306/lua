import { mkdir, readFile, writeFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { chapters } from "../../src/curriculum/chapters";
import { lessonStopsFor } from "../../src/curriculum/chapterLessons";
import { chapterInvestigations } from "../../src/curriculum/investigations";

async function waitRuntimeReady(page: Page) {
  await expect(page.locator(".timeline-event")).toContainText(
    /Lua 5\.5\.1 runtime ready|local reading workspace restored|VM step 0/,
    { timeout: 30_000 },
  );
}

async function openExploreView(page: Page, name: string) {
  const nav = page.getByRole("navigation", { name: "Workspace view" });
  await nav.locator("summary").click();
  await nav.getByRole("button", { name: new RegExp(`^${name}\\b`) }).click();
}

test("workspace commands search and switch views from the keyboard", async ({ page }) => {
  await page.goto("/");
  await waitRuntimeReady(page);
  await page.keyboard.press("Control+k");
  const palette = page.getByRole("dialog", { name: "Commands" });
  const search = palette.getByRole("searchbox", { name: "Find a command" });
  await expect(search).toBeFocused();
  await search.fill("original c");
  await search.press("ArrowDown");
  const reference = palette.getByRole("button", { name: /^Reference/ });
  await expect(reference).toBeFocused();
  await reference.press("Enter");
  await expect(palette).toBeHidden();
  await expect(page.locator('.main-view-tabs [aria-current="page"]')).toHaveText("Explore · Reference");
  await expect(page.locator(".timeline-current")).toHaveText("Step 00000");

  await page.getByRole("navigation", { name: "Workspace view" }).getByRole("button", { name: "Machine", exact: true }).click();
  await page.keyboard.press("Control+k");
  await search.fill("step forward");
  await search.press("Enter");
  await expect(palette).toBeHidden();
  await expect(page.locator(".timeline-current")).toHaveText("Step 00001");
});

test("Explore and Learn offer focused tools and a direct chapter index", async ({ page }) => {
  await page.goto("/");
  await waitRuntimeReady(page);
  const nav = page.getByRole("navigation", { name: "Workspace view" });
  await nav.locator("summary").click();
  await nav.getByRole("button", { name: /^All tools/ }).click();
  const explore = page.getByRole("region", { name: "Explore the machine" });
  await expect(explore.getByRole("button", { name: /^Compiler/ })).toBeVisible();
  await expect(explore.getByRole("button", { name: /^Reference/ })).toBeVisible();
  await expect(page.locator(".timeline-current")).toHaveText("Step 00000");
  await explore.getByRole("button", { name: "Open the Map of Lua" }).click();
  await page.getByText("Browse all 14 chapters", { exact: false }).click();
  const index = page.locator(".map-chapter-index");
  await expect(index.getByRole("button")).toHaveCount(14);
  await index.getByRole("button", { name: "Metamethods", exact: true }).click();
  await expect(page.locator(".study-grid")).toBeVisible();
  await expect(page.locator(".workspace-select option:checked")).toHaveText(/Metamethods$/);
});

test("the context inspector opens the selected opcode in C without advancing the VM", async ({ page }) => {
  await page.goto("/");
  await page.locator(".machine-status").getByText("Ready", { exact: true }).waitFor();
  await page.locator('[data-pc="1"] .disassembly-select').click();
  const inspector = page.getByRole("region", { name: "Context inspector" });
  await expect(inspector).toContainText("PC 1 · NEWTABLE");
  await inspector.getByRole("button", { name: "Open opcode in C" }).click();
  await expect(page.locator(".reference-pane")).toBeVisible();
  await expect(page.locator(".timeline-event")).toContainText("Opcode dispatch case NEWTABLE");
  await expect(page.locator(".timeline-current")).toHaveText("Step 00000");
});

async function openGuideMap(page: Page) {
  await page.getByRole("navigation", { name: "Workspace view" }).getByRole("button", { name: "Learn", exact: true }).click();
  await expect(page.locator(".map-view")).toBeVisible();
  await expect(page.locator(".workspace-select select")).toBeVisible();
}

async function startAdditionLesson(page: Page) {
  await openGuideMap(page);
  await page.getByRole("button", { name: /Start addition lesson/ }).click();
  await expect(page.locator(".study-grid")).toBeVisible();
}

async function openGuideChapter(page: Page, chapter: number | string) {
  await openGuideMap(page);
  await page.locator(".workspace-select select").selectOption(String(chapter));
  await expect(page.locator(".study-grid")).toBeVisible();
}

async function walkChapterLesson(page: Page, checkOverflow = false) {
  const stop = page.locator(".guide-lesson");
  const next = page.locator(".lesson-actions button", { hasText: "Next" });
  for (let guard = 0; guard < 400; guard++) {
    if (checkOverflow) {
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, `stop ${await stop.getAttribute("data-stop-id")} horizontal overflow`).toBeLessThanOrEqual(1);
    }
    const currentId = await stop.getAttribute("data-stop-id");
    const action = await stop.getAttribute("data-action");
    if (await next.isEnabled()) {
      await next.click();
      await expect(stop).not.toHaveAttribute("data-stop-id", currentId ?? "");
      continue;
    }
    if (action !== "read") {
      const actionButton = page.locator(".lesson-actions .primary-button, .lesson-actions .lesson-replay").first();
      await expect(actionButton).toBeVisible();
      await actionButton.click();
      await expect(page.locator(".lesson-evidence")).toBeVisible({ timeout: 15_000 });
      await expect(next).toBeEnabled({ timeout: 15_000 });
      continue;
    }
    return;
  }
  throw new Error("Chapter lesson walk exceeded stop guard");
}

async function goToLessonStop(page: Page, stopId: string) {
  const stop = page.locator(".guide-lesson");
  const next = page.locator(".lesson-actions button", { hasText: "Next" });
  for (let guard = 0; guard < 400; guard++) {
    if (await stop.getAttribute("data-stop-id") === stopId) return;
    const currentId = await stop.getAttribute("data-stop-id");
    if (await next.isEnabled()) {
      await next.click();
      await expect(stop).not.toHaveAttribute("data-stop-id", currentId ?? "");
      continue;
    }
    const action = await stop.getAttribute("data-action");
    if (action === "read") break;
    const actionButton = page.locator(".lesson-actions .primary-button, .lesson-actions .lesson-replay").first();
    await actionButton.click();
    await expect(page.locator(".lesson-evidence")).toContainText("Verified", { timeout: 15_000 });
    await expect(next).toBeEnabled({ timeout: 15_000 });
  }
  throw new Error(`Could not reach lesson stop ${stopId}`);
}

test("Machine opens first and Guide opens Map of Lua with layers, connections and coverage", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".machine-v2-machine")).toBeVisible();
  await expect(page.locator(".main-view-tabs > button, .main-view-tabs summary")).toHaveText(["Machine", "Explore", "Learn"]);
  await expect(page.locator('.main-view-tabs [aria-current="page"]')).toHaveText("Machine");
  await expect(page.locator(".timeline-current")).toHaveText("Step 00000");
  await expect(page.locator(".disassembly-row").first()).toBeVisible({ timeout: 15_000 });
  await expect(page.locator(".workspace-select")).toHaveCount(0);
  await expect(page.locator(".study-grid")).toHaveCount(0);
  await expect(page.locator(".reference-pane")).toHaveCount(0);
  await expect(page.locator(".source-pane")).toHaveCount(0);

  await openGuideMap(page);
  await expect(page.getByRole("heading", { name: "Map of Lua" })).toBeVisible();
  await expect(page.locator(".map-layer")).toHaveCount(5);
  await expect(page.locator(".map-coverage")).toContainText("Coverage inventory");
  await page.locator(".map-layer").filter({ hasText: "Loading and compilation" }).click();
  await expect(page.locator(".map-detail h2")).toHaveText("Loading and compilation");
  await expect(page.locator(".map-files")).toContainText("lparser");
  await expect(page.locator(".map-connections")).toContainText("Proto");
  await page.locator(".map-chapter").first().click();
  await expect(page.locator(".study-grid")).toBeVisible();
  await expect(page.locator(".inline-annotation").first()).toBeVisible();
});

test("Chapter 06 reference lesson verifies execution, macros, notes, checks and experiments", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/");
  await waitRuntimeReady(page);
  await startAdditionLesson(page);
  await expect(page.locator(".source-jump-line .line-number")).toHaveText("1325");
  await expect(page.locator(".inline-annotation").first()).toBeVisible();

  await page.locator(".lesson-actions button", { hasText: "Next" }).click();
  await expect(page.locator(".lesson-progress")).toContainText("STEP 2 /");
  await page.locator(".lesson-actions button", { hasText: "Next" }).click();
  await expect(page.locator(".lesson-progress")).toContainText("STEP 3 /");
  await page.locator(".lesson-actions button", { hasText: "Next" }).click();
  await expect(page.locator(".lesson-progress")).toContainText("STEP 4 /");
  await page.getByLabel(/Prediction for/).fill("PC skips MMBIN and R2 becomes 30");
  await page.locator(".lesson-actions button", { hasText: "Run to ADD" }).click();
  await expect(page.locator(".lesson-evidence")).toContainText("Stopped before OP_ADD");
  await expect(page.locator(".prediction-captured")).toContainText("PC skips MMBIN");
  await expect(page.locator(".lesson-evidence")).toContainText("R0=10");
  await expect(page.locator(".lesson-evidence")).toContainText("R1=20");
  await expect(page.locator(".machine-current")).toContainText("ADD");

  await page.locator(".lesson-actions button", { hasText: "Next" }).click();
  await expect(page.locator(".lesson-progress")).toContainText("STEP 5 /");
  await page.locator(".lesson-actions button", { hasText: "Next" }).click();
  await expect(page.locator(".lesson-progress")).toContainText("STEP 6 /");
  await page.locator(".lesson-actions button", { hasText: "Step ADD" }).click();
  await expect(page.locator(".lesson-evidence")).toContainText("next PC 5");
  await expect(page.locator(".lesson-evidence")).toContainText("R2=30");
  await expect(page.locator(".lesson-evidence")).toContainText("OP_MMBIN");
  await page.locator(".lesson-actions button", { hasText: "Next" }).click();
  await expect(page.locator(".lesson-progress")).toContainText("STEP 7 /");
  await page.locator(".lesson-actions button", { hasText: "Run to completion" }).click();
  await expect(page.locator(".lesson-evidence")).toContainText("Chunk completed with status 0");
  await page.locator(".reverse-button").click();
  await expect(page.locator(".machine-current")).toContainText("ADD");

  await page.locator(".study-center .source-actions select").selectOption("lvm.c");
  await page.locator(".c-symbol-link", { hasText: "setivalue" }).first().click();
  await expect(page.locator(".macro-expansion")).toContainText("TValue", { timeout: 20_000 });
  await page.locator(".macro-nested button", { hasText: "val_" }).click();
  await expect(page.locator(".macro-step")).toHaveCount(2);
  await expect(page.locator(".macro-bindings").last()).toContainText("o = io");
  await page.getByRole("button", { name: "Close definition preview" }).click();

  const editor = page.getByLabel("Lua source editor");
  const beforeEdit = await page.locator(".editor-codemirror").getAttribute("data-code");
  await editor.fill(`${beforeEdit}\n-- experiment`);
  await expect(page.locator(".experiment-banner")).toContainText("Experiment draft");
  await page.locator(".experiment-banner button").click();
  await expect(page.locator(".editor-codemirror")).toHaveAttribute("data-code", "local a = 10\nlocal b = 20\nlocal c = a + b\nreturn c");

  await page.getByRole("tab", { name: /Notes/ }).click();
  await page.getByLabel("New note").fill("ADD skips MMBIN");
  await page.getByRole("button", { name: "Add note" }).click();
  await expect(page.locator(".notes-list")).toContainText("ADD skips MMBIN");
  await page.locator(".note-edit").click();
  await page.getByLabel(/Edit note at/).fill("ADD skips MMBIN; fast path skips the fallback");
  await page.locator(".note-save").click();
  await expect(page.locator(".notes-list")).toContainText("fast path skips the fallback");
  await page.locator(".bookmarks-head button").click();
  await expect(page.locator(".bookmarks-list")).toContainText("lvm.c");

  await page.getByRole("button", { name: "Share", exact: true }).click();
  const shareDialog = page.getByRole("dialog", { name: "Share preview" });
  await expect(shareDialog).toContainText("Only the Lua code, chapter and VM step are included");
  await expect(shareDialog).toContainText("local a = 10");
  await expect(shareDialog).not.toContainText("fast path skips the fallback");
  await expect(shareDialog).not.toContainText("Integer ADD skips MMBIN");
  await shareDialog.getByRole("button", { name: "Cancel" }).click();

  await page.getByRole("tab", { name: "Check" }).click();
  await expect(page.locator(".check-example")).toContainText("FRESH EXAMPLE");
  await expect(page.getByRole("button", { name: "Open check example as an experiment" })).toBeVisible();
  await page.getByRole("button", { name: "Reveal hints" }).click();
  await expect(page.locator(".check-hints")).toContainText("op_arith_aux");
  await page.getByRole("button", { name: "Reveal answer" }).click();
  await expect(page.locator(".check-answer")).toContainText("fast path");
  await page.getByLabel("Your explanation").fill("Integer ADD skips MMBIN; __add falls through.");
  await page.getByLabel("Mark complete").check();

  await page.reload();
  await expect(page.locator(".study-grid")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(".workspace-select select")).toHaveValue("5");
  await expect(page.locator(".timeline-current")).toContainText("Step 00000");
  await expect(page.locator(".timeline-event")).toContainText(/runtime ready|local reading workspace restored|VM step 0/, { timeout: 30_000 });
  await page.getByRole("tab", { name: /Notes/ }).click();
  await expect(page.locator(".notes-list")).toContainText("fast path skips the fallback");
});

test("check example opens a separate experiment and returns to the lesson draft", async ({ page }) => {
  await page.goto("/");
  await waitRuntimeReady(page);
  await startAdditionLesson(page);
  await expect(page.locator(".lesson-progress")).toContainText("STEP 1 /");
  await page.getByRole("tab", { name: "Check" }).click();
  await page.getByRole("button", { name: "Open check example as an experiment" }).click();
  await expect(page.locator(".editor-codemirror")).toHaveAttribute("data-code", /setmetatable\(\{\}, mt\)/);
  await expect(page.locator(".experiment-banner")).toContainText("Separate from Chapter 06");
  await page.locator(".execution-controls button.primary-button, .phone-transport button.primary-button").click();
  await expect(page.locator(".timeline-event")).toContainText(/Finished at PC|Chunk completed/, { timeout: 15_000 });
  await page.getByRole("button", { name: "Return to lesson" }).click();
  await expect(page.locator(".editor-codemirror")).toHaveAttribute("data-code", "local a = 10\nlocal b = 20\nlocal c = a + b\nreturn c");
  await expect(page.locator(".experiment-paused")).toContainText("Saved experiment draft");
  await page.getByRole("button", { name: "Resume draft" }).click();
  await expect(page.locator(".editor-codemirror")).toHaveAttribute("data-code", /setmetatable\(\{\}, mt\)/);
});

test("workspace export, clear and import preserve notes and reading state", async ({ page }) => {
  await page.goto("/");
  await waitRuntimeReady(page);
  await startAdditionLesson(page);
  await page.getByRole("tab", { name: /Notes/ }).click();
  await page.getByLabel("New note").fill("Portable note");
  await page.getByRole("button", { name: "Add note" }).click();
  await expect(page.locator(".notes-list")).toContainText("Portable note");
  await openGuideMap(page);
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export" }).click();
  const download = await downloadPromise;
  const exportedPath = await download.path();
  expect(exportedPath).toBeTruthy();
  const exported = JSON.parse(await readFile(exportedPath!, "utf8"));
  expect(exported.notes[0].text).toBe("Portable note");
  page.once("dialog", (dialog) => void dialog.accept());
  await page.getByRole("button", { name: "Clear" }).click();
  await expect(page.locator(".machine-v2-machine")).toBeVisible();
  await expect(page.locator(".map-view")).toHaveCount(0);
  await openGuideMap(page);
  await page.locator(".map-file-button input[type=file]").setInputFiles(exportedPath!);
  await expect(page.getByRole("dialog", { name: "Import preview" })).toBeVisible();
  await page.getByRole("button", { name: "Apply imported workspace" }).click();
  await expect(page.locator(".workspace-notice")).toContainText("Workspace imported");
  if (await page.getByRole("button", { name: "Resume last passage" }).count())
    await page.getByRole("button", { name: "Resume last passage" }).click();
  await expect(page.locator(".study-grid")).toBeVisible();
  await page.getByRole("tab", { name: /Notes/ }).click();
  await expect(page.locator(".notes-list")).toContainText("Portable note");
});

test("unavailable local storage is reported while the editor remains usable", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      get() {
        throw new DOMException("storage denied", "SecurityError");
      },
    });
  });
  await page.goto("/");
  await waitRuntimeReady(page);
  await expect(page.locator(".workspace-notice")).toContainText("Local storage is unavailable");
  await page.getByLabel("Lua source editor").fill("return 23");
  await expect(page.locator(".editor-codemirror")).toHaveAttribute("data-code", "return 23");
  await expect(page.locator(".machine-v2-machine")).toBeVisible();
});

test("source-only passage explains the browser limitation instead of running", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/");
  await waitRuntimeReady(page);
  await openGuideChapter(page, 10);
  await expect(page.locator(".guide-head strong")).toContainText("11 · The API, again");
  const stop = page.locator(".guide-lesson");
  const next = page.locator(".lesson-actions button", { hasText: "Next" });
  let found = false;
  for (let guard = 0; guard < 200 && !found; guard++) {
    const badge = (await page.locator(".lesson-progress .stop-kind").textContent()) ?? "";
    if (badge.includes("Source-only")) {
      found = true;
      await expect(page.locator(".lesson-source-only")).toContainText("Browser limitation");
      await expect(page.locator(".lesson-actions button", { hasText: "Run to completion" })).toHaveCount(0);
      const reason = await page.locator(".lesson-source-only").innerText();
      expect(reason.length).toBeGreaterThan(80);
      break;
    }
    const currentId = await stop.getAttribute("data-stop-id");
    if (await next.isEnabled()) {
      await next.click();
      await expect(stop).not.toHaveAttribute("data-stop-id", currentId ?? "");
      continue;
    }
    const action = await stop.getAttribute("data-action");
    if (action === "read") break;
    const actionButton = page.locator(".lesson-actions .primary-button, .lesson-actions .lesson-replay").first();
    await actionButton.click();
    await expect(page.locator(".lesson-evidence")).toContainText("Verified", { timeout: 15_000 });
  }
  expect(found).toBe(true);
});

test("every source-only lesson stop explains its omitted capability and has no runtime evidence", async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto("/");
  await waitRuntimeReady(page);
  const sourceOnly = chapters.flatMap((chapter, chapterIndex) =>
    lessonStopsFor(chapterIndex)
      .filter((stop) => stop.sourceOnlyReason)
      .map((stop) => ({ chapterIndex, stop })));
  expect(sourceOnly.length).toBeGreaterThan(0);
  for (const { chapterIndex, stop } of sourceOnly) {
    await page.goto("/");
    await expect(page.locator(".main-view-tabs")).toBeVisible({ timeout: 30_000 });
    await openGuideChapter(page, chapterIndex);
    await goToLessonStop(page, stop.id);
    await expect(page.locator(".stop-kind")).toHaveText("Source-only");
    await expect(page.locator(".lesson-source-only")).toContainText(stop.sourceOnlyReason!);
    await expect(page.locator(".lesson-actions button").filter({ hasText: /Run|Step/ })).toHaveCount(0);
    await expect(page.locator(".lesson-evidence, .lesson-error, .prediction-captured")).toHaveCount(0);
  }
});

test("every chapter lesson runs its investigation fixtures and verifies the outcome", async ({ page }) => {
  test.setTimeout(360_000);
  await page.goto("/");
  await expect(page.locator(".machine-v2-machine")).toBeVisible();
  const results: Array<{ chapterIndex: number; chapter: string; viewport: string; passed: true }> = [];
  for (let chapter = 0; chapter < 14; chapter++) {
    await page.goto("/");
    await expect(page.locator(".main-view-tabs")).toBeVisible({ timeout: 30_000 });
    await openGuideChapter(page, chapter);
    const stops = lessonStopsFor(chapter);
    expect(stops.length).toBeGreaterThan(0);
    const firstFixture = stops[0].fixture ?? chapters[chapter].example;
    await expect(page.locator(".editor-codemirror")).toHaveAttribute("data-code", firstFixture);
    await expect(page.locator(".guide-head strong")).toContainText(`${String(chapter + 1).padStart(2, "0")} ·`);
    await expect(page.locator(".bytecode-row")).not.toHaveCount(0);
    await expect(page.locator(".guide-lesson")).toHaveAttribute("data-stop-id", stops[0].id);
    await expect(page.locator(".lesson-progress")).toContainText("STEP 1 /");
    await walkChapterLesson(page);
    await expect(page.locator(".guide-lesson")).toHaveAttribute("data-stop-id", `ch${chapter + 1}-invariant-summary`);
    results.push({ chapterIndex: chapter + 1, chapter: chapters[chapter].title, viewport: "1440x900", passed: true });
  }
  await mkdir("test-results", { recursive: true });
  await writeFile("test-results/chapter-viewports-1440x900.json", JSON.stringify(results, null, 2));
});

test("every chapter lesson runs at 730x705 without horizontal overflow", async ({ page }) => {
  test.setTimeout(360_000);
  await page.setViewportSize({ width: 730, height: 705 });
  await page.goto("/");
  await page.waitForTimeout(500);
  const results: Array<{ chapterIndex: number; chapter: string; viewport: string; passed: true }> = [];
  for (let chapter = 0; chapter < 14; chapter++) {
    await page.goto("/");
    await expect(page.locator(".main-view-tabs")).toBeVisible({ timeout: 30_000 });
    await openGuideChapter(page, chapter);
    await expect(page.locator(".guide-head strong")).toContainText(`${String(chapter + 1).padStart(2, "0")} ·`);
    await expect(page.locator(".study-grid")).toBeVisible();
    await expect(page.locator(".lesson-actions button", { hasText: "Next" })).toBeVisible();
    await walkChapterLesson(page, true);
    results.push({ chapterIndex: chapter + 1, chapter: chapters[chapter].title, viewport: "730x705", passed: true });
  }
  await mkdir("test-results", { recursive: true });
  await writeFile("test-results/chapter-viewports-730x705.json", JSON.stringify(results, null, 2));
});

test("Chapter 01 investigations load the math, reverse-buffer and capture fixtures", async ({ page }) => {
  test.setTimeout(120_000);
  expect(chapterInvestigations[0].map((item) => item.id)).toEqual(["math-paths", "reverse-buffer", "captures"]);
  await page.goto("/");
  await waitRuntimeReady(page);
  await openGuideChapter(page, 0);
  await expect(page.locator(".lesson-investigation")).toContainText("Math paths");
  const mathFixture = chapterInvestigations[0][0].fixture!;
  await expect(page.locator(".editor-codemirror")).toHaveAttribute("data-code", mathFixture);
  await goToLessonStop(page, "ch1-math-paths-run");
  await page.locator(".lesson-actions .primary-button").click();
  await expect(page.locator(".lesson-evidence")).toContainText("Verified investigation outcome", { timeout: 15_000 });
  await expect(page.locator(".lesson-evidence")).toContainText("Chunk completed with status 0");
  await expect(page.locator(".lesson-evidence")).toContainText("Result interval: 6 values (0, 7, 42, 42, \"false\"");
  await expect(page.locator(".lesson-evidence")).toContainText("number expected");

  await goToLessonStop(page, "ch1-reverse-buffer-run");
  await expect(page.locator(".editor-codemirror")).toHaveAttribute("data-code", mathFixture);
  await page.locator(".lesson-actions .primary-button").click();
  await expect(page.locator(".lesson-evidence")).toContainText("Verified investigation outcome", { timeout: 15_000 });
  await expect(page.locator(".editor-codemirror")).toHaveAttribute("data-code", chapterInvestigations[0][1].fixture!);
  await expect(page.locator(".editor-codemirror")).toContainText('string.reverse("hello")');

  await goToLessonStop(page, "ch1-captures-run");
  await page.locator(".lesson-actions .primary-button").click();
  await expect(page.locator(".lesson-evidence")).toContainText("Verified investigation outcome", { timeout: 15_000 });
  await expect(page.locator(".editor-codemirror")).toHaveAttribute("data-code", chapterInvestigations[0][2].fixture!);
  await expect(page.locator(".editor-codemirror")).toContainText("^(%a+):%d+$");
});

test("F10 steps the selected unit while Shift+F10 opens an accessible context menu", async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto("/");
  await waitRuntimeReady(page);
  await expect(page.locator(".machine-v2-machine")).toBeVisible();
  await page.getByLabel("Lua source editor").fill(
    "local t = {1, 2, 3, 4}\nlocal s = 0\nfor i = 1, #t do\n  s = s + t[i]\nend\nreturn s",
  );
  await page.waitForTimeout(800);
  await expect(page.locator(".disassembly-row").first()).toBeVisible({ timeout: 15_000 });
  const instructionPane = page.locator('[data-machine-area="instructions"]');
  await instructionPane.focus();
  const stepNumber = async () => Number((await page.locator(".timeline-current").innerText()).match(/(\d+)/)?.[1] ?? -1);
  await expect.poll(stepNumber).toBe(0);
  await page.keyboard.press("Shift+F10");
  const contextMenu = page.getByRole("menu");
  await expect(contextMenu).toBeVisible();
  await expect(contextMenu.getByRole("menuitem")).toHaveText(["Step forward", "Step back", "Return live"]);
  await page.keyboard.press("Escape");
  await expect(contextMenu).toHaveCount(0);
  await page.keyboard.press("F10");
  await expect.poll(stepNumber).toBe(1);
  await page.keyboard.press("s");
  await expect.poll(stepNumber).toBe(2);
});

test("direct share link previews code without running it or overwriting the local workspace", async ({ page, context }) => {
  await page.goto("/");
  await waitRuntimeReady(page);
  await startAdditionLesson(page);
  await page.getByRole("tab", { name: /Notes/ }).click();
  await page.getByLabel("New note").fill("My local note");
  await page.getByRole("button", { name: "Add note" }).click();
  await expect(page.locator(".notes-list")).toContainText("My local note");
  await page.waitForTimeout(700);
  const savedBefore = await page.evaluate(() => localStorage.getItem("lua-internals-lab.workspace.v2"));
  expect(savedBefore).toContain("My local note");

  const sharedCode = "return 12345";
  const hash = `#lua=b${Buffer.from(sharedCode).toString("base64url")}&ch=10&step=0`;
  const shared = await context.newPage();
  await shared.goto(`/${hash}`);
  await expect(shared.locator(".shared-link-banner")).toContainText("Nothing has run");
  await expect(shared.locator(".editor-codemirror")).toHaveAttribute("data-code", sharedCode);
  await expect(shared.locator(".timeline-current")).toContainText("Step 00000");
  await expect(shared.locator(".timeline-event")).toContainText("preview mode");
  await shared.waitForTimeout(500);
  const savedAfterOpen = await shared.evaluate(() => localStorage.getItem("lua-internals-lab.workspace.v2"));
  expect(savedAfterOpen).toBe(savedBefore);
  await shared.getByRole("button", { name: "Keep my local workspace" }).click();
  await expect(shared.locator(".study-grid")).toBeVisible();
  await expect(shared.locator(".editor-codemirror")).toHaveAttribute("data-code", "local a = 10\nlocal b = 20\nlocal c = a + b\nreturn c");
  await shared.getByRole("tab", { name: /Notes/ }).click();
  await expect(shared.locator(".notes-list")).toContainText("My local note");
  await shared.close();
});

test("CodeMirror editor marks breakpoints, highlights syntax, and keeps stale disassembly on compile error", async ({ page }) => {
  await page.goto("/");
  await waitRuntimeReady(page);
  await expect(page.locator(".machine-v2-machine")).toBeVisible();
  await expect(page.locator(".cm-editor")).toBeVisible();
  await expect(page.locator(".cm-lineNumbers")).toContainText("1");
  await expect(page.locator(".tok-keyword").first()).toBeVisible();
  await expect(page.locator(".disassembly-row").first()).toBeVisible({ timeout: 15_000 });
  await page.locator(".cm-breakpoint-gutter [data-line=\"1\"]").click();
  await expect(page.locator(".cm-breakpoint-marker")).toHaveCount(1);
  const beforeRows = await page.locator(".disassembly-row").count();
  expect(beforeRows).toBeGreaterThan(0);
  const editor = page.getByLabel("Lua source editor");
  await editor.fill("local =");
  await expect(page.locator(".compile-diagnostic")).toContainText("Compile error", { timeout: 10_000 });
  await expect(page.locator(".disassembly-row")).toHaveCount(beforeRows);
  await expect(page.locator(".disassembly-stale")).toContainText("Stale disassembly");
  await expect(page.locator(".compile-diagnostic")).toContainText("marked stale");
  await expect(page.locator(".execution-controls button.primary-button, .phone-transport button.primary-button")).toBeDisabled();
  await editor.fill("return 42");
  await expect(page.locator(".compile-diagnostic")).toHaveCount(0, { timeout: 10_000 });
  await expect(page.locator(".disassembly-stale")).toHaveCount(0);
  await page.locator(".cm-breakpoint-gutter [data-line=\"1\"]").click();
  await expect(page.locator(".cm-breakpoint-marker")).toHaveCount(0);
  await page.locator(".execution-controls button.primary-button, .phone-transport button.primary-button").click();
  await expect(page.locator(".timeline-event")).toContainText(/Finished at PC|Chunk completed/, { timeout: 15_000 });
});

test("canvas heap map is keyboard accessible and Memory exposes all saved presets", async ({ page }) => {
  await page.goto("/");
  await waitRuntimeReady(page);
  await openExploreView(page, "Memory");
  await expect(page.locator(".workbench-grid")).toBeVisible({ timeout: 15_000 });
  const canvas = page.locator("canvas.heap-canvas");
  await expect(canvas).toBeVisible();
  const size = await canvas.evaluate((element: HTMLCanvasElement) => ({ width: element.width, height: element.height }));
  expect(size.width).toBeGreaterThan(100);
  expect(size.height).toBeGreaterThan(20);
  await expect(page.getByLabel("Select heap allocation").locator("option")).not.toHaveCount(0);
  await expect.poll(async () => canvas.evaluate((element: HTMLCanvasElement) => {
    const context = element.getContext("2d")!;
    const data = context.getImageData(0, 0, Math.min(160, element.width), Math.min(40, element.height)).data;
    const unique = new Set<string>();
    for (let i = 0; i < data.length; i += 16) unique.add(`${data[i]},${data[i + 1]},${data[i + 2]}`);
    return unique.size;
  }), { timeout: 10_000 }).toBeGreaterThan(1);
  await canvas.focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.locator(".heap-canvas-status")).toContainText("0x");
  await page.getByRole("button", { name: "By GC" }).click();
  await expect(canvas).toBeVisible();
  const options = await page.getByLabel("Layout preset").locator("option").allTextContents();
  expect(options.join(" | ")).toContain("GC Focus");
  await page.getByLabel("Layout preset").selectOption("gc");
  await expect(page.getByLabel("Layout preset")).toHaveValue("gc");
});

test("experiment drafts survive chapter changes and map connections disclose both endpoints", async ({ page }) => {
  await page.goto("/");
  await waitRuntimeReady(page);
  await startAdditionLesson(page);
  const editor = page.getByLabel("Lua source editor");
  await editor.fill("return 99 -- chapter five experiment");
  await expect(page.locator(".experiment-banner")).toContainText("Experiment draft");
  await page.locator(".workspace-select select").selectOption("4");
  await expect(page.locator(".guide-head strong")).toContainText("05 ·");
  await page.locator(".workspace-select select").selectOption("5");
  await expect(page.locator(".experiment-paused")).toContainText("Saved experiment draft");
  await page.locator(".experiment-paused button", { hasText: "Resume draft" }).click();
  await expect(page.locator(".editor-codemirror")).toHaveAttribute("data-code", /chapter five experiment/);
  await openGuideMap(page);
  await page.locator(".map-layer").filter({ hasText: "Loading and compilation" }).click();
  await page.locator(".map-connection-select").first().click();
  await expect(page.locator(".map-connection-detail")).toContainText("Caller");
  await expect(page.locator(".map-connection-detail")).toContainText("Callee");
  await expect(page.getByRole("button", { name: "Open callee source" })).toBeVisible();
});

test("workspace import validates before applying, previews conflicts, and preserves work on cancel or failure", async ({ page }) => {
  await page.goto("/");
  await waitRuntimeReady(page);
  await startAdditionLesson(page);
  await page.getByRole("tab", { name: /Notes/ }).click();
  await page.getByLabel("New note").fill("Keep this existing note");
  await page.getByRole("button", { name: "Add note" }).click();
  await expect.poll(() => page.evaluate(() => localStorage.getItem("lua-internals-lab.workspace.v2") ?? ""))
    .toContain("Keep this existing note");
  await openGuideMap(page);
  const input = page.locator(".map-file-button input[type=file]");
  await input.setInputFiles({ name: "bad.json", mimeType: "application/json", buffer: Buffer.from("{\"version\":99}") });
  await expect(page.locator(".workspace-notice")).toContainText("Unsupported workspace version");
  await expect(page.locator(".map-view")).toBeVisible();
  const exported = await page.evaluate(() => {
    const key = "lua-internals-lab.workspace.v2";
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : undefined;
  });
  expect(exported).toBeTruthy();
  const incoming = {
    ...exported,
    notes: [{ ...exported.notes[0], id: "incoming-note", text: "Incoming conflicting note" }],
    code: "return 777",
  };
  await input.setInputFiles({ name: "incoming.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(incoming)) });
  await expect(page.getByRole("dialog", { name: "Import preview" })).toContainText("existing note");
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Resume last passage" }).click();
  await page.getByRole("tab", { name: /Notes/ }).click();
  await expect(page.locator(".notes-list")).toContainText("Keep this existing note");
  await openGuideMap(page);
  await input.setInputFiles({ name: "incoming.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(incoming)) });
  await page.getByRole("button", { name: "Apply imported workspace" }).click();
  await expect(page.locator(".workspace-notice")).toContainText("Workspace imported");
  if (await page.getByRole("button", { name: "Resume last passage" }).count())
    await page.getByRole("button", { name: "Resume last passage" }).click();
  await expect(page.locator(".guide-pane")).toBeVisible();
  await page.getByRole("tab", { name: /Notes/ }).click();
  await expect(page.locator(".notes-list")).toContainText("Incoming conflicting note");
});

test("installed offline service worker serves a fresh chapter and worker runtime without network", async ({ page, context }) => {
  test.setTimeout(120_000);
  await context.addInitScript(async () => {
    const cache = await caches.open("unrelated-application-cache");
    await cache.put(new URL("/unrelated-cache-marker", location.href), new Response("keep"));
    await cache.put(new URL("/", location.href), new Response("<title>unrelated app cache</title>", {
      headers: { "Content-Type": "text/html" },
    }));
  });
  await page.goto("/");
  await waitRuntimeReady(page);
  await expect(page.locator(".machine-v2-machine")).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => navigator.serviceWorker.controller?.state === "activated", undefined, { timeout: 15_000 });
  await expect.poll(() => page.evaluate(() => caches.has("unrelated-application-cache"))).toBe(true);
  await expect.poll(() => page.evaluate(async () =>
    (await caches.keys()).some((key) => key.startsWith("lua-internals-lab:")))).toBe(true);
  const cachedAppTitle = await page.evaluate(async () =>
    (await (await fetch(location.href)).text()).match(/<title>(.*?)<\/title>/)?.[1]);
  expect(cachedAppTitle).toBe("Lua Internals Lab");
  await context.setOffline(true);
  const offlinePage = await page.reload();
  expect(offlinePage?.fromServiceWorker()).toBe(true);
  expect(offlinePage?.status()).toBe(200);
  await expect(page.locator(".machine-v2-machine")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(".timeline-event")).toContainText(/runtime ready|local reading workspace restored|VM step 0/, { timeout: 30_000 });
  await openGuideChapter(page, 7);
  await expect(page.locator(".guide-head strong")).toContainText("08 ·");
  await expect(page.locator(".disassembly-row, .bytecode-row").first()).toBeVisible({ timeout: 15_000 });
  await openGuideMap(page);
  await expect(page.locator(".map-coverage")).toContainText("symbols");
  await context.setOffline(false);
});

test("reverse line and GC stepping restore earlier positions through replay", async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto("/");
  await waitRuntimeReady(page);
  await expect(page.locator(".machine-v2-machine")).toBeVisible();
  await page.getByLabel("Lua source editor").fill("local a = 1\nlocal b = 2\nreturn a + b");
  await page.waitForTimeout(800);
  await expect(page.locator(".disassembly-row").first()).toBeVisible({ timeout: 15_000 });
  await openPhoneOptions(page);
  const unit = page.getByLabel("Step unit");
  const stepNumber = async () => Number((await page.locator(".timeline-current").innerText()).match(/(\d+)/)?.[1] ?? -1);
  const lineOf = async () => Number((await page.locator(".machine-v2-position-strip").innerText()).match(/line (\d+)/)?.[1] ?? -1);
  const stepForward = page.getByRole("button", { name: "Step forward" });
  const stepBack = page.getByRole("button", { name: "Step back" });

  await unit.selectOption("line");
  await stepForward.click();
  await expect.poll(stepNumber).toBeGreaterThan(0);
  await stepForward.click();
  await expect.poll(stepNumber).toBeGreaterThan(1);
  const beforeLine = await lineOf();
  const beforeReverse = await stepNumber();
  await stepBack.click();
  await expect.poll(stepNumber).toBeLessThan(beforeReverse);
  expect(await lineOf()).not.toBe(beforeLine);
  const reverseStep = await stepNumber();
  await stepForward.click();
  await expect.poll(stepNumber).toBeGreaterThan(reverseStep);
  expect(await lineOf()).toBe(beforeLine);

  await openExploreView(page, "GC");
  await expect(page.locator(".gc-inspector summary")).toBeVisible({ timeout: 15_000 });
  await unit.selectOption("gc");
  await expect(page.locator(".step-unit-warning")).toHaveText("explicit GC action");
  const gcSummary = () => page.locator(".gc-inspector summary").innerText();
  const summary0 = await gcSummary();
  await stepForward.click();
  await expect(page.locator(".timeline-event")).toContainText("GC single-step", { timeout: 15_000 });
  await expect.poll(gcSummary).not.toBe(summary0);
  const summary1 = await gcSummary();
  await stepForward.click();
  await expect.poll(gcSummary, { timeout: 15_000 }).not.toBe(summary1);
  const summary2 = await gcSummary();
  expect(summary2).not.toBe(summary0);
  await stepBack.click();
  await expect(page.locator(".timeline-event")).toContainText("Reversed before the most recent explicit GC action", { timeout: 15_000 });
  expect(await gcSummary()).toBe(summary1);
  await stepBack.click();
  await expect.poll(gcSummary).toBe(summary0);
  await stepBack.click();
  await expect(page.locator(".timeline-event")).toContainText("No earlier explicit GC action");
});

test("hex viewer virtualizes the full WASM memory window beyond the focused read window", async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto("/");
  await waitRuntimeReady(page);
  await openExploreView(page, "Memory");
  await expect(page.locator(".workbench-grid")).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "Hex", exact: true }).click();
  const scroller = page.getByLabel("Virtualized WASM memory hex viewer");
  await expect(scroller).toBeVisible({ timeout: 10_000 });
  await expect(page.locator(".hex-heading")).toContainText("00 01 02 03 04 05 06 07 08 09 0a 0b 0c 0d 0e 0f");
  const height = await scroller.evaluate((element) => ({ total: element.scrollHeight, view: element.clientHeight }));
  expect(height.total).toBeGreaterThan(1024 * 16);
  expect(height.view).toBeGreaterThan(50);
  await scroller.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
    element.dispatchEvent(new Event("scroll", { bubbles: true }));
  });
  await expect.poll(async () => {
    const attributes = await page.locator(".hex-row").evaluateAll((rows) => rows.map((row) => row.getAttribute("data-row-address") ?? ""));
    return Math.max(...attributes.map((value) => Number.parseInt(value, 16)));
  }, { timeout: 15_000 }).toBeGreaterThan(0x100000);
  await expect(page.locator(".hex-pending")).toHaveCount(0, { timeout: 15_000 });
  const lastByte = page.locator(".hex-row .hex-bytes b").last();
  await lastByte.dispatchEvent("click");
  await expect(page.locator(".hex-meta")).toContainText(/selected @0x[0-9a-f]{7,8}/);
});

test("Editor and Compiler tabs switch between editing and live compiler inspection", async ({ page }) => {
  await page.goto("/");
  await waitRuntimeReady(page);
  await openExploreView(page, "Compiler");
  await expect(page.locator('.main-view-tabs [aria-current="page"]')).toHaveText("Explore · Compiler");
  await expect(page.locator(".workbench-grid")).toBeVisible({ timeout: 15_000 });
  const editorTabs = page.locator(".editor-view-tabs");
  const editorTab = editorTabs.getByRole("tab", { name: "Editor", exact: true });
  const compilerTab = editorTabs.getByRole("tab", { name: "Compiler", exact: true });
  await expect(editorTab).toBeVisible();
  await expect(compilerTab).toBeVisible();
  await editorTab.click();
  await expect(editorTab).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".cm-editor")).toBeVisible();
  await expect(page.locator(".compiler-tab")).toHaveCount(0);
  await compilerTab.click();
  await expect(compilerTab).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".cm-editor")).toHaveCount(0);
  await expect(page.locator(".compiler-tab")).toBeVisible();
  await expect(page.locator(".compiler-heading")).toContainText("llex.c");
  await expect(page.locator(".token-strip button").first()).toBeVisible({ timeout: 10_000 });
  await expect(page.locator(".expdesc-row").first()).toBeVisible({ timeout: 10_000 });
  await page.locator(".expdesc-row").first().click();
  await expect(page.locator(".expdesc-detail")).toContainText("FuncState depth");
  await editorTab.click();
  await expect(page.locator(".cm-editor")).toBeVisible();
  await expect(page.locator(".compiler-tab")).toHaveCount(0);
});

test("Table Lab decodes and displays Limbox and getlastfree for large hash tables", async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto("/");
  await waitRuntimeReady(page);
  await openExploreView(page, "Memory");
  await expect(page.locator(".workbench-grid")).toBeVisible({ timeout: 15_000 });
  await page.getByLabel("Lua source editor").fill(`local t = {}\nfor i = 1, 40 do\n  t["key" .. i] = i\nend\nreturn t`);
  await page.waitForTimeout(800);
  await page.locator(".execution-controls button.primary-button, .phone-transport button.primary-button").click();
  await expect(page.locator(".timeline-event")).toContainText(/Finished at PC|Chunk completed/, { timeout: 15_000 });
  await expect(page.locator(".console-line.console-return")).toContainText("[table]");
  const resultText = await page.locator(".console-line.console-return code").innerText();
  const address = resultText.match(/@0x[0-9a-f]+/)?.[0];
  expect(address).toBeTruthy();
  await page.locator(".stack-table .value-link", { hasText: address! }).first().click();
  await expect(page.locator(".table-inspector")).toBeVisible({ timeout: 10_000 });
  const limbox = page.locator(".limbox-inspector");
  await expect(limbox).toContainText("Limbox @0x");
  await expect(limbox).toContainText("getlastfree(t) = @0x");
  await expect(limbox).toContainText(/node \+ \d+ of \d+/);
  await expect(limbox).toContainText("Limbox");
  await expect(page.locator(".table-inspector")).toContainText("Hash nodes");
});

test("virtualized disassembly renders only windowed rows and scrolls to far opcodes", async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto("/");
  await waitRuntimeReady(page);
  await expect(page.locator(".machine-v2-machine")).toBeVisible();
  await expect(page.locator(".disassembly-row").first()).toBeVisible({ timeout: 15_000 });
  await expect(page.locator(".machine-v2-bytecode-head")).toContainText("instructions");
  await expect(page.locator(".disassembly-row").first().locator(".breakpoint-cell")).toHaveCount(1);
  const cells = await page.locator(".disassembly-row").first().locator(".disassembly-select > span").allInnerTexts();
  expect(cells).toHaveLength(6);
  expect(cells[0]).toMatch(/^\d{3}$/);
  expect(cells[2]).toMatch(/^[0-9a-f]{8}$/);
  expect(cells[3]).toMatch(/^[A-Z0-9]+$/);
  const body = Array.from({ length: 260 }, () => "  x = x + y").join("\n");
  await page.getByLabel("Lua source editor").fill(`local x = 0\nlocal y = 1\n${body}\nreturn x`);
  await page.waitForFunction(() => {
    const text = document.querySelector(".machine-v2-bytecode-head")?.textContent ?? "";
    const match = text.match(/(\d+) instructions/);
    return Boolean(match && Number(match[1]) > 300);
  }, undefined, { timeout: 15_000 });
  await page.waitForTimeout(100);
  const header = await page.locator(".machine-v2-bytecode-head").innerText();
  const total = Number(header.match(/(\d+) instructions/)?.[1] ?? 0);
  expect(total).toBeGreaterThan(300);
  const rowCount = await page.locator(".disassembly-row").count();
  expect(rowCount).toBeGreaterThan(5);
  expect(rowCount).toBeLessThan(80);
  expect(rowCount).toBeLessThan(total);
  const flow = page.getByLabel("Virtualized disassembly grid");
  const metrics = await flow.evaluate((element) => ({ scrollHeight: element.scrollHeight, clientHeight: element.clientHeight }));
  expect(metrics.scrollHeight).toBeGreaterThan(metrics.clientHeight);
  await flow.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
    element.dispatchEvent(new Event("scroll", { bubbles: true }));
  });
  await expect.poll(async () => Math.max(...await page.locator(".disassembly-row").evaluateAll((rows) =>
    rows.map((row) => Number(row.getAttribute("data-pc") ?? -1)))), { timeout: 10_000 }).toBeGreaterThan(total - 30);
  expect(await page.locator(".disassembly-row").count()).toBeLessThan(80);

  // A new short chunk clamps the old scroll position, even when the PC
  // stays at zero. Check the worker's UTF-8 input path at the same time.
  await page.getByLabel("Lua source editor").fill('return "日本語 🌙"');
  await expect(page.locator('.disassembly-row[data-row-index="0"]')).toBeInViewport();
  await expect(page.locator(".disassembly-row").filter({ hasText: "LOADK" })).toContainText("日本語 🌙");
  await expect.poll(() => flow.evaluate((element) => element.scrollTop)).toBe(0);
});

test("unified stack shows max(top, ci.top) and expands to reserved stack capacity", async ({ page }) => {
  await page.goto("/");
  await waitRuntimeReady(page);
  await openExploreView(page, "Memory");
  await expect(page.locator(".stack-window-bar")).toContainText("L->top", { timeout: 15_000 });
  await expect(page.locator(".stack-window-bar")).toContainText("ci->top");
  const bar = await page.locator(".stack-window-bar").innerText();
  const capacity = Number(bar.match(/of (\d+) slots/)?.[1] ?? 0);
  expect(capacity).toBeGreaterThan(20);
  const initialRows = await page.locator(".stack-row").count();
  expect(initialRows).toBeGreaterThan(0);
  await page.getByRole("button", { name: /Show reserved stack/ }).click();
  await expect(page.locator(".stack-row.stack-reserved").first()).toBeVisible();
  const expandedRows = await page.locator(".stack-row").count();
  expect(expandedRows).toBeGreaterThan(initialRows);
  expect(expandedRows).toBe(Math.min(capacity, 1024));
  const lastSlot = Math.max(...await page.locator(".stack-table .stack-row").evaluateAll((rows) =>
    rows.map((row) => Number(row.getAttribute("data-slot") ?? -1))));
  expect(lastSlot).toBe(Math.min(capacity, 1024) - 1);
  await page.getByRole("button", { name: "Collapse to active window" }).click();
  await expect(page.locator(".stack-row")).toHaveCount(initialRows);
  await expect(page.locator(".stack-row.stack-reserved")).toHaveCount(0);
});

test("narrow 730x705 guided layout keeps lesson controls reachable without horizontal overflow", async ({ page }) => {
  await page.setViewportSize({ width: 730, height: 705 });
  await page.goto("/");
  await waitRuntimeReady(page);
  await expect(page.locator(".machine-v2-machine")).toBeVisible();
  const machineOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(machineOverflow).toBeLessThanOrEqual(1);
  await openGuideMap(page);
  const mapOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(mapOverflow).toBeLessThanOrEqual(1);
  await page.getByRole("button", { name: /Start addition lesson/ }).click();
  await expect(page.locator(".study-grid")).toBeVisible();
  const lessonOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(lessonOverflow).toBeLessThanOrEqual(1);
  await expect(page.locator(".lesson-actions button", { hasText: "Next" })).toBeVisible();
  await page.locator(".lesson-actions button", { hasText: "Next" }).click();
  await expect(page.locator(".lesson-progress")).toContainText("STEP 2 /");
});

async function openPhoneOptions(page: Page) {
  const toggle = page.getByRole("button", { name: "Options", exact: true });
  if (await toggle.count() && (await toggle.getAttribute("aria-expanded")) === "false") await toggle.click();
}
