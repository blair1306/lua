import { chapters } from "./chapters";
import {
  referenceLessonStops,
  type LessonVerification,
  type ReferenceLessonStop,
} from "./lesson";

const verifications: LessonVerification[] = [
  { status: 0, includes: [42, "aul"] },
  { status: 0, includes: ["stack value"] },
  { status: 0, includes: ["false", 42, "lua"], objectPlaceholder: true },
  { status: 0, includes: ["true", 41] },
  { status: 0, includes: [42] },
  { status: 0, includes: [30] },
  { status: 0, includes: [42] },
  { status: 0, includes: ["true", 64] },
  { status: 0, includes: [30, "sparse"] },
  { status: 0, includes: [5] },
  { status: 0, includes: [3] },
  { status: 2, includesText: "field 'missing'" },
  { status: 0, includes: ["fallback"] },
  { status: 0, includes: ["temporary"] },
];

export function buildChapterLesson(chapterIndex: number): ReferenceLessonStop[] {
  if (chapterIndex === 5) return referenceLessonStops;
  const chapter = chapters[chapterIndex];
  if (!chapter) return [];
  const readStops: ReferenceLessonStop[] = chapter.links.map((link, index) => ({
    id: `ch${chapterIndex + 1}-${index}-${link.label}`,
    step: index + 1,
    title: index === 0 ? `Read ${link.label} first` : `Read ${link.label}`,
    file: link.file,
    line: link.line,
    question: link.question,
    body: link.explanation,
    hint: link.hint ?? `Open ${link.file}:${link.line} and trace the identifiers used by ${link.label}.`,
    action: { kind: "read" },
    ...(link.sourceOnly ? { sourceOnlyReason: link.reason ?? "This path is not executable in the browser build." } : {}),
  }));
  readStops.push({
    id: `ch${chapterIndex + 1}-verify`,
    step: readStops.length + 1,
    title: "Run the lab and verify the observed outcome",
    file: chapter.files[0],
    line: chapter.links[0]?.line ?? 1,
    question: chapter.lab,
    body: `${chapter.focus} This lab uses the chapter fixture shown in the editor. Run the scripted experiment to completion and compare the returned values or error with the original C passages and your independent reading check.`,
    hint: "Run to completion, inspect the visible return values and the verified evidence line, then compare them with the saved source locations.",
    action: { kind: "complete" },
    verify: verifications[chapterIndex],
    evidenceLabel: "Verified chapter outcome",
  });
  return readStops;
}

export const chapterLessonStops: ReferenceLessonStop[][] =
  chapters.map((_, index) => buildChapterLesson(index));

export function lessonStopsFor(chapterIndex: number) {
  return chapterIndex >= 0 ? chapterLessonStops[chapterIndex] ?? [] : [];
}
