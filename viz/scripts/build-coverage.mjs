import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { fileReviews, reviewPolicy } from "../src/curriculum/reviews.mjs";
import { inventoryFile } from "./c-inventory.mjs";

const root = resolve(import.meta.dirname, "../..");
const publicGenerated = resolve(import.meta.dirname, "../public/generated");
const sourceGenerated = resolve(import.meta.dirname, "../src/generated");
const reviewLocks = JSON.parse(await readFile(resolve(import.meta.dirname, "../src/curriculum/review-locks.json"), "utf8"));
const diagnostics = [];

// Scope: Lua 5.5.1 core, auxiliary API and standard libraries, including headers.
// Only the standalone drivers, amalgamation wrapper and test harness are out of scope.
const excludedFiles = new Set(["lua.c", "onelua.c", "ltests.c", "ltests.h"]);
const entries = await readdir(root, { withFileTypes: true });
const files = entries
  .filter((entry) => entry.isFile() && /\.(?:c|h)$/.test(entry.name))
  .map((entry) => entry.name)
  .filter((name) => !excludedFiles.has(name))
  .sort();

const sourceHashes = new Map();
const sourceLines = new Map();
for (const file of files) {
  const content = await readFile(resolve(root, file), "utf8");
  sourceHashes.set(file, createHash("sha256").update(content).digest("hex"));
  sourceLines.set(file, content.split("\n"));
}

function mechanicalExclusion(entry) {
  for (const rule of reviewPolicy.mechanicalExclusions) {
    if (rule.pattern && entry.kind === "macro" && new RegExp(rule.pattern).test(entry.name))
      return { test: rule.test, reason: rule.reason };
    if (rule.names?.includes(entry.name))
      return { test: rule.test, reason: rule.reason };
  }
  return undefined;
}

const sourceOnlyFiles = new Set(Object.entries(fileReviews)
  .filter(([, review]) => review.evidence === "source-only")
  .map(([file]) => file));
const passages = [];
const passageByFile = new Map();

for (const file of files) {
  const review = fileReviews[file];
  const lineCount = sourceLines.get(file).length;
  if (!review) {
    diagnostics.push(`${file}: no reviewed passage metadata`);
    continue;
  }
  if (!Number.isInteger(review.chapter) || review.chapter < 1 || review.chapter > 14)
    diagnostics.push(`${file}: chapter must be 1..14 (got ${review.chapter})`);
  if (!["runnable", "source-only"].includes(review.evidence))
    diagnostics.push(`${file}: invalid evidence mode ${review.evidence}`);
  if (typeof review.summary !== "string" || review.summary.trim().length < 40)
    diagnostics.push(`${file}: review summary is missing or too short`);
  const lock = reviewLocks.files?.[file];
  const stale = lock !== sourceHashes.get(file);
  if (stale)
    diagnostics.push(`${file}: source changed since review (lock ${lock ?? "missing"}, current ${sourceHashes.get(file)})`);

  const sections = review.sections?.length
    ? review.sections
    : [{ from: 1, to: lineCount, title: `${file} overview`, rationale: review.summary }];
  let previousTo = 0;
  for (const section of sections) {
    if (!Number.isInteger(section.from) || !Number.isInteger(section.to) ||
        section.from < 1 || section.to > lineCount || section.from > section.to) {
      diagnostics.push(`${file}: invalid passage range ${section.from}-${section.to} (file has ${lineCount} lines)`);
      continue;
    }
    if (section.from <= previousTo)
      diagnostics.push(`${file}: overlapping or unsorted passage starting at line ${section.from}`);
    previousTo = section.to;
    if (!section.title || !section.rationale)
      diagnostics.push(`${file}:${section.from}-${section.to}: passage needs a title and rationale`);
    const evidence = section.evidence ?? review.evidence;
    if (!["runnable", "source-only"].includes(evidence))
      diagnostics.push(`${file}:${section.from}-${section.to}: invalid evidence mode ${evidence}`);
    const passage = {
      id: `${file}:${section.from}-${section.to}`,
      file,
      chapter: review.chapter - 1,
      from: section.from,
      to: section.to,
      title: section.title,
      rationale: section.rationale,
      evidence,
      sourceHash: sourceHashes.get(file),
      stale,
    };
    passages.push(passage);
  }
  passageByFile.set(file, sections.map((section, index) => ({
    ...section,
    id: passages[passages.length - sections.length + index].id,
    evidence: section.evidence ?? review.evidence,
  })));
}

