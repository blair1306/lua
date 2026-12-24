import { spawnSync } from "node:child_process";
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { inventoryFile } from "./c-inventory.mjs";

const root = resolve(import.meta.dirname, "../..");
const out = resolve(import.meta.dirname, "../src/generated");
const publicGenerated = resolve(import.meta.dirname, "../public/generated");
const outOfScope = new Set(["lua.c", "onelua.c", "ltests.c", "ltests.h"]);
const entries = await readdir(root, { withFileTypes: true });
const files = entries
  .filter((entry) => entry.isFile() && /\.(?:c|h)$/.test(entry.name) && !outOfScope.has(entry.name))
  .sort((a, b) => a.name.localeCompare(b.name));

const sources = {};
const symbols = Object.create(null);
for (const entry of files) {
  const fileName = basename(entry.name);
  const content = await readFile(resolve(root, fileName), "utf8");
  sources[fileName] = content;
  for (const entry of inventoryFile(content)) {
    (symbols[entry.name] ??= []).push({ file: fileName, line: entry.line, kind: entry.kind });
  }
}

const opcodeHeader = sources["lopcodes.h"] ?? "";
const opcodeImpl = sources["lopcodes.c"] ?? "";
const enumStart = opcodeHeader.indexOf("typedef enum {", opcodeHeader.indexOf("Grep \"ORDER OP\""));
const enumEnd = opcodeHeader.indexOf("} OpCode;", enumStart);
const opcodeNames = opcodeHeader.slice(enumStart, enumEnd)
  .split("\n")
  .map((line) => line.match(/^\s*(OP_[A-Z0-9_]+)\s*,?/))
  .filter(Boolean)
  .map((match) => match[1]);
const modeByOpcode = Object.create(null);
for (const match of opcodeImpl.matchAll(/opmode\(([^)]*)\)\s*\/\*\s*(OP_[A-Z0-9_]+)\s*\*\//g)) {
  const args = match[1].split(",").map((part) => part.trim());
  modeByOpcode[match[2]] = args.at(-1);
}
const opcodes = opcodeNames.map((name, index) => {
  const mode = modeByOpcode[name];
  if (!mode) throw new Error(`Missing opcode mode metadata for ${name}`);
  return { id: index, name: name.slice(3), format: mode };
});
const opcodeLocations = Object.create(null);
const vmSource = sources["lvm.c"] ?? "";
for (const match of vmSource.matchAll(/^\s*vmcase\(OP_([A-Z0-9_]+)\)/gm)) {
  opcodeLocations[match[1]] = vmSource.slice(0, match.index).split("\n").length;
}

await mkdir(out, { recursive: true });
await mkdir(publicGenerated, { recursive: true });
const symbolJson = JSON.stringify(symbols);
await writeFile(resolve(out, "cSymbols.json"), symbolJson);
await rm(resolve(publicGenerated, "cSymbols.json.gz"), { force: true });
await writeFile(resolve(out, "opcodes.json"), JSON.stringify(opcodes));
await writeFile(resolve(out, "opcodeLocations.json"), JSON.stringify(opcodeLocations));
const sourceJson = JSON.stringify(sources);
await writeFile(resolve(out, "cSources.json"), sourceJson);
// zlib-ng/zlib builds differ slightly on long JSON streams; use Python's
// zlib when available for a few hundred fewer bucket bytes, with a portable
// Node fallback so the build never depends on Python being installed.
const optimized = spawnSync("python3", ["-c",
  "import sys,zlib\nc=zlib.compressobj(9,zlib.DEFLATED,31,9)\nsys.stdout.buffer.write(c.compress(sys.stdin.buffer.read())+c.flush())",
], { input: sourceJson, maxBuffer: 2_000_000 });
const sourceGzip = optimized.status === 0 && optimized.stdout?.length
  ? optimized.stdout
  : gzipSync(sourceJson, { level: 9, memLevel: 9 });
await writeFile(resolve(publicGenerated, "cSources.json.gz"), sourceGzip);
// The browser always fetches the pre-compressed copy. Remove legacy raw
// duplicates so a build cannot ship both payloads and inflate the bundle.
await rm(resolve(publicGenerated, "cSources.json"), { force: true });
await rm(resolve(publicGenerated, "cSymbols.json"), { force: true });
console.log(`Bundled ${Object.keys(sources).length} Lua C source/header files, ${opcodes.length} opcode descriptors, and ${Object.keys(opcodeLocations).length} VM source locations.`);
