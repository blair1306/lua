import { chapters } from "./chapters";
import { chapterInvestigations, type InvestigationSpec } from "./investigations";
import {
  referenceLessonFixture,
  referenceLessonStops,
  type ReferenceLessonStop,
} from "./lesson";

function investigationStops(chapterIndex: number, inv: InvestigationSpec, startStep: number): ReferenceLessonStop[] {
  const chapter = chapters[chapterIndex];
  const base = `ch${chapterIndex + 1}-${inv.id}`;
  const stops: ReferenceLessonStop[] = [];
  inv.reads.forEach((read, index) => {
    const custom = typeof read === "number" ? undefined : read;
    const link = typeof read === "number" ? chapter.links[read] : undefined;
    const file = custom?.file ?? link?.file ?? chapter.files[0];
    const line = custom?.line ?? link?.line ?? 1;
    const sourceOnlyReason = custom?.sourceOnlyReason ??
      (link?.sourceOnly ? link.reason ?? "This path is not executable in the browser build." : undefined) ??
      (inv.verify ? undefined : "This host/debug path is unavailable in the browser build; inspect the C source only.");
    stops.push({
      id: `${base}-read-${index}`,
      step: startStep + index,
      title: custom?.title ?? link?.label ?? inv.title,
      file,
      line,
      question: custom?.question ?? link?.question ?? `What does ${inv.title} show in C?`,
      body: custom?.body ?? link?.explanation ?? "Read the cited C passage before continuing.",
      hint: link?.hint ?? `Open ${file}:${line} and trace the identifiers used by ${inv.title}.`,
      action: { kind: "read" },
      ...(sourceOnlyReason ? { sourceOnlyReason } : {}),
      ...(inv.fixture ? { fixture: inv.fixture } : {}),
      fixtureLabel: inv.title,
      investigationId: inv.id,
      investigationTitle: inv.title,
    });
  });
  if (inv.fixture && inv.verify) {
    const last = stops.at(-1);
    stops.push({
      id: `${base}-run`,
      step: startStep + stops.length,
      title: `Verify · ${inv.title}`,
      file: last?.file ?? chapter.files[0],
      line: last?.line ?? 1,
      question: `What runtime result should ${inv.title} produce?`,
      body: "Run the fixture and compare the observed typed values or error with the linked C mechanisms and your prediction.",
      hint: inv.verify.includesText
        ? `Run the fixture and confirm error text "${inv.verify.includesText}" plus the declared result shape.`
        : "Run the fixture and compare result count, values, tags and status with the declared evidence.",
      action: { kind: "complete" },
      verify: inv.verify,
      fixture: inv.fixture,
      fixtureLabel: inv.title,
      investigationId: inv.id,
      investigationTitle: inv.title,
      evidenceLabel: "Verified investigation outcome",
    });
  }
  return stops;
}

function chapterTail(chapterIndex: number, usedLabels: Set<string>, startStep: number): ReferenceLessonStop[] {
  const chapter = chapters[chapterIndex];
  const stops: ReferenceLessonStop[] = [];
  chapter.links.filter((link) => !usedLabels.has(link.label)).forEach((link) => {
    const sourceOnlyReason = link.sourceOnly
      ? link.reason ?? "This path is not executable in the browser build."
      : undefined;
    stops.push({
      id: `ch${chapterIndex + 1}-assigned-${link.label}-${startStep + stops.length}`,
      step: startStep + stops.length,
      title: `Assigned passage · ${link.label}`,
      file: link.file,
      line: link.line,
      question: link.question,
      body: link.explanation,
      hint: link.hint ?? `Open ${link.file}:${link.line} and trace the identifiers used by ${link.label}.`,
      action: { kind: "read" },
      ...(sourceOnlyReason ? { sourceOnlyReason } : {}),
      fixture: chapter.example,
      fixtureLabel: "Assigned passages",
      investigationId: "assigned-passages",
      investigationTitle: "Assigned passages",
    });
  });
  const first = chapter.links[0];
  stops.push({
    id: `ch${chapterIndex + 1}-invariant-summary`,
    step: startStep + stops.length,
    title: "Summary of invariants and assigned passages",
    file: first?.file ?? chapter.files[0],
    line: first?.line ?? 1,
    question: `What invariants tie ${chapter.files.slice(0, 3).join(", ")} to ${chapter.title}?`,
    body: `${chapter.focus} ${chapter.note} Assigned passages are linked here; source-only paths are read because the browser build omits that host facility.`,
    hint: "Revisit each assigned passage and compare it with the chapter's independent check before leaving.",
    action: { kind: "read" },
    fixture: chapter.example,
    fixtureLabel: "Invariant summary",
    investigationId: "invariant-summary",
    investigationTitle: "Invariant summary",
  });
  return stops;
}

export function buildChapterLesson(chapterIndex: number): ReferenceLessonStop[] {
  const chapter = chapters[chapterIndex];
  if (!chapter) return [];
  const investigations = chapterInvestigations[chapterIndex] ?? [];
  const usedLabels = new Set(investigations.flatMap((inv) =>
    inv.reads
      .filter((read): read is number => typeof read === "number")
      .map((index) => chapter.links[index]?.label)
      .filter((label): label is string => Boolean(label))));
  const stops: ReferenceLessonStop[] = [];
  if (chapterIndex === 5) {
    stops.push(...referenceLessonStops.map((stop) => ({
      ...stop,
      fixture: referenceLessonFixture,
      fixtureLabel: "Reference ADD investigation",
      investigationId: "reference-add",
      investigationTitle: "Reference ADD investigation",
    })));
  }
  for (const inv of investigations) {
    stops.push(...investigationStops(chapterIndex, inv, stops.length + 1));
  }
  stops.push(...chapterTail(chapterIndex, usedLabels, stops.length + 1));
  return stops.map((stop, index) => ({ ...stop, step: index + 1 }));
}

export const chapterLessonStops: ReferenceLessonStop[][] =
  chapters.map((_, index) => buildChapterLesson(index));

export function lessonStopsFor(chapterIndex: number) {
  return chapterIndex >= 0 ? chapterLessonStops[chapterIndex] ?? [] : [];
}
