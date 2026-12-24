import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";

const chapterSource = await readFile(new URL("../src/curriculum/chapters.ts", import.meta.url), "utf8");
const chapterJs = ts.transpile(chapterSource, {
  module: ts.ModuleKind.ESNext,
  target: ts.ScriptTarget.ES2022,
});
const { chapters } = await import(`data:text/javascript;base64,${Buffer.from(chapterJs).toString("base64")}`);
const wasmModulePath = resolve("public/wasm/luaviz.js");
const { default: createLuaModule } = await import(pathToFileURL(wasmModulePath).href);
const module = await createLuaModule();
assert.equal(module._viz_init(), 0, "Lua runtime initializes");
const expectedReturns = [
  [42, "aul"],
  ["stack value"],
  ["false", 42, "lua", "@object"],
  ["true", 41],
  [42],
  [10],
  [42],
  ["true", 64],
  [30, "sparse"],
  [5],
  [3],
  ["<runtime-error>"],
  ["fallback"],
  ["temporary"],
];

for (const [index, chapter] of chapters.entries()) {
  const bytes = new TextEncoder().encode(chapter.example);
  const pointer = module._malloc(bytes.length + 1);
  module.stringToUTF8(chapter.example, pointer, bytes.length + 1);
  const compileStatus = module._viz_load(pointer, bytes.length);
  module._free(pointer);
  assert.equal(compileStatus, 0, `${chapter.title}: example compiles`);

  let status = 1;
  let steps = 0;
  while (status === 1 && steps++ < 10_000)
    status = module._viz_step();
  assert.ok(steps < 10_001, `${chapter.title}: example terminates within the step bound`);
  const expectsRuntimeError = chapter.title === "Debugging internals";
  assert.equal(status, expectsRuntimeError ? 2 : 0,
    `${chapter.title}: expected runtime completion status`);
  const snapshot = JSON.parse(module.UTF8ToString(module._viz_get_snapshot()));
  const resultSlots = expectsRuntimeError
    ? snapshot.stack
    : snapshot.stack.filter((slot) => slot.slot >= snapshot.result.startSlot &&
        slot.slot < snapshot.result.startSlot + snapshot.result.count);
  assert.ok(expectsRuntimeError || resultSlots.length === snapshot.result.count,
    `${chapter.title}: snapshot exposes exact result interval`);
  const stackValues = resultSlots.map((slot) => slot.value).filter((value) => value !== "nil");
  for (const expected of expectedReturns[index]) {
    if (expected === "<runtime-error>") {
      assert.ok(stackValues.some((value) => String(value).includes("field 'missing'")),
        `${chapter.title}: expected the missing-field runtime error`);
    } else if (expected === "@object") {
      assert.ok(stackValues.some((value) => typeof value === "string" && value.startsWith("@0x")),
        `${chapter.title}: expected an authentic Lua object return`);
    } else {
      assert.ok(stackValues.includes(expected),
        `${chapter.title}: expected return value ${String(expected)}`);
    }
  }
}

console.log(`WASM chapter examples passed: ${chapters.length} guided Lua examples compiled, executed, and returned expected values.`);
