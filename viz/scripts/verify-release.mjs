import { readFile, readdir, stat } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { join, relative, resolve } from "node:path";
import { gzipSync } from "node:zlib";

const failures = [];
const report = {};
const check = (condition, message) => {
  if (!condition) failures.push(message);
};

try {
  const rootDiff = execFileSync("git", ["-C", "..", "diff", "HEAD", "--name-only", "--", ":!viz"], { encoding: "utf8" }).trim();
  const outsideViz = execFileSync("git", ["-C", "..", "status", "--porcelain", "--untracked-files=all", "--", ":!viz"], { encoding: "utf8" }).trim();
  report.rootDiff = rootDiff || "(empty)";
  check(rootDiff === "", `Root Lua repository has tracked modifications: ${rootDiff}`);
  check(outsideViz === "", `Untracked or modified files exist outside viz/: ${outsideViz}`);
} catch {
  report.rootDiff = "(git unavailable)";
  failures.push("Unable to verify that the root Lua sources are unchanged.");
}

const coverage = JSON.parse(await readFile(resolve("src/generated/curriculumCoverage.json"), "utf8"));
report.coverage = coverage.totals;
report.review = {
  version: coverage.version,
  reviewer: coverage.reviewer,
  reviewedAt: coverage.reviewedAt,
  passages: coverage.passages?.length ?? 0,
  diagnostics: coverage.diagnostics?.length ?? 0,
};
check(coverage.version >= 2, "Coverage report must use the reviewed-passage schema.");
check(coverage.passages?.length > 0, "Coverage inventory has no reviewed passages.");
check((coverage.passages ?? []).every((passage) => !passage.stale), "A reviewed passage is stale for the current source.");
check(coverage.byChapter.length === 14, "Coverage inventory must contain all 14 chapters.");
check(coverage.totals.pending === 0, `Coverage inventory still has ${coverage.totals.pending} pending symbols.`);
check(coverage.totals.reviewed + coverage.totals.excluded === coverage.totals.symbols,
  "Every coverage symbol must be reviewed or explicitly excluded.");
check(coverage.byChapter.every((chapter) => chapter.pending === 0),
  "Every chapter must have zero pending coverage symbols.");
check((coverage.diagnostics?.length ?? 0) === 0, "Coverage review reported unresolved diagnostics.");
check(coverage.entries.some((entry) => entry.file === "lua.h"), "Public lua.h symbols are missing from coverage.");
check(coverage.totals.symbols >= 2500, "Coverage inventory is unexpectedly incomplete.");
check(new Set(coverage.entries.map((entry) => entry.id)).size === coverage.entries.length,
  "Coverage entries need unique file/kind/name/anchor identities.");
for (const required of ["lapi.c:function:index2value", "ldo.c:function:luaD_precall", "lstring.c:function:internshrstr", "lvm.c:macro:op_arith_aux"]) {
  check(coverage.entries.some((entry) => `${entry.file}:${entry.kind}:${entry.name}` === required),
    `Coverage inventory is missing ${required}.`);
}
for (const entry of coverage.entries.filter((item) => item.review === "excluded"))
  check(typeof entry.reason === "string" && entry.reason.length > 10, `Excluded symbol lacks rationale: ${entry.id}`);
for (const entry of coverage.entries.filter((item) => item.review === "reviewed"))
  check(coverage.passages.some((passage) => passage.id === entry.passage), `Reviewed symbol lacks a passage: ${entry.id}`);
for (const fake of ["index", "functions", "later"]) {
  check(!coverage.entries.some((entry) => entry.file !== "lua.h" && entry.name === fake),
    `Coverage inventory contains prose-like false positive: ${fake}`);
}
const opcodes = JSON.parse(await readFile("src/generated/opcodes.json", "utf8"));
check(opcodes.length === 85 && new Set(opcodes.map((opcode) => opcode.name)).size === 85,
  "Generated opcode inventory must contain 85 unique opcodes.");
const guideSource = await readFile("src/engine/opcodeGuide.ts", "utf8");
for (const opcode of opcodes)
  check(new RegExp(`^  ${opcode.name}: \\{`, "m").test(guideSource), `Opcode guide is missing ${opcode.name}.`);

const benchmarks = JSON.parse(await readFile(resolve("benchmarks.json"), "utf8"));
report.benchmarks = {
  compileMs: benchmarks.compileMs,
  stepsExecuted: benchmarks.stepsExecuted,
  msPerStep: benchmarks.msPerStep,
  reverseSeekMedianMs: benchmarks.reverseSeekMedianMs,
  reverseSeekOutsideWindowMs: benchmarks.reverseSeekOutsideWindowMs,
  checkpointBytes: benchmarks.checkpointBytes,
};
check(benchmarks.stepsExecuted >= 10_000, "Benchmark must execute at least 10,000 VM steps.");
check(benchmarks.compileMs < 15, `Compile-to-disassembly latency exceeds 15 ms: ${benchmarks.compileMs} ms.`);
check(benchmarks.msPerStep < 10, "Benchmark step latency exceeds 10 ms/step.");
check(benchmarks.reverseSeekMedianMs < 100, "Benchmark reverse seek exceeds 100 ms median.");
check(typeof benchmarks.reverseSeekOutsideWindowMs === "number" && benchmarks.reverseSeekOutsideWindowMs > 0,
  "Benchmark outside-window reverse seek is missing.");

