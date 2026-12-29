// Records the source revision covered by each entry in reviews.mjs.
// Run this only after reviewing every affected passage: changing a lock
// without re-reading the code defeats the release coverage gate.
import { createHash } from "node:crypto";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { fileReviews } from "../src/curriculum/reviews.mjs";

const root = resolve(import.meta.dirname, "../..");
const excludedFiles = new Set(["lua.c", "onelua.c", "ltests.c", "ltests.h"]);
const files = (await readdir(root, { withFileTypes: true }))
  .filter((entry) => entry.isFile() && /\.(?:c|h)$/.test(entry.name))
  .map((entry) => basename(entry.name))
  .filter((name) => !excludedFiles.has(name))
  .sort();

const missing = files.filter((file) => !fileReviews[file]);
const extra = Object.keys(fileReviews).filter((file) => !files.includes(file));
if (missing.length || extra.length) {
  if (missing.length) console.error(`Missing reviews: ${missing.join(", ")}`);
  if (extra.length) console.error(`Reviews for out-of-scope or missing files: ${extra.join(", ")}`);
  process.exit(1);
}

const locks = { version: 1, luaVersion: "5.5.1", files: {} };
for (const file of files) {
  const content = await readFile(resolve(root, file), "utf8");
  locks.files[file] = createHash("sha256").update(content).digest("hex");
}
await writeFile(resolve(import.meta.dirname, "../src/curriculum/review-locks.json"),
  JSON.stringify(locks, null, 2) + "\n");
console.log(`Recorded source locks for ${files.length} reviewed files.`);
