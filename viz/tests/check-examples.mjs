import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";

const source = await readFile(new URL("../src/curriculum/checks.ts", import.meta.url), "utf8");
const js = ts.transpile(source, { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 });
const { chapterChecks } = await import(`data:text/javascript;base64,${Buffer.from(js).toString("base64")}`);
const chaptersSource = await readFile(new URL("../src/curriculum/chapters.ts", import.meta.url), "utf8");
const chaptersJs = ts.transpile(chaptersSource, { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 });
const { chapters } = await import(`data:text/javascript;base64,${Buffer.from(chaptersJs).toString("base64")}`);
const { default: createLuaViz } = await import(pathToFileURL(resolve("public/wasm/luaviz.js")).href);
const module = await createLuaViz();
assert.equal(module._viz_init(), 0, "Lua runtime initializes");
assert.equal(chapterChecks.length, 14, "all 14 chapters provide an independent check");
let runnable = 0;
for (const [index, check] of chapterChecks.entries()) {
  assert.ok(check.question.trim() && check.answer.trim() && check.hints.length > 0,
    `Chapter ${index + 1} independent check has a question, hints and worked answer`);
  const citedFiles = [...check.answer.matchAll(/\b[\w-]+\.(?:c|h)\b/g)].map(([file]) => file);
  assert.ok(citedFiles.length > 0, `Chapter ${index + 1} worked answer cites original C source`);
  for (const file of citedFiles)
    await access(resolve("..", file)).catch(() => assert.fail(`Chapter ${index + 1} cites missing source file ${file}`));
  if (check.sourceOnly) continue;
  assert.notEqual(check.example.trim(), chapters[index]?.example?.trim(),
    `Chapter ${index + 1} independent check changes its guided example`);
  const bytes = new TextEncoder().encode(check.example);
  const pointer = module._malloc(bytes.length + 1);
  module.stringToUTF8(check.example, pointer, bytes.length + 1);
  const compileStatus = module._viz_load(pointer, bytes.length);
  module._free(pointer);
  assert.equal(compileStatus, 0, `Chapter ${index + 1} independent check compiles`);
  let status = 1;
  let steps = 0;
  while (status === 1 && steps++ < 20_000) status = module._viz_step();
  assert.equal(status, 0, `Chapter ${index + 1} independent check completes without error`);
  const snapshot = JSON.parse(module.UTF8ToString(module._viz_get_snapshot()));
  assert.ok(Array.isArray(check.expected),
    `Chapter ${index + 1} independent check declares an expected result`);
  assert.ok(snapshot.result && snapshot.result.count === check.expected.length,
    `Chapter ${index + 1} check exposes its exact expected result interval`);
  const values = snapshot.stack
    .filter((slot) => slot.slot >= snapshot.result.startSlot &&
      slot.slot < snapshot.result.startSlot + snapshot.result.count)
    .map((slot) => slot.tag === "nil" ? null
      : slot.tag === "boolean" ? slot.value === "true"
        : slot.value);
  assert.deepEqual(values, check.expected, `Chapter ${index + 1} independent check values match`);
  runnable++;
}
console.log(`WASM independent checks passed: ${runnable} runnable examples compiled, completed and returned values; ${chapterChecks.length - runnable} declared source-only.`);