let renderBenchmarks;
try {
  renderBenchmarks = JSON.parse(await readFile(resolve("render-benchmarks.json"), "utf8"));
} catch {
  failures.push("Render benchmark output render-benchmarks.json is missing; run npm run benchmark:render.");
}
if (renderBenchmarks) {
  report.renderBenchmarks = {
    budgetMs: renderBenchmarks.budgetMs,
    metric: renderBenchmarks.metric,
    singleStep: renderBenchmarks.singleStep,
    timelineScrub: renderBenchmarks.timelineScrub,
  };
  check(renderBenchmarks.budgetMs === 4, "Render benchmark must declare the 4 ms budget.");
  check(renderBenchmarks.singleStep?.samples >= 15, "Render benchmark needs at least 15 single-step samples.");
  check(renderBenchmarks.timelineScrub?.samples >= 10, "Render benchmark needs at least 10 timeline-scrub samples.");
  for (const [name, stats] of Object.entries({
    singleStep: renderBenchmarks.singleStep,
    timelineScrub: renderBenchmarks.timelineScrub,
  })) {
    check(stats?.commitMaxMs < 4, `${name} commit render exceeds 4 ms: ${stats?.commitMaxMs}`);
    check(stats?.browserFrameMaxMs < 4,
      `${name} browser frame (BeginMainFrame including paint/commit) exceeds 4 ms: ${stats?.browserFrameMaxMs}`);
    check(stats?.browserFrameMaxMs > 0 && stats?.paintMedianMs > 0 && stats?.rasterMedianMs > 0,
      `${name} is missing browser paint/frame/raster trace samples.`);
    check(stats?.paintMedianMs < 4, `${name} median paint exceeds 4 ms: ${stats?.paintMedianMs}`);
  }
}

// Count every deployed artifact in dist. Vite copies public/ (wasm, generated
// metadata, favicon) into dist, so walking dist covers the actual shipped bundle.
const distFiles = [];
async function walk(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) await walk(path);
    else if (entry.isFile()) distFiles.push(path);
  }
}
await walk(resolve("dist"));
distFiles.sort();
let gzipBytes = 0;
const assets = [];
for (const file of distFiles) {
  const info = await stat(file);
  check(info.size > 0, `Empty build artifact: ${file}`);
  const bytes = file.endsWith(".gz")
    ? await readFile(file)
    : gzipSync(await readFile(file), { level: 9 });
  gzipBytes += bytes.byteLength;
  assets.push({ file: relative("dist", file).replaceAll("\\", "/"), rawBytes: info.size, bytes: bytes.byteLength });
}
const requiredAssets = ["index.html", "wasm/luaviz.js", "wasm/luaviz.wasm", "generated/cSources.json.gz", "generated/curriculumCoverage.json", "sw.js"];
for (const asset of requiredAssets)
  check(assets.some((entry) => entry.file === asset), `Missing deployed release asset: ${asset}`);
report.bundleGzipBytes = gzipBytes;
report.bundleGzipKB = Number((gzipBytes / 1024).toFixed(1));
report.deployedFiles = assets.length;
report.largestAssets = assets.sort((a, b) => b.bytes - a.bytes).slice(0, 8).map((asset) => ({
  file: asset.file, bytes: asset.bytes, gzipKB: Number((asset.bytes / 1024).toFixed(1)),
}));
check(gzipBytes < 600 * 1024, `Gzipped deployed bundle exceeds 600 KB: ${report.bundleGzipKB} KB`);

const sourceBundle = JSON.parse(await readFile("src/generated/cSources.json", "utf8"));
report.bundledSourceFiles = Object.keys(sourceBundle).length;
check(report.bundledSourceFiles >= 59, "Bundled source set is missing Lua core/library files.");
check(Object.keys(sourceBundle).includes("lua.h"), "Public lua.h is missing from the bundled source reader.");

for (const requirement of [
  "src/curriculum/map.ts",
  "src/curriculum/chapters.ts",
  "src/curriculum/chapterLessons.ts",
  "src/curriculum/checks.ts",
  "src/curriculum/reviews.mjs",
  "src/curriculum/review-locks.json",
  "src/workbench/SourcePane.tsx",
  "src/workbench/GuidePane.tsx",
  "src/workbench/MachinePane.tsx",
  "src/workbench/MachineWorkspace.tsx",
  "src/workbench/OperationPane.tsx",
  "src/workbench/ObjectPane.tsx",
  "src/workbench/ChangesPane.tsx",
  "src/engine/machineModel.ts",
  "src/engine/sourceBundle.ts",
  "src/engine/watchTargets.ts",
  "src/engine/referenceTargets.ts",
  "src/workbench/EditorPane.tsx",
  "src/workbench/HeapCanvas.tsx",
  "src/workbench/HexViewer.tsx",
  "src/workbench/VirtualDisassembly.tsx",
  "scripts/benchmark-render.mjs",
  "scripts/c-inventory.mjs",
  "tests/browser/acceptance.spec.ts",
  "tests/browser/machine.spec.ts",
  "tests/browser/machine-controls.spec.ts",
  "tests/browser/machine-gc.spec.ts",
  "tests/browser/machine-state.spec.ts",
  "tests/browser/machine-history.spec.ts",
  "tests/runtime-transitions.mjs",
  "scripts/run-browser-tests.mjs",
]) {
  try {
    await stat(requirement);
  } catch {
    failures.push(`Missing release file: ${requirement}`);
  }
}

console.log(JSON.stringify(report, null, 2));
if (failures.length) {
  console.error(`\nRelease verification failed (${failures.length}):`);
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}
console.log("Release verification passed.");
