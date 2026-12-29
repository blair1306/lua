import { describe, expect, it } from "vitest";
import { chapterInvestigations } from "../src/curriculum/investigations";
import { lessonStopsFor } from "../src/curriculum/chapterLessons";
import { chapters } from "../src/curriculum/chapters";

describe("chapter investigation lessons", () => {
  it("turns every chapter investigation into linked reads plus a verified fixture run", () => {
    for (let chapterIndex = 0; chapterIndex < chapters.length; chapterIndex++) {
      const stops = lessonStopsFor(chapterIndex);
      const investigations = chapterInvestigations[chapterIndex] ?? [];
      expect(stops.length).toBeGreaterThan(0);
      for (const investigation of investigations) {
        const readStops = stops.filter((stop) => stop.investigationId === investigation.id && stop.action.kind === "read");
        expect(readStops.length, `chapter ${chapterIndex + 1} ${investigation.id} reads`).toBe(investigation.reads.length);
        for (const stop of readStops) {
          if (investigation.verify)
            expect(stop.sourceOnlyReason, `runnable investigation read ${stop.id}`).toBeUndefined();
          else
            expect(stop.sourceOnlyReason && stop.sourceOnlyReason.length > 20, `source-only reason on ${stop.id}`).toBe(true);
        }
        const runStops = stops.filter((stop) => stop.investigationId === investigation.id && stop.action.kind === "complete");
        if (investigation.verify) {
          expect(runStops, `chapter ${chapterIndex + 1} ${investigation.id} run`).toHaveLength(1);
          expect(runStops[0].fixture).toBe(investigation.fixture);
          expect(runStops[0].verify).toEqual(investigation.verify);
        } else {
          expect(runStops).toHaveLength(0);
        }
      }
      const assigned = stops.filter((stop) => stop.investigationId === "assigned-passages");
      const used = new Set(investigations.flatMap((inv) =>
        inv.reads.filter((read): read is number => typeof read === "number")
          .map((index) => chapters[chapterIndex].links[index].label)));
      const expectedAssigned = chapters[chapterIndex].links.filter((link) => !used.has(link.label));
      expect(assigned).toHaveLength(expectedAssigned.length);
      expect(stops.at(-1)?.investigationId).toBe("invariant-summary");
    }
  });

  it("keeps the Chapter 06 reference stops first while appending its additional investigations", () => {
    const stops = lessonStopsFor(5);
    expect(stops.slice(0, 7).map((stop) => stop.id)).toEqual([
      "lex-plus", "emit-add", "dispatch", "run-to-add", "read-macro", "step-add", "complete-return",
    ]);
    expect(stops[0].fixture).toContain("local c = a + b");
    expect(stops.some((stop) => stop.investigationId === "arithmetic-paths" && stop.fixture?.includes("math.type"))).toBe(true);
    expect(stops.some((stop) => stop.investigationId === "numeric-for" && stop.fixture?.includes("for i = 1, 3"))).toBe(true);
    expect(stops.some((stop) => stop.investigationId === "dispatch-protect" && stop.fixture?.includes("coroutine.yield"))).toBe(true);
  });

  it("provides the Chapter 01 math, buffer/reverse and capture investigations from the curriculum", () => {
    const stops = lessonStopsFor(0);
    const runStops = stops.filter((stop) => stop.action.kind === "complete");
    expect(runStops.map((stop) => stop.investigationId)).toEqual(["math-paths", "reverse-buffer", "captures"]);
    expect(runStops[0].fixture).toContain("math.sin(0)");
    expect(runStops[0].fixture).toContain("math.max(3, 7, 4)");
    expect(runStops[0].fixture).toContain('pcall(math.abs, "bad")');
    expect(runStops[1].fixture).toContain('string.reverse("hello")');
    expect(runStops[1].fixture).toContain('string.rep("ab", 300)');
    expect(runStops[2].fixture).toContain("^(%a+):%d+$");
    expect(runStops[2].verify?.includes).toEqual(expect.arrayContaining(["abc", "nil", 2, 3]));
    expect(stops.some((stop) => stop.investigationId === "math-paths" && stop.file === "lmathlib.c" && stop.line === 42)).toBe(true);
  });
});
