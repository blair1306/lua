import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";

const source = await readFile(new URL("../src/curriculum/checks.ts", import.meta.url), "utf8");
const js = ts.transpile(source, { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 });
const { chapterChecks } = await import(`data:text/javascript;base64,${Buffer.from(js).toString("base64")}`);
const { default: createLuaViz } = await import(pathToFileURL(resolve("public/wasm/luaviz.js")).href);
const module = await createLuaViz();
assert.equal(module._viz_init(), 0, "Lua runtime initializes");
let runnable = 0;
for (const [index, check] of chapterChecks.entries()) {
  if (check.sourceOnly) continue;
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
  assert.ok(snapshot.result.count >= 1,
    `Chapter ${index + 1} check returns at least one value in the exact result interval`);
  runnable++;
}
console.log(`WASM independent checks passed: ${runnable} runnable examples compiled, completed and returned values; ${chapterChecks.length - runnable} declared source-only.`);
