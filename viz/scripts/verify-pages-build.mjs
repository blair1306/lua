import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

const dist = process.argv[2] ? resolve(process.argv[2]) : resolve(import.meta.dirname, "../dist");
const base = "/lua/";
const index = readFileSync(join(dist, "index.html"), "utf8");
const worker = readFileSync(join(dist, "sw.js"), "utf8");
const failures = [];

if (!index.includes(`src="${base}assets/`) || !index.includes(`href="${base}assets/`))
  failures.push(`index.html does not reference built assets under ${base}`);

for (const match of index.matchAll(/(?:src|href)="([^"]+)"/g)) {
  const url = match[1];
  if (!url.startsWith(base)) continue;
  const file = resolve(dist, url.slice(base.length));
  if (!file.startsWith(`${dist}/`) || !existsSync(file))
    failures.push(`index asset is missing or outside dist/: ${url}`);
}

const assetDeclaration = worker.match(/const ASSETS = (\[.*\]);/);
if (!assetDeclaration) {
  failures.push("generated service worker has no precache asset list");
} else {
  const assets = JSON.parse(assetDeclaration[1]);
  for (const required of ["./", "./index.html", "./wasm/luaviz.js", "./wasm/luaviz.wasm"]) {
    if (!assets.includes(required)) failures.push(`service worker does not precache ${required}`);
  }
  for (const asset of assets) {
    const file = resolve(dist, asset);
    if (!file.startsWith(`${dist}/`) && file !== dist) {
      failures.push(`service worker asset escapes dist/: ${asset}`);
    } else if (!existsSync(file)) {
      failures.push(`service worker asset is missing: ${asset}`);
    }
  }
}

function listFiles(directory, prefix = "") {
  return readdirSync(directory).flatMap((name) => {
    const file = join(directory, name);
    const relative = prefix ? `${prefix}/${name}` : name;
    return statSync(file).isDirectory() ? listFiles(file, relative) : [relative];
  });
}

const files = listFiles(dist);
if (!files.includes("THIRD-PARTY-NOTICES.txt")) failures.push("third-party notices are missing");
if (!files.includes("generated/cSources.json.gz")) failures.push("bundled Lua source is missing");

if (failures.length) {
  console.error(`GitHub Pages build verification failed:\n- ${failures.join("\n- ")}`);
  process.exit(1);
}

console.log(`GitHub Pages build verified: ${files.length} deployed files use the ${base} project-site base and all precache assets exist.`);
