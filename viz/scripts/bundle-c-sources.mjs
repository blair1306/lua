import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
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
const objectTypeSymbols = {
  table: "Table",
  string: "TString",
  proto: "Proto",
  closure: "LClosure",
  cclosure: "CClosure",
  "light-function": "CClosure",
  upvalue: "UpVal",
  thread: "lua_State",
  userdata: "Udata",
};
const objectImplementations = Object.fromEntries(Object.entries(objectTypeSymbols).map(([kind, symbol]) => {
  const sites = symbols[symbol] ?? [];
  const site = sites.find((entry) => entry.kind === "type") ?? sites[0];
  return [kind, site ? { file: site.file, line: site.line, symbol } : null];
}));
await writeFile(resolve(out, "implementationLocations.json"), JSON.stringify({ objects: objectImplementations }));
const sourceJson = JSON.stringify(sources);
await writeFile(resolve(out, "cSources.json"), sourceJson);

/*
 * Exact, lossless compact container for the original sources. Repeated byte
 * pairs are replaced by unused byte values (a static byte-pair encoding),
 * then the container is compressed. This is deterministic, reversible and
 * keeps every original byte of every file; the browser-side decoder is in
 * src/engine/sourceBundle.ts.
 *
 * File order is free because the decoder rebuilds a name -> body map. Greedy
 * 4-gram similarity ordering clusters related sources within the deflate
 * window, and scoring candidate pairs by non-overlapping occurrences times
 * the square root of their expansion size favors longer reusable sequences
 * over short high-frequency pairs. Both improve gzip size without changing
 * the decoder or container format.
 */
function orderSources(entries) {
  const names = Object.keys(entries);
  if (names.length < 3) return names.reverse();
  const grams = new Map(names.map((name) => {
    const set = new Set();
    const compact = entries[name].replace(/\s+/g, " ");
    for (let index = 0; index + 4 <= compact.length; index++) set.add(compact.slice(index, index + 4));
    return [name, set];
  }));
  const similarity = (left, right) => {
    const a = grams.get(left);
    const b = grams.get(right);
    let shared = 0;
    for (const gram of a) if (b.has(gram)) shared++;
    return shared / Math.sqrt(a.size * b.size + 1);
  };
  const remaining = new Set(names);
  const ordered = [remaining.has("lvm.c") ? "lvm.c" : names[0]];
  remaining.delete(ordered[0]);
  while (remaining.size) {
    const last = ordered[ordered.length - 1];
    let bestName;
    let bestScore = -1;
    for (const name of remaining) {
      const score = similarity(last, name);
      if (score > bestScore) {
        bestScore = score;
        bestName = name;
      }
    }
    ordered.push(bestName);
    remaining.delete(bestName);
  }
  return ordered;
}

function encodeSourceBundle(entries) {
  const names = orderSources(entries);
  const raw = Buffer.from(`${names.join("\n")}\0${names.map((name) => entries[name]).join("\0")}`);
  const present = new Uint8Array(256);
  for (const byte of raw) present[byte] = 1;
  const tokens = [];
  for (let byte = 0; byte < 256; byte++) if (!present[byte]) tokens.push(byte);
  let current = raw;
  const rules = [];
  const expansionLength = new Uint32Array(256);
  expansionLength.fill(1);
  for (const token of tokens) {
    if (current.length < 2) break;
    const counts = new Int32Array(65536);
    for (let index = 0; index + 1 < current.length; index++)
      counts[(current[index] << 8) | current[index + 1]]++;
    // Only identical-byte pairs overlap themselves; count their actual
    // non-overlapping replacements directly from runs of the same byte.
    const selfPairs = new Int32Array(256);
    for (let index = 0; index < current.length;) {
      let end = index + 1;
      while (end < current.length && current[end] === current[index]) end++;
      selfPairs[current[index]] += (end - index) >> 1;
      index = end;
    }
    let best = -1;
    let bestScore = -1;
    for (let pair = 0; pair < 65536; pair++) {
      if (counts[pair] < 2) continue;
      const first = pair >> 8;
      const second = pair & 255;
      const occurrences = first === second ? selfPairs[first] : counts[pair];
      if (occurrences < 2) continue;
      const score = occurrences * Math.sqrt(expansionLength[first] + expansionLength[second] - 1);
      if (score > bestScore) {
        bestScore = score;
        best = pair;
      }
    }
    if (best < 0) break;
    const first = best >> 8;
    const second = best & 255;
    const next = new Uint8Array(current.length);
    let size = 0;
    for (let index = 0; index < current.length; index++) {
      if (index + 1 < current.length && current[index] === first && current[index + 1] === second) {
        next[size++] = token;
        index++;
      } else {
        next[size++] = current[index];
      }
    }
    current = next.subarray(0, size);
    expansionLength[token] = expansionLength[first] + expansionLength[second];
    rules.push([token, first, second]);
  }
  const bitset = new Uint8Array(32);
  for (const [token] of rules) bitset[token >> 3] |= 1 << (token & 7);
  const pairBytes = new Uint8Array(rules.length * 2);
  rules.forEach(([, first, second], index) => {
    pairBytes[index * 2] = first;
    pairBytes[index * 2 + 1] = second;
  });
  return Buffer.concat([bitset, pairBytes, current]);
}

async function compressGzip(input) {
  const directory = await mkdtemp(join(tmpdir(), "lua-viz-gzip-"));
  try {
    const source = join(directory, "payload");
    const archive = join(directory, "payload.gz");
    await writeFile(source, input);
    const zopfli = resolve(import.meta.dirname, "../node_modules/.bin/zopfli");
    const zopfliResult = spawnSync(zopfli, ["--gzip", "-i", "15", source], { stdio: "ignore" });
    if (zopfliResult.status === 0) {
      try {
        return await readFile(archive);
      } catch {
        // Fall through to other compressors.
      }
    }
    const seven = spawnSync("7zz", ["a", "-tgzip", "-mx=9", archive, source], { stdio: "ignore" });
    if (seven.status === 0) {
      try {
        return await readFile(archive);
      } catch {
        // Fall through to the portable compressors.
      }
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
  const optimized = spawnSync("python3", ["-c",
    "import sys,zlib\nc=zlib.compressobj(9,zlib.DEFLATED,31,9)\nsys.stdout.buffer.write(c.compress(sys.stdin.buffer.read())+c.flush())",
  ], { input, maxBuffer: 2_000_000 });
  if (optimized.status === 0 && optimized.stdout?.length) return optimized.stdout;
  return gzipSync(input, { level: 9, memLevel: 9 });
}

const sourceBundle = encodeSourceBundle(sources);
const sourceGzip = await compressGzip(sourceBundle);
await writeFile(resolve(publicGenerated, "cSources.json.gz"), sourceGzip);
// The browser always fetches the pre-compressed copy. Remove legacy raw
// duplicates so a build cannot ship both payloads and inflate the bundle.
await rm(resolve(publicGenerated, "cSources.json"), { force: true });
await rm(resolve(publicGenerated, "cSymbols.json"), { force: true });
console.log(`Bundled ${Object.keys(sources).length} Lua C source/header files, ${opcodes.length} opcode descriptors, and ${Object.keys(opcodeLocations).length} VM source locations.`);
