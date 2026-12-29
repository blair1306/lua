import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";

const loadTs = async (path) => {
  const source = await readFile(path, "utf8");
  const js = ts.transpile(source, {
    module: ts.ModuleKind.ESNext,
    target: ts.ScriptTarget.ES2022,
  });
  return import(`data:text/javascript;base64,${Buffer.from(js).toString("base64")}`);
};

const { chapterInvestigations } = await loadTs(new URL("../src/curriculum/investigations.ts", import.meta.url));
const { chapters } = await loadTs(new URL("../src/curriculum/chapters.ts", import.meta.url));
const { default: createLuaViz } = await import(pathToFileURL(resolve("public/wasm/luaviz.js")).href);
const module = await createLuaViz();
assert.equal(module._viz_init(), 0, "Lua runtime initializes");

let runnable = 0;
let sourceOnly = 0;
for (const [chapterKey, investigations] of Object.entries(chapterInvestigations)) {
  const chapterIndex = Number(chapterKey);
  const chapter = chapters[chapterIndex];
  assert.ok(chapter, `chapter ${chapterIndex + 1} exists`);
  for (const investigation of investigations) {
    for (const read of investigation.reads) {
      if (typeof read === "number")
        assert.ok(chapter.links[read], `Chapter ${chapterIndex + 1} ${investigation.id}: linked passage index ${read} exists`);
    }
    if (!investigation.verify) {
      assert.ok(investigation.reads.length > 0, `Chapter ${chapterIndex + 1} ${investigation.id}: source-only investigation has a linked passage`);
      sourceOnly++;
      continue;
    }
    runnable++;
    const code = investigation.fixture;
    assert.ok(code, `Chapter ${chapterIndex + 1} ${investigation.id}: runnable investigation has a fixture`);
    const bytes = new TextEncoder().encode(code);
    const pointer = module._malloc(bytes.length + 1);
    module.stringToUTF8(code, pointer, bytes.length + 1);
    const compileStatus = module._viz_load(pointer, bytes.length);
    module._free(pointer);
    assert.equal(compileStatus, 0, `Chapter ${chapterIndex + 1} ${investigation.id}: fixture compiles`);
    let status = 1;
    let steps = 0;
    while (status === 1 && steps++ < 20_000) status = module._viz_step();
    assert.ok(steps < 20_001, `Chapter ${chapterIndex + 1} ${investigation.id}: fixture terminates`);
    const snapshot = JSON.parse(module.UTF8ToString(module._viz_get_snapshot()));
    const verify = investigation.verify;
    assert.equal(snapshot.status, verify.status, `Chapter ${chapterIndex + 1} ${investigation.id}: final status`);
    const resultSlots = snapshot.status === 0 && snapshot.result?.count >= 0
      ? snapshot.stack.filter((slot) => slot.slot >= snapshot.result.startSlot &&
          slot.slot < snapshot.result.startSlot + snapshot.result.count)
      : [];
    const values = snapshot.status === 0
      ? resultSlots.map((slot) => slot.value)
      : snapshot.stack.filter((slot) => slot.value !== "nil").map((slot) => slot.value);
    if (verify.resultCount !== undefined)
      assert.equal(snapshot.result?.count, verify.resultCount, `Chapter ${chapterIndex + 1} ${investigation.id}: result count`);
    for (const expected of verify.includes ?? [])
      assert.ok(values.includes(expected), `Chapter ${chapterIndex + 1} ${investigation.id}: expected value ${String(expected)}`);
    for (const expected of verify.typedIncludes ?? [])
      assert.ok(resultSlots.some((slot) => slot.tag === expected.tag && slot.value === expected.value),
        `Chapter ${chapterIndex + 1} ${investigation.id}: expected typed slot ${expected.tag} ${String(expected.value)}`);
    if (verify.objectPlaceholder)
      assert.ok(values.some((value) => typeof value === "string" && value.startsWith("@0x")),
        `Chapter ${chapterIndex + 1} ${investigation.id}: expected object address placeholder`);
    if (verify.includesText)
      assert.ok(values.some((value) => String(value).includes(verify.includesText)),
        `Chapter ${chapterIndex + 1} ${investigation.id}: expected text ${verify.includesText}`);
  }
}
assert.equal(runnable, 49, "all 49 runnable investigations execute");
assert.equal(sourceOnly, 2, "both source-only investigations are declared");
console.log(`WASM investigation fixtures passed: ${runnable} runnable investigations compiled, executed and matched typed expectations; ${sourceOnly} source-only investigations verified.`);