const allEntries = [];
for (const file of files) {
  const review = fileReviews[file];
  const content = (await readFile(resolve(root, file), "utf8"));
  const stale = reviewLocks.files?.[file] !== sourceHashes.get(file);
  const filePassages = passageByFile.get(file) ?? [];
  for (const inventoryEntry of inventoryFile(content)) {
    const { kind, name, line } = inventoryEntry;
    const exclusion = mechanicalExclusion({ kind, name });
    const chapter = review ? review.chapter - 1 : -1;
    const identity = `${file}:${kind}:${name}:${line}`;
    if (exclusion) {
      allEntries.push({
        id: identity, file, kind, name, line, chapter,
        evidence: review?.evidence ?? "source-only",
        review: "excluded",
        exclusion: exclusion.test,
        reason: exclusion.reason,
      });
      continue;
    }
    if (!review) {
      allEntries.push({ id: identity, file, kind, name, line, chapter: -1, evidence: "source-only", review: "pending", issue: "missing file review" });
      continue;
    }
    const matches = filePassages.filter((section) => line >= section.from && line <= section.to);
    if (matches.length !== 1) {
      const issue = matches.length === 0 ? "no reviewed passage covers this line" : "multiple passages cover this line";
      diagnostics.push(`${file}:${line} (${kind} ${name}): ${issue}`);
      allEntries.push({ id: identity, file, kind, name, line, chapter, evidence: review.evidence, review: "pending", issue });
      continue;
    }
    const passage = matches[0];
    if (stale) {
      allEntries.push({ id: identity, file, kind, name, line, chapter, evidence: passage.evidence, review: "pending", passage: passage.id, issue: "source changed since review" });
      continue;
    }
    allEntries.push({
      id: identity, file, kind, name, line, chapter,
      evidence: passage.evidence,
      review: "reviewed",
      passage: passage.id,
    });
  }
}
allEntries.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.name.localeCompare(b.name));

const total = allEntries.length;
const reviewed = allEntries.filter((entry) => entry.review === "reviewed").length;
const pending = allEntries.filter((entry) => entry.review === "pending").length;
const excluded = allEntries.filter((entry) => entry.review === "excluded").length;
const runnable = allEntries.filter((entry) => entry.evidence === "runnable").length;
const sourceOnly = allEntries.filter((entry) => entry.evidence === "source-only").length;
const unresolved = allEntries.filter((entry) => entry.review === "pending" && entry.issue).length;
const totals = { symbols: total, reviewed, pending, excluded, unresolved, runnable, sourceOnly };

const byFile = {};
for (const entry of allEntries) {
  const row = (byFile[entry.file] ??= { total: 0, reviewed: 0, pending: 0, excluded: 0, unresolved: 0, runnable: 0, sourceOnly: 0 });
  row.total++;
  row[entry.review]++;
  if (entry.review === "pending" && entry.issue) row.unresolved++;
  if (entry.evidence === "runnable") row.runnable++;
  else row.sourceOnly++;
}
const byChapter = Array.from({ length: 14 }, (_, chapter) => {
  const rows = allEntries.filter((entry) => entry.chapter === chapter);
  return {
    chapter,
    total: rows.length,
    reviewed: rows.filter((entry) => entry.review === "reviewed").length,
    pending: rows.filter((entry) => entry.review === "pending").length,
    excluded: rows.filter((entry) => entry.review === "excluded").length,
    runnable: rows.filter((entry) => entry.evidence === "runnable").length,
    sourceOnly: rows.filter((entry) => entry.evidence === "source-only").length,
  };
});

const report = {
  version: 2,
  luaVersion: "5.5.1",
  reviewedAt: reviewPolicy.reviewedAt,
  reviewer: reviewPolicy.reviewer,
  scope: "Lua 5.5.1 core, auxiliary library, standard libraries and headers; standalone lua.c, amalgamation onelua.c and test harness ltests.c/ltests.h are excluded.",
  totals,
  byChapter,
  byFile,
  passages,
  entries: allEntries,
  diagnostics,
};
await mkdir(publicGenerated, { recursive: true });
await mkdir(sourceGenerated, { recursive: true });
const json = JSON.stringify(report);
const summary = JSON.stringify({
  version: report.version,
  luaVersion: report.luaVersion,
  reviewedAt: report.reviewedAt,
  reviewer: report.reviewer,
  scope: report.scope,
  totals: report.totals,
  byChapter: report.byChapter,
  byFile: report.byFile,
});
await writeFile(resolve(publicGenerated, "curriculumCoverage.json"), summary);
await writeFile(resolve(sourceGenerated, "curriculumCoverage.json"), json);
console.log(`Coverage inventory: ${totals.symbols} symbols across ${Object.keys(byFile).length} files — ${pending} pending, ${reviewed} reviewed, ${excluded} excluded (${sourceOnly} source-only, ${passages.length} reviewed passages).`);
if (diagnostics.length) {
  console.error(`Coverage review failed with ${diagnostics.length} issue(s):`);
  for (const diagnostic of diagnostics.slice(0, 80)) console.error(`- ${diagnostic}`);
  if (diagnostics.length > 80) console.error(`- … ${diagnostics.length - 80} more`);
  process.exit(1);
}
