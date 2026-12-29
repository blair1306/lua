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

// Negative control: a table __add fallback returns the same integer result as
// the reference lesson, but must not satisfy its ADD-fast-path contract.
const wrongPath = `local mt = { __add = function(left, right) return 30 end }
local a = setmetatable({}, mt)
local b = setmetatable({}, mt)
return a + b`;
const wrongPathBytes = new TextEncoder().encode(wrongPath);
const wrongPathPointer = module._malloc(wrongPathBytes.length + 1);
module.stringToUTF8(wrongPath, wrongPathPointer, wrongPathBytes.length + 1);
assert.equal(module._viz_load(wrongPathPointer, wrongPathBytes.length), 0,
  "Chapter 06 negative-control fixture compiles in genuine WASM");
module._free(wrongPathPointer);
let wrongPathStatus = 1;
let wrongPathSteps = 0;
while (wrongPathStatus === 1 && wrongPathSteps++ < 10_000)
  wrongPathStatus = module._viz_step();
assert.equal(wrongPathStatus, 0, "Chapter 06 negative-control fixture completes");
const wrongPathSnapshot = JSON.parse(module.UTF8ToString(module._viz_get_snapshot()));
const wrongPathResults = wrongPathSnapshot.stack.filter((slot) =>
  slot.slot >= wrongPathSnapshot.result.startSlot &&
  slot.slot < wrongPathSnapshot.result.startSlot + wrongPathSnapshot.result.count);
assert.equal(wrongPathSnapshot.result.count, 1, "negative control returns one result");
const wrongPathResult = wrongPathResults[0];
assert.equal(wrongPathResult?.tag, "integer", "fallback returns the same integer-typed result");
assert.equal(wrongPathResult?.value, 30, "fallback returns the same value as the reference lesson");
const wrongPathTrace = JSON.parse(module.UTF8ToString(module._viz_get_trace()));
const fetches = wrongPathTrace.filter((event) => event.category === "vm" && event.name === "fetch");
// Lua 5.5.1 opcode IDs: ADD=34, MMBIN=46. VM fetch arg1 is the Proto PC.
const addFetchIndex = fetches.findIndex((event) => event.arg0 === 34);
assert.ok(addFetchIndex >= 0, "negative control executes OP_ADD");
const addFetch = fetches[addFetchIndex];
const fallbackFetch = fetches[addFetchIndex + 1];
assert.equal(fallbackFetch?.arg0, 46, "OP_ADD falls through and fetches the following OP_MMBIN");
assert.equal(fallbackFetch.arg1, addFetch.arg1 + 1, "MMBIN is fetched at the instruction immediately after ADD");
assert.ok(wrongPathTrace.some((event) =>
  event.category === "metamethod" && event.name === "binary-fallback"),
"the fetched MMBIN invokes the binary metamethod fallback");
const chapter06FastPathContract = fetches.some((event, index) =>
  event.arg0 === 34 && fetches[index + 1]?.arg0 !== 46 &&
  fetches[index + 1]?.arg1 === event.arg1 + 2);
assert.equal(chapter06FastPathContract, false,
  "typed Chapter 06 fast-path contract rejects the observed MMBIN fallback path");

console.log(`WASM chapter examples passed: ${chapters.length} guided Lua examples compiled, executed, and returned expected values.`);
